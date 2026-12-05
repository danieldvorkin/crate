import { useState } from 'react';
import { api, saveToDevice } from '../api.js';
import { Disc } from '../components/Disc.jsx';
import { Empty } from '../components/Empty.jsx';
import { Icon } from '../components/Icons.jsx';
import { Stamp } from '../components/Stamp.jsx';
import { TrackRow } from '../components/TrackRow.jsx';
import { folderLabel, plural, relativeTime } from '../lib/format.js';
import { useApp } from '../store/app.jsx';
import { jobProgress, useJobs } from '../store/jobs.jsx';

export default function Queue() {
  const { jobs, loaded, connected, cancel, retry, remove, clearFinished } = useJobs();
  const { toast, folders, hosted } = useApp();

  const running = jobs.filter((j) => j.status === 'running');
  const queued = jobs.filter((j) => j.status === 'queued');
  const finished = jobs.filter((j) => ['done', 'failed', 'cancelled'].includes(j.status));

  const act = (fn, okMessage) => async (id) => {
    try {
      await fn(id);
      if (okMessage) toast(okMessage);
    } catch (err) {
      toast(err.message, { kind: 'err' });
    }
  };

  const handlers = {
    onCancel: act(cancel),
    onRetry: act(retry, 'Retrying what didn’t finish'),
    onRemove: act(remove),
    onDownload: hosted
      ? (job) => {
          const landed = job.counts.done + job.counts.skipped;
          const name = landed === 1 ? job.tracks.find((t) => t.path)?.path.split('/').pop() : `${job.title}.zip`;
          saveToDevice(api.jobDownloadUrl(job.id), name);
          toast(`Saving ${name} to this device`);
        }
      : null,
  };

  if (!loaded) return <main className="page" aria-busy="true" />;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Queue</div>
          <h1 className="page-title display">On the platter</h1>
        </div>
        {finished.length > 0 && (
          <button className="btn btn--ghost" onClick={act(clearFinished)}>
            Clear finished
          </button>
        )}
      </div>

      {!connected && (
        <div className="notice notice--warn">
          <span>
            <strong>Reconnecting…</strong> Live updates paused. Downloads keep running on the server.
          </span>
        </div>
      )}

      {jobs.length === 0 && (
        <div className="panel">
          <Empty title="Nothing on the platter" action={{ to: '/', label: 'Search for something' }}>
            Paste a Spotify link in Search and it lands here while it downloads.
          </Empty>
        </div>
      )}

      {running.map((job) => (
        <JobCard key={job.id} job={job} root={folders.root} defaultOpen {...handlers} />
      ))}

      {queued.length > 0 && (
        <div className="section-label">
          <h2 className="display">Up next</h2>
          <span className="mono">{queued.length}</span>
        </div>
      )}
      {queued.map((job) => (
        <JobCard key={job.id} job={job} root={folders.root} {...handlers} />
      ))}

      {finished.length > 0 && (
        <div className="section-label">
          <h2 className="display">Finished</h2>
          <span className="mono">{finished.length}</span>
        </div>
      )}
      {finished.map((job) => (
        <JobCard key={job.id} job={job} root={folders.root} {...handlers} />
      ))}
    </main>
  );
}

