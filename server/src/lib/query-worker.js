import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { WORKER } from '../config.js';
import { getPython } from './python.js';

/**
 * A long-lived Python process that has spotdl imported and the Spotify client
 * initialized, answering search / resolve / status over stdin/stdout. The
 * heavy (~2s) import is paid once at startup instead of on every request, so
 * interactive calls return in the time of the network round-trip alone.
 *
 * It restarts itself if it dies, and each request has its own timeout; a
 * timed-out or crashed request rejects without taking the process down with
 * it (a crash does, and the next request respawns).
 */
class QueryWorker {
  #child = null;
  #rl = null;
  #ready = null; // resolves once the process emits {type:"ready"}
  #pending = new Map(); // id -> { resolve, reject, timer }
  #seq = 0;
  #official; // ['--official','true'] etc — set by configure()
  #starting = false;

  configure(officialFlag) {
    // If the credential posture changed, restart so init picks it up.
    const next = JSON.stringify(officialFlag);
    if (next !== JSON.stringify(this.#official)) {
      this.#official = officialFlag;
      this.#kill();
    }
  }

  #kill() {
    if (this.#child) {
      const child = this.#child;
      this.#child = null;
      child.removeAllListeners('exit');
      child.kill('SIGKILL');
    }
    this.#ready = null;
    // Whatever was waiting on the old process will never hear back; fail it now rather than
    // let its own timeout fire later and kill the fresh process.
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer);
      reject(new Error('The search engine restarted. Try again.'));
    }
    this.#pending.clear();
  }

  #start() {
    const python = getPython();
    if (!python) throw new Error('No Python with spotdl found.');

    const child = spawn(python, [WORKER, '--log-level', 'WARNING', ...(this.#official || []), 'serve'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
    });
    this.#child = child;

    this.#ready = new Promise((resolve, reject) => {
      const rl = readline.createInterface({ input: child.stdout });
      this.#rl = rl;
      rl.on('line', (line) => {
        if (!line.trim()) return;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return; // stray log line
        }
        if (msg.type === 'ready') return resolve(msg);
        if (msg.id != null && this.#pending.has(msg.id)) {
          const { resolve: res, timer } = this.#pending.get(msg.id);
          clearTimeout(timer);
          this.#pending.delete(msg.id);
          res(msg);
        }
      });
      child.on('exit', (code) => {
        reject(new Error(`The search engine stopped (exit ${code}) before it was ready.`)); // no-op once ready
        // Fail everything in flight; the next request will respawn.
        for (const { reject: rej, timer } of this.#pending.values()) {
          clearTimeout(timer);
          rej(new Error('The search engine restarted. Try again.'));
        }
        this.#pending.clear();
        if (this.#child === child) this.#child = null;
        this.#ready = null;
      });
      child.on('error', (err) => reject(err));
      // If it never becomes ready, don't hang forever.
      setTimeout(() => reject(new Error('Search engine took too long to start.')), 60_000).unref?.();
    });

    // A ready-failure shouldn't leave a half-dead child around.
    this.#ready.catch(() => this.#kill());
  }

  async #ensure() {
    if (!this.#child) this.#start();
    await this.#ready;
  }

  /** Send one command and await its correlated reply. */
  async request(cmd, payload = {}, { timeoutMs = 45_000 } = {}) {
    await this.#ensure();
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        // A stuck request means the warm process is wedged — recycle it.
        this.#kill();
        reject(Object.assign(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s.`), { timeout: true }));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#child.stdin.write(`${JSON.stringify({ id, cmd, ...payload })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(err);
      }
    });
  }

  stop() {
    this.#kill();
  }
}

export const queryWorker = new QueryWorker();
