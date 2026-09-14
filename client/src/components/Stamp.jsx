const LABELS = {
  pending: 'Queued',
  active: 'Downloading',
  done: 'Downloaded',
  skipped: 'Already there',
  failed: 'Failed',
  cancelled: 'Cancelled',
  queued: 'Queued',
  running: 'Downloading',
};

/** A rubber-stamped status word. */
export function Stamp({ status, label, solid = false }) {
  const classes = ['stamp', status && `stamp--${status}`, solid && 'stamp--solid'].filter(Boolean).join(' ');
  return <span className={classes}>{label || LABELS[status] || status}</span>;
}
