import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { CLIENT_DIST, HOST, HOSTED, PORT } from './config.js';
import { requireAuth } from './lib/auth.js';
import { jobs } from './lib/jobs.js';
import { detectEngine } from './lib/python.js';
import { queryWorker } from './lib/query-worker.js';
import { getSettings } from './lib/settings.js';
import api from './routes/api.js';

const HAS_SPOTIFY_CREDS = Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Fly / Railway / nginx terminate TLS in front of us
app.use(express.json({ limit: '5mb' }));
app.use((_req, res, next) => (res.set('X-Content-Type-Options', 'nosniff'), next()));

app.use('/api', localOriginGuard, requireAuth, api);
app.use('/api', (_req, res) => res.status(404).json({ error: 'No such endpoint.' }));

// Production: serve the built client and let React Router own the URL space.
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

/**
 * In local mode there is no password, so the only thing standing between a
 * malicious web page and this API is the browser. Two checks close the gaps
 * the browser leaves open (DNS rebinding, simple cross-site form posts):
 * the Host header must be a loopback name, and state-changing requests must
 * come from our own origin.
 */
function localOriginGuard(req, res, next) {
  if (HOSTED) return next();
  const host = (req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    return res.status(403).json({ error: 'Crate only answers to localhost when it isn’t running in hosted mode.' });
  }
  // Any method: another site has no business embedding or navigating to the API.
  const origin = req.headers.origin;
  const crossSite =
    req.headers['sec-fetch-site'] === 'cross-site' ||
    (req.method !== 'GET' && req.method !== 'HEAD' && origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin));
  if (crossSite) return res.status(403).json({ error: 'Cross-site requests aren’t allowed.' });
  next();
}

// Errors: always JSON, never an HTML stack trace.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message, fields: err.fields, trace: err.trace });
});

if (HOST !== '127.0.0.1' && HOST !== 'localhost' && !HOSTED && !process.env.CRATE_ALLOW_OPEN) {
  console.error(`\n  Refusing to listen on ${HOST} without CRATE_PASSWORD — that would put an unauthenticated downloader on the network.`);
  console.error('  Set CRATE_PASSWORD, or CRATE_ALLOW_OPEN=1 if you really mean it (e.g. behind your own auth proxy).\n');
  process.exit(1);
}

const server = app.listen(PORT, HOST, async () => {
  const engine = await detectEngine();
  jobs.resume();
  const settings = getSettings();
  console.log(`\n  Crate server  →  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${HOSTED ? '  (hosted mode: password required)' : ''}`);
  console.log(`  Library       →  ${settings.libraryDir}`);
  if (engine.ok) {
    console.log(`  Engine        →  spotdl ${engine.spotdl} · Python ${engine.pythonVersion} (${engine.python})`);
    if (!engine.ffmpeg) console.log('  ⚠ ffmpeg not found — downloads will fail until it is installed');
    if (!engine.deno) console.log('  ⚠ Deno not found — install it from Settings for reliable YouTube downloads');
  } else {
    console.log('  ⚠ No Python with spotdl found. Set SPOTDL_PYTHON to the interpreter inside your spotdl venv.');
  }
  console.log('');

  // Pre-warm the query worker so the first search doesn't pay the one-time
  // spotdl import; if creds are present it forces the official API.
  if (engine.ok) {
    const officialFlag = HAS_SPOTIFY_CREDS ? ['--official', 'true'] : [];
    queryWorker.configure(officialFlag);
    queryWorker.request('ping', {}, { timeoutMs: 60_000 }).catch(() => {});
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use — another Crate server is probably running.`);
    console.error(`  Stop it with:  lsof -ti:${PORT} | xargs kill\n  Or pick a port: PORT=3334 npm run dev\n`);
    process.exit(1);
  }
  throw err;
});