function JobCard({ job, root, defaultOpen = false, onCancel, onRetry, onRemove, onDownload }) {
  const [open, setOpen] = useState(defaultOpen || job.status === 'failed');
  const progress = jobProgress(job);
  const live = job.status === 'running';
  const activeTrack = job.tracks.find((t) => t.status === 'active');
  const cover = activeTrack?.cover || job.source?.cover || job.tracks[0]?.cover;
  const canRetry = ['failed', 'cancelled', 'done'].includes(job.status) && job.tracks.some((t) => t.status === 'failed' || t.status === 'cancelled');
  const { counts } = job;
  const canDownload = onDownload && !job.filesGone && job.status !== 'running' && job.status !== 'queued' && job.tracks.some((t) => t.path && (t.status === 'done' || t.status === 'skipped'));
  const finishedCount = counts.done + counts.skipped + counts.failed;

  let summary;
  if (job.status === 'running') summary = `${finishedCount} of ${counts.total}`;
  else if (job.status === 'queued')
    summary = job.notBefore
      ? `Retrying ${plural(counts.total, 'track')} at ${new Date(job.notBefore).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : `${plural(counts.total, 'track')} waiting`;
  else {
    const bits = [];
    if (counts.done) bits.push(`${counts.done} downloaded`);
    if (counts.skipped) bits.push(`${counts.skipped} already there`);
    if (counts.failed) bits.push(`${counts.failed} failed`);
    summary = bits.join(' · ') || 'Nothing downloaded';
  }

  return (
    <article className={`panel job job--${job.status} ${open ? 'job--open' : ''}`}>
      <header className="job__head">
        <Disc src={cover} size="lg" spinning={live} progress={progress} state={job.status === 'running' ? 'active' : job.status === 'done' ? 'done' : job.status === 'failed' ? 'failed' : 'skipped'} />
        <div style={{ minWidth: 0 }}>
          <h2 className="job__title display" title={job.title}>
            {job.title}
          </h2>
          <div className="job__meta">
            <Stamp status={job.status} solid />
            <span>{summary}</span>
            <span className="mono">
              {job.options.format.toUpperCase()}
              {job.options.bitrate && job.options.bitrate !== 'auto' && job.options.bitrate !== 'disable' ? ` ${job.options.bitrate}` : ''}
            </span>
            <span className="muted">{relativeTime(job.finishedAt || job.startedAt || job.createdAt)}</span>
            {job.filesGone && <span className="muted">· cleared from server</span>}
          </div>
          <div className="job__dest" title={job.destination}>
            <Icon.Folder style={{ width: 12, height: 12, verticalAlign: -2, marginRight: 4 }} />
            {folderLabel(job.destination, root)}
          </div>
        </div>
        <div className="job__actions">
          {canDownload && (
            <button className="btn btn--primary btn--sm" onClick={() => onDownload(job)}>
              <Icon.Download />
              {counts.done + counts.skipped === 1 ? 'Download' : 'Download zip'}
            </button>
          )}
          {(job.status === 'running' || job.status === 'queued') && (
            <button className="btn btn--secondary btn--sm" onClick={() => onCancel(job.id)}>
              Cancel
            </button>
          )}
          {canRetry && (
            <button className="btn btn--secondary btn--sm" onClick={() => onRetry(job.id)}>
              <Icon.Retry />
              {counts.failed ? 'Retry failed' : 'Retry'}
            </button>
          )}
          {job.status !== 'running' && job.status !== 'queued' && (
            <button className="btn btn--ghost btn--icon btn--sm" onClick={() => onRemove(job.id)} aria-label="Remove from list" title="Remove from list">
              <Icon.X />
            </button>
          )}
          <button className="btn btn--ghost btn--sm job__toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {plural(counts.total, 'track')}
            <Icon.Chevron />
          </button>
        </div>
      </header>
      <div className="job__bar" aria-hidden="true">
        <div className="job__bar-fill" style={{ width: `${progress}%` }} />
      </div>
      {job.error && <div className="job__error">{job.error}</div>}
      <div className="job__tracks" role="table">
        {open && job.tracks.map((t) => <TrackRow key={t.url} track={t} live />)}
      </div>
      {open && <JobLog logs={job.logs} />}
    </article>
  );
}

function JobLog({ logs }) {
  const [show, setShow] = useState(false);
  const lines = (logs || []).filter((l) => l.level === 'ERROR' || l.level === 'WARNING');
  if (!lines.length) return null;
  return (
    <div className="job__log">
      <button className="btn btn--ghost btn--sm" onClick={() => setShow((s) => !s)} aria-expanded={show}>
        {show ? 'Hide' : 'Show'} log · {lines.length} {lines.length === 1 ? 'line' : 'lines'}
      </button>
      {show && (
        <pre className="job__log-body">
          {lines.map((l, i) => (
            <div key={i}>
              <span className={`job__log-level job__log-level--${l.level.toLowerCase()}`}>{l.level}</span> {l.message}
            </div>
          ))}
        </pre>
      )}
    </div>
  );
}
