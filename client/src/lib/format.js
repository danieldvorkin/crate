export function duration(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '–:––';
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** "3h 12m" / "48 min" for list totals */
export function longDuration(seconds) {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  return `${m} min`;
}

export function bytes(n) {
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function relativeTime(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.round(diff / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function artists(list) {
  return Array.isArray(list) ? list.join(', ') : list || '';
}

/** Where a job's tracks are, as a short, readable folder label. */
export function folderLabel(destination, root) {
  if (!destination) return '';
  if (root && destination.startsWith(root)) {
    const rel = destination.slice(root.length).replace(/^\//, '');
    return rel || root.split('/').pop();
  }
  return destination.split('/').slice(-2).join('/');
}
