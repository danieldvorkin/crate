import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { duration } from '../lib/format.js';
import { useApp } from '../store/app.jsx';
import { Disc } from './Disc.jsx';
import { Icon } from './Icons.jsx';

/**
 * Docked audio player. `nowPlaying` is { track, list } — the list lets
 * prev/next walk the visible library order.
 */
export function Player() {
  const { nowPlaying, setNowPlaying } = useApp();
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const track = nowPlaying?.track || null;

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;
    el.src = api.streamUrl(track.path);
    el.play().catch(() => setPlaying(false));
  }, [track?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (!track) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play();
    else el.pause();
  }

  function step(dir) {
    const list = nowPlaying?.list || [];
    const i = list.findIndex((t) => t.path === track?.path);
    const next = list[i + dir];
    if (next) setNowPlaying({ track: next, list });
  }

  function close() {
    audioRef.current?.pause();
    setNowPlaying(null);
    setTime(0);
    setLength(0);
  }

  const played = length ? (time / length) * 100 : 0;

  return (
    <div className={`player ${track ? 'player--open' : ''}`} aria-hidden={!track}>
      <audio
        ref={audioRef}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
        onEnded={() => step(1)}
      />
      {track && (
        <div className="player__inner">
          <Disc src={track.hasCover ? api.coverUrl(track.path) : null} spinning={playing} />
          <div className="player__transport">
            <button className="player__btn" onClick={() => step(-1)} aria-label="Previous">
              <Icon.Prev />
            </button>
            <button className="player__btn player__btn--main" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? <Icon.Pause /> : <Icon.Play />}
            </button>
            <button className="player__btn" onClick={() => step(1)} aria-label="Next">
              <Icon.Next />
            </button>
          </div>
          <div className="player__scrub">
            <div className="player__info">
              <div className="player__title">{track.title}</div>
              <div className="player__sub">{track.artist}</div>
            </div>
            <span className="player__time">{duration(time)}</span>
            <input
              type="range"
              className="player__range"
              min={0}
              max={length || 0}
              step={0.5}
              value={time}
              onChange={(e) => {
                audioRef.current.currentTime = Number(e.target.value);
              }}
              style={{ '--played': `${played}%` }}
              aria-label="Seek"
            />
            <span className="player__time">{duration(length)}</span>
          </div>
          <button className="player__btn player__close" onClick={close} aria-label="Close player">
            <Icon.X />
          </button>
        </div>
      )}
    </div>
  );
}
