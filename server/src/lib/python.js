import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { WORKER, candidatePythons } from '../config.js';

let resolvedPython = null;
let engineStatus = null;

/**
 * Run the worker once and stream its JSON-lines events.
 * Returns { child, done } where `done` resolves with the collected
 * events once the process exits (rejects on a non-zero exit with the
 * worker's own error message when it produced one).
 */
export function runWorker(args, { python = resolvedPython, stdin, onEvent, logLevel = 'INFO', timeoutMs = 0 } = {}) {
  if (!python) throw new Error('No Python with spotdl found. Set SPOTDL_PYTHON or create ~/spotdl_venv.');

  const child = spawn(python, [WORKER, '--log-level', logLevel, ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
  });

  const events = [];
  let stderr = '';
  let workerError = null;
  let timedOut = false;

  // Some code paths (spotdl's free client, a stalled network call) can hang
  // with no timeout of their own. A watchdog kills the process so an HTTP
  // request can never spin forever.
  const watchdog = timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 3000).unref?.();
      }, timeoutMs)
    : null;

  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      event = { type: 'log', level: 'DEBUG', message: line };
    }
    if (event.type === 'error') workerError = event;
    events.push(event);
    onEvent?.(event);
  });

  child.stderr.on('data', (chunk) => {
    stderr += chunk;
    if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
  });

  if (stdin !== undefined) {
    child.stdin.on('error', () => {}); // EPIPE if the worker dies early
    child.stdin.end(typeof stdin === 'string' ? stdin : JSON.stringify(stdin));
  } else {
    child.stdin.end();
  }

  const done = new Promise((resolve, reject) => {
    child.on('error', (err) => {
      clearTimeout(watchdog);
      reject(new Error(`Couldn't start Python (${python}): ${err.message}`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(watchdog);
      rl.close();
      if (timedOut) {
        const err = new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s. YouTube or Spotify may be slow or blocking this server.`);
        err.timeout = true;
        err.events = events;
        return reject(err);
      }
      if (code === 0) return resolve(events);
      const err = new Error(
        workerError?.message ||
          (signal ? `Worker stopped (${signal})` : `Worker exited with code ${code}`) +
            (stderr.trim() ? `\n${stderr.trim().split('\n').slice(-5).join('\n')}` : ''),
      );
      err.code = code;
      err.signal = signal;
      err.events = events;
      err.trace = workerError?.trace;
      reject(err);
    });
  });

  return { child, done };
}

/** Run the worker and return the single event of the given type. */
export async function workerResult(args, type, opts) {
  const events = await runWorker(args, opts).done;
  const hit = events.find((e) => e.type === type);
  if (!hit) throw new Error(`Worker finished without a "${type}" result.`);
  return hit;
}

/** Probe candidate interpreters until one reports a working spotdl. */
export async function detectEngine() {
  const tried = [];
  for (const python of candidatePythons()) {
    try {
      const status = await workerResult(['status'], 'status', { python });
      resolvedPython = python;
      engineStatus = { ok: true, ...status, python, pythonVersion: status.python, checkedAt: new Date().toISOString() };
      return engineStatus;
    } catch (err) {
      tried.push({ python, error: err.message.split('\n')[0] });
    }
  }
  engineStatus = { ok: false, python: null, tried, checkedAt: new Date().toISOString() };
  return engineStatus;
}

export function getEngineStatus() {
  return engineStatus;
}

export function getPython() {
  return resolvedPython;
}
