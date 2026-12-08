import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { AUDIO_EXTENSIONS, BITRATES, CAPABILITIES, COOKIES_FILE, FORMATS } from '../config.js';
import { authRequired, login, logout } from '../lib/auth.js';
import { sendFile, sendZip } from '../lib/downloads.js';
import { jobs } from '../lib/jobs.js';
import { coverFor, createFolder, listFolders, safeResolve, scanLibrary } from '../lib/library.js';
import { detectEngine, getEngineStatus, workerResult } from '../lib/python.js';
import { queryWorker } from '../lib/query-worker.js';
import { getSettings, updateSettings } from '../lib/settings.js';

const router = Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const HAS_SPOTIFY_CREDS = Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET);

/**
 * Which Spotify client the worker should use. The free client scrapes the web
 * and hangs on datacenter IPs, so whenever we have real API credentials we
 * force the official API rather than risk that fallback.
 */
function officialFlag() {
  const { officialApi } = getSettings();
  if (officialApi === true || (officialApi === null && HAS_SPOTIFY_CREDS)) return ['--official', 'true'];
  if (officialApi === false) return ['--official', 'false'];
  return [];
}

const SEARCH_TIMEOUT_MS = 45_000;
const RESOLVE_TIMEOUT_MS = 180_000; // big playlists legitimately take a while

/** Run a search/resolve/status on the warm worker, keeping it configured. */
function query(cmd, payload, opts) {
  queryWorker.configure(officialFlag());
  return queryWorker.request(cmd, payload, opts);
}

// ------------------------------------------------------------- health & auth

router.get('/health', (_req, res) => res.json({ ok: true }));
router.get('/auth', (_req, res) => res.json({ required: authRequired }));
router.post('/auth/login', login);
router.post('/auth/logout', logout);

// ------------------------------------------------------------- status

router.get(
  '/status',
  wrap(async (req, res) => {
    const engine = req.query.refresh ? await detectEngine() : getEngineStatus() || (await detectEngine());
    res.json({ engine, settings: getSettings(), formats: FORMATS, bitrates: BITRATES, capabilities: CAPABILITIES });
  }),
);

router.post(
  '/engine/install-deno',
  wrap(async (_req, res) => {
    const result = await workerResult(['install-deno'], 'deno');
    const engine = await detectEngine();
    res.json({ path: result.path, engine });
  }),
);

// ------------------------------------------------------------- search & resolve

const SPOTIFY_URL = /open\.spotify\.com\/(?:intl-\w+\/)?(track|album|playlist|artist)\/[A-Za-z0-9]+/;
const SPOTIFY_URI = /^spotify:(track|album|playlist|artist):([A-Za-z0-9]+)$/;

router.get(
  '/search',
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Type something to search for.' });

    const uri = q.match(SPOTIFY_URI);
    const url = uri ? `https://open.spotify.com/${uri[1]}/${uri[2]}` : q.match(SPOTIFY_URL)?.[0];
    if (url) {
      const result = await query('resolve', { url: `https://${url.replace(/^https?:\/\//, '')}` }, { timeoutMs: RESOLVE_TIMEOUT_MS });
      if (result.type === 'error') return res.status(400).json({ error: result.message });
      return res.json({ mode: 'resolved', source: result.source, songs: result.songs });
    }

    const result = await query('search', { query: q, limit: 8 }, { timeoutMs: SEARCH_TIMEOUT_MS });
    if (result.type === 'error') throw new Error(result.message);
    res.json({ mode: 'search', query: q, official: result.official, tracks: result.tracks, albums: result.albums, playlists: result.playlists });
  }),
);

router.get(
  '/resolve',
  wrap(async (req, res) => {
    const url = String(req.query.url || '').trim();
    if (!SPOTIFY_URL.test(url)) return res.status(400).json({ error: 'That isn’t a Spotify link.' });
    const result = await query('resolve', { url }, { timeoutMs: RESOLVE_TIMEOUT_MS });
    if (result.type === 'error') return res.status(400).json({ error: result.message });
    res.json({ source: result.source, songs: result.songs });
  }),
);

// ------------------------------------------------------------- jobs

router.get('/jobs', (_req, res) => {
  res.json(jobs.list().map((j) => jobs.constructor.publicJob(j)));
});

