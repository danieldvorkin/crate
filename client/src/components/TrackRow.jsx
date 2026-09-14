import { artists, duration } from '../lib/format.js';
import { Disc } from './Disc.jsx';
import { Stamp } from './Stamp.jsx';

const SPINNING = new Set(['active']);

/**
 * One track. Used in three moods:
 *  - selectable (search results / resolved lists): checkbox + plain disc
 *  - live (queue): disc spins and fills, status stamp on the right
 *  - plain: read-only
 */
export function TrackRow({ track, selectable = false, selected = false, onToggle, live = false, index, showAlbum = true }) {
  const status = live ? track.status : null;
  const spinning = live && SPINNING.has(status);
  const dim = live && (status === 'cancelled' || status === 'skipped');
  const classes = ['track', !selectable && 'track--nocheck', !showAlbum && 'track--noalbum', selectable && !selected && 'track--unselected', dim && 'track--dim']
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      {selectable && (
        <input type="checkbox" className="check" checked={selected} onChange={onToggle} aria-label={`Select ${track.name}`} onClick={(e) => e.stopPropagation()} />
      )}
      <Disc src={track.cover} spinning={spinning} progress={live ? track.progress : null} state={live && status !== 'pending' ? status : null} />
      <div className="track__main">
        <div className="track__title">
          {index != null && <span className="mono muted" style={{ marginRight: 8 }}>{String(index).padStart(2, '0')}</span>}
          {track.name}
          {track.explicit && <span className="explicit">E</span>}
        </div>
        <div className="track__sub">{artists(track.artists)}</div>
      </div>
      {showAlbum && (
        <div className="track__album" title={track.album || ''}>
          {track.album}
        </div>
      )}
      <div className="track__dur mono">{duration(track.duration)}</div>
      <div className="track__status">
        {live ? (
          <>
            {status === 'active' && <span className="track__msg">{track.message}</span>}
            <Stamp status={status} />
          </>
        ) : null}
      </div>
      {live && track.error && (
        <div className="track__error" title={track.errorDetail || ''}>
          {track.error}
        </div>
      )}
    </>
  );

  if (selectable) {
    return (
      <div className={classes} onClick={onToggle} role="row" style={{ cursor: 'pointer' }}>
        {content}
      </div>
    );
  }
  return (
    <div className={classes} role="row">
      {content}
    </div>
  );
}
