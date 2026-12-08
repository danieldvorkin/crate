import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HOSTED, JOBS_TMP, JOB_TTL_MS } from '../config.js';
import { safeResolve } from './library.js';
import { runWorker } from './python.js';
import { AUTO_RETRY_DELAYS_MS, autoRetryPlan, isRetryable } from './retry-policy.js';
import { getSettings, toDownloaderSettings } from './settings.js';
import { JsonStore } from './store.js';

const HISTORY_LIMIT = 100;
const LOG_LIMIT = 200;
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

/** A folder name reduced to one safe path segment (hosted temp dirs). */
function folderSegment(folder) {
  return String(folder || '')
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\.\.+/g, '.')
    .trim()
    .slice(0, 120);
}

const STATUS_FOR_MESSAGE = {
  Done: 'done',
  Skipped: 'skipped',
  Error: 'failed',
};

function trackTitle(t) {
  return `${(t.artists || []).join(', ')} – ${t.name}`;
}

function jobTitle(source, tracks) {
  if (source?.name && source.kind !== 'track') return source.name;
  if (tracks.length === 1) return trackTitle(tracks[0]);
  return `${tracks.length} tracks`;
}

/**
 * Owns the download queue. One job runs at a time (spotdl parallelises
 * inside a job with its own thread pool); everything else waits.
 *
 * Emits 'job' with a full job snapshot whenever a job changes.
 */
class JobManager extends EventEmitter {
  #jobs = new Map();
  #store = new JsonStore('jobs.json');
  #active = null; // { job, child }
  #pendingNotify = new Map(); // jobId -> timer
  #sweepTimer = null;
  #wakeTimer = null; // fires when the next waiting auto-retry is due

  constructor() {
    super();
    this.setMaxListeners(50);
    for (const job of this.#store.read([])) {
      // A waiting automatic retry hasn't started, so it survives a restart; anything else in flight is interrupted.
      // Hosted jobs can't wait it out: their temp folder is wiped on start.
      if (job.status === 'running' || (job.status === 'queued' && (!job.notBefore || job.tempRoot))) {
        job.status = 'failed';
        job.error = 'Interrupted by a server restart. Retry to pick up where it left off.';
        job.finishedAt = job.finishedAt || new Date().toISOString();
        for (const t of job.tracks) if (t.status === 'active' || t.status === 'pending') t.status = 'cancelled';
      }
      // Ephemeral files never survive a restart, so mark past hosted jobs as swept.
      if (job.tempRoot) {
        job.filesGone = true;
        for (const t of job.tracks) t.path = null;
      }
      this.#jobs.set(job.id, job);
    }
    if (HOSTED) {
      fs.rmSync(JOBS_TMP, { recursive: true, force: true }); // clear any orphaned audio
      fs.mkdirSync(JOBS_TMP, { recursive: true });
      this.#sweepTimer = setInterval(() => this.#sweep(), SWEEP_INTERVAL_MS);
      this.#sweepTimer.unref?.();
    }
  }

  /** Start the queue once the engine is known, picking up retries that waited through a restart. */
  resume() {
    this.#pump();
  }