const SPOTIFY_CDN = /^https:\/\/(i\.scdn\.co|image-cdn-[a-z0-9-]+\.spotifycdn\.com|mosaic\.scdn\.co)\//;

/**
 * The client hands back the spotdl Song payload it got from /resolve so we
 * don't have to re-resolve. It's still client input: anything the engine
 * would *fetch* (cover art, audio source) gets pinned to known hosts, and
 * anything it doesn't need is dropped.
 */
function sanitizeRaw(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const clean = { ...raw };
  if (typeof clean.cover_url !== 'string' || !SPOTIFY_CDN.test(clean.cover_url)) clean.cover_url = null;
  clean.download_url = null; // the engine finds its own source
  clean.lyrics = null;
  return clean;
}

router.post(
  '/jobs',
  wrap(async (req, res) => {
    const { tracks: rawTracks, source, folder = '', format, bitrate } = req.body || {};
    const settings = getSettings();
    if (!Array.isArray(rawTracks) || rawTracks.length > 500) return res.status(400).json({ error: 'Pick between 1 and 500 tracks.' });
    const tracks = rawTracks.map((t) => ({
      ...t,
      cover: typeof t.cover === 'string' && SPOTIFY_CDN.test(t.cover) ? t.cover : null,
      raw: sanitizeRaw(t.raw),
    }));
    if (format && !FORMATS.includes(format)) return res.status(400).json({ error: 'Unknown format.' });
    if (bitrate && !BITRATES.includes(bitrate)) return res.status(400).json({ error: 'Unknown bitrate.' });

    // Local mode confines the folder to the library up front; hosted mode uses
    // an ephemeral per-job dir (jobs.create handles it).
    if (!CAPABILITIES.hosted) safeResolve(folder);
    const job = jobs.create({
      tracks,
      source,
      folder,
      settings: { ...settings, format: format || settings.format, bitrate: bitrate || settings.bitrate },
    });
    if (folder !== settings.lastFolder) updateSettings({ lastFolder: folder });
    res.status(201).json(jobs.constructor.publicJob(job));
  }),
);

router.post('/jobs/clear-finished', (_req, res) => {
  jobs.clearFinished();
  res.json({ ok: true });
});

router.get('/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'No such download.' });
  res.json(jobs.constructor.publicJob(job));
});

router.post('/jobs/:id/cancel', (req, res) => {
  const job = jobs.cancel(req.params.id);
  if (!job) return res.status(404).json({ error: 'No such download.' });
  res.json(jobs.constructor.publicJob(job));
});

router.post('/jobs/:id/retry', (req, res) => {
  const job = jobs.retry(req.params.id);
  if (!job) return res.status(404).json({ error: 'No such download.' });
  res.status(201).json(jobs.constructor.publicJob(job));
});

router.delete('/jobs/:id', (req, res) => {
  if (!jobs.remove(req.params.id)) return res.status(404).json({ error: 'No such download.' });
  res.status(204).end();
});

// Everything a job produced, to the browser. One file → the file itself;
// several → a zip whose top-level folder matches the "Save to" choice.
router.get('/jobs/:id/download', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'No such download.' });
  if (job.filesGone) return res.status(410).json({ error: 'These files were cleared from the server. Download them again to get a fresh copy.' });
  const files = job.tracks.filter((t) => t.path && (t.status === 'done' || t.status === 'skipped')).map((t) => t.path);
  if (!files.length) return res.status(404).json({ error: 'Nothing finished in this job yet.' });
  if (files.length === 1) return sendFile(res, files[0]);
  // The "Save to" choice; hosted destinations live outside the library, so a relative path would be "../../tmp/…".
  const folder = job.folder || (job.tempRoot ? job.title : path.basename(getSettings().libraryDir));
  sendZip(res, { zipName: job.title, folder, entries: files.map((file) => ({ file })) });
});

// Live updates
router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  send('snapshot', jobs.list().map((j) => jobs.constructor.publicJob(j)));
  const onJob = (job) => send('job', job);
  const onRemoved = (id) => send('removed', { id });
  jobs.on('job', onJob);
  jobs.on('removed', onRemoved);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    jobs.off('job', onJob);
    jobs.off('removed', onRemoved);
  });
});

