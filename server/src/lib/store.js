import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';

/**
 * Tiny JSON-file persistence. Writes are atomic (temp file + rename) and
 * debounced so a burst of progress events doesn't hammer the disk.
 */
export class JsonStore {
  #file;
  #timer = null;
  #pending = null;

  constructor(name) {
    this.#file = path.join(DATA_DIR, name);
  }

  read(fallback) {
    try {
      return JSON.parse(fs.readFileSync(this.#file, 'utf8'));
    } catch {
      return fallback;
    }
  }

  write(value, { immediate = false } = {}) {
    this.#pending = value;
    if (immediate) return this.flush();
    if (this.#timer) return;
    this.#timer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#pending === null) return;
    const tmp = `${this.#file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.#pending, null, 2));
    fs.renameSync(tmp, this.#file);
    this.#pending = null;
  }
}