  list() {
    return [...this.#jobs.values()].reverse();
  }

  get(id) {
    return this.#jobs.get(id) || null;
  }

  /** Public snapshot: strip the bulky spotdl payload from tracks. */
  static publicJob(job) {
    return { ...job, tracks: job.tracks.map(({ raw, ...t }) => t) };
  }

  create({ tracks, source, folder = '', settings = getSettings(), autoRetry = 0, notBefore = null, retryOf = null }) {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      throw Object.assign(new Error('Pick at least one track.'), { status: 400 });
    }
    const id = crypto.randomBytes(6).toString('hex');

    // Hosted: land in a per-job temp dir on ephemeral disk, swept after delivery.
    // Local: land permanently in the chosen library subfolder — that's the point.
    let destination;
    let tempRoot = null;
    if (HOSTED) {
      tempRoot = path.join(JOBS_TMP, id);
      const seg = folderSegment(folder);
      destination = seg ? path.join(tempRoot, seg) : tempRoot;
    } else {
      destination = safeResolve(folder);
    }
    fs.mkdirSync(destination, { recursive: true });

    const job = {
      id,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      status: 'queued',
      autoRetry, // which automatic pass this is (0 = started by a person)
      notBefore, // epoch ms; the queue holds the job until then
      retryOf, // the job an automatic retry came from
      title: jobTitle(source, tracks),
      source: source || null,
      destination,
      folder,
      tempRoot,
      filesGone: false,
      options: { format: settings.format, bitrate: settings.bitrate },
      tracks: tracks.map((t) => ({
        id: t.id || t.url,
        url: t.url,
        name: t.name,
        artists: t.artists || [],
        album: t.album || null,
        cover: t.cover || null,
        duration: t.duration || null,
        status: 'pending',
        progress: 0,
        message: notBefore ? 'Waiting to retry' : 'Queued',
        path: null,
        error: null,
        raw: t.raw || null,
      })),
      counts: { total: tracks.length, done: 0, skipped: 0, failed: 0 },
      error: null,
      logs: [],
      settings, // frozen copy of what this job will run with
    };

    this.#jobs.set(job.id, job);
    this.#trimHistory();
    this.#notify(job, true);
    this.#pump();
    return job;
  }

  cancel(id) {
    const job = this.get(id);
    if (!job) return null;
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.finishedAt = new Date().toISOString();
      for (const t of job.tracks) t.status = 'cancelled';
      this.#notify(job, true);
    } else if (job.status === 'running' && this.#active?.job.id === id) {
      job.status = 'cancelled'; // the close handler sees this and won't overwrite it
      this.#active.child.kill('SIGTERM');
      setTimeout(() => this.#active?.job.id === id && this.#active.child.kill('SIGKILL'), 4000);
    }
    return job;
  }

  /** Re-queue everything that didn't finish. Files already on disk get skipped by spotdl. */
  retry(id) {
    const job = this.get(id);
    if (!job) return null;
    const tracks = job.tracks.filter((t) => t.status !== 'done' && t.status !== 'skipped');
    if (!tracks.length) throw Object.assign(new Error('Everything in this job already downloaded.'), { status: 400 });
    // A person retrying now replaces the automatic retry still waiting for this job.
    for (const j of [...this.#jobs.values()]) if (j.status === 'queued' && j.retryOf === id) this.remove(j.id);
    return this.#requeue(job, tracks);
  }

  #requeue(job, tracks, extra = {}) {
    return this.create({
      tracks,
      source: job.source,
      folder: job.folder ?? '',
      settings: { ...getSettings(), format: job.options.format, bitrate: job.options.bitrate },
      ...extra,
    });
  }

  /** Queue another pass, after a wait, for tracks that failed for a transient reason. */
  #autoRetry(job) {
    const plan = autoRetryPlan(job);
    if (!plan) return;
    const minutes = Math.round(plan.delayMs / 60_000);
    job.logs.push({
      level: 'WARNING',
      message: `Retrying ${plan.tracks.length} track(s) automatically in ${minutes} min (round ${plan.round} of ${AUTO_RETRY_DELAYS_MS.length}).`,
      at: new Date().toISOString(),
    });
    this.#requeue(job, plan.tracks, { autoRetry: plan.round, notBefore: Date.now() + plan.delayMs, retryOf: job.id });
  }

  remove(id) {
    const job = this.get(id);
    if (!job) return false;
    if (job.status === 'running') throw Object.assign(new Error('Cancel it first.'), { status: 409 });
    this.#cleanupFiles(job);
    this.#jobs.delete(id);
    this.#persist();
    this.emit('removed', id);
    return true;
  }

  clearFinished() {
    for (const [id, job] of this.#jobs) {
      if (['done', 'failed', 'cancelled'].includes(job.status)) {
        this.#cleanupFiles(job);
        this.#jobs.delete(id);
        this.emit('removed', id);
      }
    }
    this.#persist();
  }

