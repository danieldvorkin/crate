import { useSyncExternalStore } from 'react';

/**
 * Recent searches, kept in localStorage on this device. Two kinds of entry:
 * a plain text search, or a resolved Spotify link (track/album/playlist/
 * artist) which carries its cover and name. Pinned entries sort first and
 * are never evicted; the rest are capped.
 */

const KEY = 'crate.recent.v2';
const CAP = 14; // unpinned entries kept

const listeners = new Set();
let cache = null;

function read() {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
    cache = Array.isArray(parsed) ? parsed : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota — the in-memory copy still drives this tab */
  }
  listeners.forEach((fn) => fn());
}

function sort(list) {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
}

/** Record a search. `entry` needs at least { id, kind, label }. */
export function remember(entry) {
  if (!entry?.id) return;
  const list = read();
  const existing = list.find((e) => e.id === entry.id);
  const merged = { ...existing, ...entry, at: Date.now(), pinned: existing?.pinned || false };
  const rest = list.filter((e) => e.id !== entry.id);
  const next = [merged, ...rest];
  // Evict oldest unpinned beyond the cap.
  const unpinned = next.filter((e) => !e.pinned);
  if (unpinned.length > CAP) {
    const keep = new Set(sort(unpinned).slice(0, CAP).map((e) => e.id));
    write(next.filter((e) => e.pinned || keep.has(e.id)));
  } else {
    write(next);
  }
}

export function togglePin(id) {
  write(read().map((e) => (e.id === id ? { ...e, pinned: !e.pinned } : e)));
}

export function forget(id) {
  write(read().filter((e) => e.id !== id));
}

export function clearUnpinned() {
  write(read().filter((e) => e.pinned));
}

function subscribe(fn) {
  listeners.add(fn);
  const onStorage = (e) => {
    if (e.key === KEY) {
      cache = null; // another tab changed it
      fn();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

const EMPTY = [];
let snapshot = EMPTY;
function getSnapshot() {
  const sorted = sort(read());
  // Keep a stable reference when nothing changed so React doesn't loop.
  if (snapshot.length === sorted.length && snapshot.every((e, i) => e === sorted[i])) return snapshot;
  snapshot = sorted;
  return snapshot;
}

export function useRecentSearches() {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
}
