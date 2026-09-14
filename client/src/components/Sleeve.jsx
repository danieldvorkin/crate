import { Link, NavLink } from 'react-router';
import { useApp } from '../store/app.jsx';
import { useJobs } from '../store/jobs.jsx';
import { Disc } from './Disc.jsx';

/**
 * The black jacket. The die-cut hole on the left shows whatever record is
 * on the platter right now — click it to go to the queue.
 */
export function Sleeve({ locked = false }) {
  return locked ? <SleeveFrame /> : <SleeveLive />;
}

function SleeveLive() {
  const { active, activeTrack, queued } = useJobs();
  const live = Boolean(active);
  const spinningTrack = activeTrack || active?.tracks.find((t) => t.status === 'pending') || null;

  let statusText = 'Idle';
  if (active) {
    const done = active.counts.done + active.counts.skipped + active.counts.failed;
    statusText = `${done}/${active.counts.total}`;
    if (queued.length) statusText += ` · ${queued.length} waiting`;
  } else if (queued.length) {
    statusText = `${queued.length} queued`;
  }

  return (
    <SleeveFrame
      hole={
        <Link to="/queue" className="sleeve__hole" aria-label={live ? `Downloading: ${spinningTrack?.name || active.title}` : 'Queue'} title={live ? spinningTrack?.name : 'Queue'}>
          {live ? <Disc src={spinningTrack?.cover || active.source?.cover} spinning progress={spinningTrack?.progress ?? 0} state="active" /> : <span className="sleeve__hole-idle" />}
        </Link>
      }
      nav
      status={
        <div className="sleeve__status" data-live={live} aria-live="polite">
          <span className="dot" />
          <span>{statusText}</span>
        </div>
      }
    />
  );
}

function SleeveFrame({ hole, nav = false, status = null }) {
  const { hosted, logout, auth, capabilities } = useApp();
  return (
    <header className="sleeve">
      <div className="sleeve__inner">
        {hole || (
          <span className="sleeve__hole" aria-hidden="true">
            <span className="sleeve__hole-idle" />
          </span>
        )}
        <Link to="/" className="sleeve__wordmark display">
          Crate
        </Link>
        {nav && (
          <nav className="sleeve__nav" aria-label="Main">
            <NavLink to="/" end className="sleeve__link">
              Search
            </NavLink>
            <NavLink to="/queue" className="sleeve__link">
              Queue
            </NavLink>
            {capabilities.library !== false && (
              <NavLink to="/library" className="sleeve__link">
                Library
              </NavLink>
            )}
            <NavLink to="/settings" className="sleeve__link">
              Settings
            </NavLink>
          </nav>
        )}
        {status}
        {hosted && auth === 'ok' && (
          <button className="sleeve__link" onClick={logout} style={{ marginLeft: status ? 8 : 'auto' }}>
            Sign out
          </button>
        )}
      </div>
    </header>
  );
}