  /** Delete a hosted job's downloaded files from the server. No-op locally. */
  #cleanupFiles(job) {
    if (!job?.tempRoot) return;
    try {
      fs.rmSync(job.tempRoot, { recursive: true, force: true });
    } catch (err) {
      console.error(`Could not remove ${job.tempRoot}:`, err.message);
    }
    job.filesGone = true;
    for (const t of job.tracks) t.path = null;
  }

  /** Periodically remove files for hosted jobs that finished over the TTL ago. */
  #sweep() {
    const now = Date.now();
    for (const job of this.#jobs.values()) {
      if (job.tempRoot && !job.filesGone && job.finishedAt && now - new Date(job.finishedAt).getTime() > JOB_TTL_MS) {
        this.#cleanupFiles(job);
        this.#notify(job, true);
      }
    }
  }

  // ------------------------------------------------------------ internals

  #pump() {
    if (this.#active) return;
    const now = Date.now();
    const queued = [...this.#jobs.values()].filter((j) => j.status === 'queued');
    const next = queued.find((j) => !j.notBefore || j.notBefore <= now);
    if (next) return this.#run(next);
    const wake = Math.min(...queued.map((j) => j.notBefore)); // only waiting auto-retries are left
    if (Number.isFinite(wake)) {
      clearTimeout(this.#wakeTimer);
      this.#wakeTimer = setTimeout(() => this.#pump(), wake - now);
      this.#wakeTimer.unref?.();
    }
  }

  #run(job) {
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    const byUrl = new Map(job.tracks.map((t) => [t.url, t]));
    const settings = job.settings || getSettings();
    const officialFlag = settings.officialApi === null ? [] : ['--official', String(settings.officialApi)];

    let handle;
    try {
      handle = runWorker([...officialFlag, 'download'], {
        stdin: {
          songs: job.tracks.map((t) => ({ url: t.url, raw: t.raw })),
          settings: toDownloaderSettings(settings, job.destination),
        },
        onEvent: (event) => this.#handleEvent(job, byUrl, event),
      });
    } catch (err) {
      this.#finish(job, 'failed', err.message);
      return;
    }

    this.#active = { job, child: handle.child };
    this.#notify(job, true);

    handle.done
      .then(() => {
        if (job.status === 'cancelled') return this.#finish(job, 'cancelled');
        const failed = job.tracks.filter((t) => t.status === 'failed').length;
        const landed = job.tracks.filter((t) => t.status === 'done' || t.status === 'skipped').length;
        if (landed === 0 && failed > 0) return this.#finish(job, 'failed', 'Nothing downloaded — every track failed.');
        this.#finish(job, 'done');
      })
      .catch((err) => {
        if (job.status === 'cancelled') return this.#finish(job, 'cancelled');
        this.#finish(job, 'failed', err.message);
      });
  }

  #handleEvent(job, byUrl, event) {
    switch (event.type) {
      case 'progress': {
        const t = byUrl.get(event.url);
        if (!t) return;
        const status = STATUS_FOR_MESSAGE[event.message] || 'active';
        const transition = status !== t.status;
        t.status = status;
        t.progress = status === 'done' || status === 'skipped' ? 100 : event.progress;
        t.message = humanMessage(event.message);
        if (status !== 'failed') t.error = null; // a retry revived it
        if (event.path) t.path = event.path;
        if (transition) this.#recount(job);
        this.#notify(job, transition);
        return;
      }
      case 'song_path': {
        const t = byUrl.get(event.url);
        if (t) {
          t.path = event.path;
          this.#notify(job, true);
        }
        return;
      }
      case 'song_error': {
        const t = byUrl.get(event.url);
        if (!t) return;
        const root = event.root || event.error;
        t.error = humanError(root, event.error);
        t.errorDetail = (event.chain || [event.error]).join('\n  ← ');
        // Each in-job pass reports its own failure; one random failure is enough to try again later.
        t.retryable = t.retryable === true || isRetryable(t.errorDetail);
        job.logs.push({ level: 'ERROR', message: `${trackTitle(t)}: ${root}`, at: new Date().toISOString() });
        return;
      }
      case 'done': {
        for (const r of event.results || []) {
          const t = byUrl.get(r.url);
          if (t && r.path && !t.path) t.path = r.path;
        }
        return;
      }
      case 'log': {
        if (event.level === 'DEBUG') return;
        job.logs.push({ level: event.level, message: event.message, at: new Date().toISOString() });
        if (job.logs.length > LOG_LIMIT) job.logs.splice(0, job.logs.length - LOG_LIMIT);
        return;
      }
      case 'error': {
        job.error = event.message;
        return;
      }
      default:
    }
  }

  #recount(job) {
    const c = { total: job.tracks.length, done: 0, skipped: 0, failed: 0 };
    for (const t of job.tracks) if (c[t.status] !== undefined) c[t.status] += 1;
    job.counts = c;
  }

  #finish(job, status, error = null) {
    job.status = status;
    job.finishedAt = new Date().toISOString();
    if (error) job.error = error;
    for (const t of job.tracks) {
      if (t.status === 'pending' || t.status === 'active') {
        t.status = status === 'cancelled' ? 'cancelled' : 'failed';
        t.message = status === 'cancelled' ? 'Cancelled' : 'Didn’t finish';
      }
    }
    this.#recount(job);
    this.#active = null;
    if (status !== 'cancelled') this.#autoRetry(job);
    this.#notify(job, true);
    this.#pump();
  }

  /** Coalesce rapid progress updates; status changes go out immediately. */
  #notify(job, force = false) {
    this.#persist();
    if (force) {
      clearTimeout(this.#pendingNotify.get(job.id));
      this.#pendingNotify.delete(job.id);
      this.emit('job', JobManager.publicJob(job));
      return;
    }
    if (this.#pendingNotify.has(job.id)) return;
    this.#pendingNotify.set(
      job.id,
      setTimeout(() => {
        this.#pendingNotify.delete(job.id);
        this.emit('job', JobManager.publicJob(job));
      }, 120),
    );
  }

  #persist() {
    this.#store.write([...this.#jobs.values()]);
  }

  #trimHistory() {
    const finished = [...this.#jobs.values()].filter((j) => ['done', 'failed', 'cancelled'].includes(j.status));
    const excess = this.#jobs.size - HISTORY_LIMIT;
    for (let i = 0; i < excess && i < finished.length; i++) {
      this.#cleanupFiles(finished[i]); // the sweep only sees jobs still in the map
      this.#jobs.delete(finished[i].id);
      this.emit('removed', finished[i].id);
    }
  }
}

