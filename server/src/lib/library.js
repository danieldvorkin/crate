import fs from 'node:fs';
import path from 'node:path';
import { parseFile, selectCover } from 'music-metadata';
import { AUDIO_EXTENSIONS } from '../config.js';
import { getSettings } from './settings.js';
import { JsonStore } from './store.js';

const cacheStore = new JsonStore('library-cache.json');
const cache = new Map(Object.entries(cacheStore.read({})));
const MAX_DEPTH = 3;

/**
 * Resolve a user-supplied path and refuse anything outside the library —
 * including via symlinks, which is why the existing part of the path is
 * passed through realpath before the check.
 */
export function safeResolve(p) {
  const root = realpathOr(path.resolve(getSettings().libraryDir));
  const abs = path.resolve(root, p || '');
  const real = realpathOr(abs);
  const inside = (candidate) => candidate === root || candidate.startsWith(root + path.sep);
  if (!inside(abs) || !inside(real)) {
    throw Object.assign(new Error('That path is outside the library folder.'), { status: 403 });
  }
  return real;
}

/** realpath of a path, or of its nearest existing ancestor joined with the rest. */
function realpathOr(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    const parent = path.dirname(p);
    if (parent === p) return p;
    return path.join(realpathOr(parent), path.basename(p));
  }
}

export function listFolders() {
  const root = getSettings().libraryDir;
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => {
      const full = path.join(root, d.name);
      let count = 0;
      try {
        count = fs.readdirSync(full).filter((f) => AUDIO_EXTENSIONS.has(path.extname(f).toLowerCase())).length;
      } catch {
        /* unreadable folder: show it anyway */
      }
      return { name: d.name, count };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export function createFolder(name) {
  const clean = String(name || '')
    .trim()
    .replace(/[/\\:]/g, '-');
  if (!clean || clean.startsWith('.')) throw Object.assign(new Error('Give the folder a name.'), { status: 400 });
  const full = safeResolve(clean);
  fs.mkdirSync(full, { recursive: true });
  return { name: clean, count: 0 };
}

function walk(dir, depth, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth < MAX_DEPTH) walk(full, depth + 1, out);
    } else if (AUDIO_EXTENSIONS.has(path.extname(e.name).toLowerCase())) {
      out.push(full);
    }
  }
}

function guessFromFilename(file) {
  const base = path.basename(file, path.extname(file));
  const m = base.match(/^(?:\d+\s*-\s*)?(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1], title: m[2] } : { artist: null, title: base };
}

async function describe(file, stat) {
  const key = file;
  const stamp = `${stat.mtimeMs}:${stat.size}`;
  const hit = cache.get(key);
  if (hit && hit.stamp === stamp) return hit.entry;

  const guess = guessFromFilename(file);
  const entry = {
    path: file,
    name: path.basename(file),
    title: guess.title,
    artist: guess.artist,
    album: null,
    year: null,
    duration: null,
    bitrate: null,
    format: path.extname(file).slice(1).toLowerCase(),
    size: stat.size,
    hasCover: false,
    addedAt: new Date(stat.mtimeMs).toISOString(),
  };
  try {
    const meta = await parseFile(file, { duration: false, skipPostHeaders: true });
    const c = meta.common;
    entry.title = c.title || entry.title;
    entry.artist = c.artists?.join(', ') || c.artist || entry.artist;
    entry.album = c.album || null;
    entry.year = c.year || null;
    entry.duration = meta.format.duration ? Math.round(meta.format.duration) : null;
    entry.bitrate = meta.format.bitrate ? Math.round(meta.format.bitrate / 1000) : null;
    entry.hasCover = Boolean(selectCover(c.picture));
  } catch {
    /* untagged or odd file: filename guess is fine */
  }
  cache.set(key, { stamp, entry });
  return entry;
}

export async function scanLibrary() {
  const root = getSettings().libraryDir;
  const files = [];
  walk(root, 0, files);

  const tracks = [];
  for (const file of files) {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    const entry = await describe(file, stat);
    tracks.push({ ...entry, folder: path.relative(root, path.dirname(file)) || '' });
  }

  // Drop cache entries for files that no longer exist
  const alive = new Set(files);
  for (const key of cache.keys()) if (!alive.has(key)) cache.delete(key);
  cacheStore.write(Object.fromEntries(cache));

  tracks.sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1));
  return { root, tracks };
}

export async function coverFor(file) {
  const meta = await parseFile(file, { duration: false, skipPostHeaders: true });
  return selectCover(meta.common.picture);
}