// ------------------------------------------------------------- settings

router.get('/settings', (_req, res) => res.json(getSettings()));

router.put('/settings', (req, res) => {
  res.json(updateSettings(req.body || {}));
});

// A cookies.txt exported from a logged-in music.youtube.com session. Stored
// next to the other state so hosted deployments don't need shell access.
const NETSCAPE_LINE = /^[^\t#]+\t(TRUE|FALSE)\t[^\t]*\t(TRUE|FALSE)\t\d+\t[^\t]+\t/m;

router.post('/settings/cookies', (req, res) => {
  const content = String(req.body?.content || '');
  if (content.length > 1_000_000) return res.status(400).json({ error: 'That file is too big to be a cookies file.' });
  if (!NETSCAPE_LINE.test(content)) {
    return res.status(400).json({ error: 'That doesn’t look like a Netscape-format cookies.txt. Export it with a “cookies.txt” browser extension.' });
  }
  if (!/youtube\.com/i.test(content)) return res.status(400).json({ error: 'No youtube.com cookies in that file. Export it while on music.youtube.com.' });
  fs.writeFileSync(COOKIES_FILE, content, { mode: 0o600 });
  const cookies = content.split('\n').filter((l) => /youtube\.com/i.test(l) && !l.startsWith('#')).length;
  res.json({ settings: updateSettings({ cookieFile: COOKIES_FILE }), cookies });
});

router.delete('/settings/cookies', (_req, res) => {
  const current = getSettings().cookieFile;
  if (current === COOKIES_FILE && fs.existsSync(COOKIES_FILE)) fs.unlinkSync(COOKIES_FILE);
  res.json(updateSettings({ cookieFile: '' }));
});

// ------------------------------------------------------------- folders & library

router.get('/folders', (_req, res) => res.json({ root: getSettings().libraryDir, folders: listFolders() }));

router.post('/folders', (req, res) => {
  res.status(201).json(createFolder(req.body?.name));
});

router.get(
  '/library',
  wrap(async (_req, res) => {
    res.json(await scanLibrary());
  }),
);

router.get(
  '/library/cover',
  wrap(async (req, res) => {
    const file = safeResolve(String(req.query.path || ''));
    const cover = await coverFor(file);
    if (!cover) return res.status(404).end();
    // A tag can claim any MIME type (text/html included); only serve it as an image.
    res.set('Content-Type', /^image\/(jpe?g|png|webp|gif)$/i.test(cover.format) ? cover.format : 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(cover.data));
  }),
);

router.get('/library/stream', (req, res) => {
  const file = safeResolve(String(req.query.path || ''));
  if (!AUDIO_EXTENSIONS.has(path.extname(file).toLowerCase())) return res.status(403).json({ error: 'Not a track.' }); // never render an .html/.svg inline
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'That file is gone.' });
  res.sendFile(file, { acceptRanges: true, cacheControl: false, dotfiles: 'deny' });
});

router.get('/library/download', (req, res) => {
  sendFile(res, safeResolve(String(req.query.path || '')));
});

router.get(
  '/library/download-folder',
  wrap(async (req, res) => {
    const folder = String(req.query.folder || '');
    const dir = safeResolve(folder);
    const { tracks } = await scanLibrary();
    const entries = tracks.filter((t) => path.dirname(t.path) === dir).map((t) => ({ file: t.path }));
    const name = folder || path.basename(getSettings().libraryDir);
    sendZip(res, { zipName: name, folder: name, entries });
  }),
);

router.post('/library/reveal', (req, res) => {
  const file = safeResolve(String(req.body?.path || ''));
  if (!CAPABILITIES.reveal) return res.status(501).json({ error: 'Reveal only works when Crate runs on this Mac.' });
  import('node:child_process').then(({ spawn }) => {
    spawn('open', ['-R', file], { stdio: 'ignore', detached: true }).unref();
    res.json({ ok: true });
  });
});

router.delete(
  '/library/file',
  wrap(async (req, res) => {
    const file = safeResolve(String(req.query.path || ''));
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'That file is gone.' });
    if (path.extname(file) === '') return res.status(400).json({ error: 'Not a track.' });
    fs.unlinkSync(file);
    res.status(204).end();
  }),
);

export default router;