function humanMessage(m) {
  return (
    {
      'Getting lyrics': 'Finding lyrics',
      'Searching for song': 'Finding audio',
      'Getting audio meta': 'Reading source',
      Downloading: 'Downloading',
      Converting: 'Converting',
      'Embedding metadata': 'Tagging',
      Done: 'Downloaded',
      Skipped: 'Already in folder',
      Error: 'Failed',
    }[m] || m
  );
}

/** Turn the innermost error into something a person can act on. */
function humanError(root, outer = '') {
  const e = `${root || ''} ${outer || ''}`;
  if (!e.trim()) return null;
  if (/No results found/i.test(e)) return 'No match found on any audio source.';
  if (/Sign in to confirm|not a bot|bot check|cookies/i.test(e)) {
    return 'YouTube is blocking this server’s IP address (bot check). Add a YouTube cookies file in Settings → YouTube Music cookies.';
  }
  if (/HTTP Error 403/i.test(e)) {
    return 'YouTube refused the download (403). On a hosted server this usually means the IP is being blocked — add a YouTube cookies file in Settings. Locally, update yt-dlp.';
  }
  if (/HTTP Error 429|Too Many Requests/i.test(e)) return 'YouTube is rate-limiting this server (429). Wait a few minutes, or add a YouTube cookies file in Settings.';
  if (/Video unavailable|Private video|has been removed/i.test(e)) return 'That source video isn’t available any more.';
  if (/ffmpeg/i.test(e)) return 'Conversion failed (ffmpeg).';
  if (/YT-DLP download error/i.test(e)) return 'The audio download failed partway through.';
  return String(root || outer)
    .replace(/^[A-Za-z]+Error:\s*/, '')
    .slice(0, 200);
}

export const jobs = new JobManager();
