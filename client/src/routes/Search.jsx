import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api.js';
import { Disc } from '../components/Disc.jsx';
import { FolderPicker } from '../components/FolderPicker.jsx';
import { Icon } from '../components/Icons.jsx';
import { TrackRow } from '../components/TrackRow.jsx';
import { artists, longDuration, plural } from '../lib/format.js';
import { clearUnpinned, forget, remember, togglePin, useRecentSearches } from '../lib/recent.js';
import { useApp } from '../store/app.jsx';
import { useJobs } from '../store/jobs.jsx';

const SPOTIFY = /open\.spotify\.com\/|^spotify:/;

export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const [input, setInput] = useState(q);
  const [state, setState] = useState({ mode: q ? 'loading' : 'idle' });
  const [selected, setSelected] = useState(() => new Set());
  const [folder, setFolder] = useState(null);
  const [format, setFormat] = useState(null);
  const { settings, formats, toast, engine, hosted } = useApp();
  const { create } = useJobs();
  const inputRef = useRef(null);
  const abortRef = useRef(null);

  // Defaults come from settings once they load; a user choice sticks after that.
  const activeFolder = folder ?? settings?.lastFolder ?? '';
  const activeFormat = format ?? settings?.format ?? 'mp3';

  useEffect(() => {
    setInput(q);
    if (!q) return setState({ mode: 'idle' });
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ mode: 'loading', isLink: SPOTIFY.test(q) });
    api
      .search(q, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.mode === 'resolved') {
          setSelected(new Set(res.songs.map((s) => s.url)));
          setState({ mode: 'resolved', source: res.source, songs: res.songs });
          remember({
            id: res.source.url,
            kind: res.source.kind,
            label: res.source.name,
            sub: res.source.owner || artists(res.source.artists) || `${res.songs.length} tracks`,
            cover: res.source.cover || null,
          });
        } else {
          setState({ mode: 'search', ...res });
          if (res.tracks?.length || res.albums?.length) {
            remember({ id: `q:${q.toLowerCase()}`, kind: 'search', label: q, sub: `${(res.tracks || []).length + (res.albums || []).length} results` });
          }
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ mode: 'error', message: err.message });
      });
    return () => controller.abort();
  }, [q]);

  useEffect(() => {
    if (!q) inputRef.current?.focus();
  }, [q]);

  function submit(value = input) {
    const v = value.trim();
    if (!v) return;
    if (v === q) setParams({ q: v }, { replace: true }); // re-run
    else setParams({ q: v });
  }

  function onPaste(e) {
    const text = e.clipboardData.getData('text').trim();
    if (SPOTIFY.test(text)) {
      e.preventDefault();
      setInput(text);
      submit(text);
    }
  }

  const songs = state.songs || [];
  const selectedSongs = useMemo(() => songs.filter((s) => selected.has(s.url)), [songs, selected]);
  const allSelected = songs.length > 0 && selectedSongs.length === songs.length;

  function toggle(url) {
    setSelected((set) => {
      const next = new Set(set);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }

  async function download(tracks, source) {
    if (!tracks.length) return;
    try {
      // The server takes 500 tracks per job; bigger playlists go in as several jobs.
      let queued = 0;
      for (let i = 0; i < tracks.length; i += 500) {
        queued += (await create({ tracks: tracks.slice(i, i + 500), source, folder: activeFolder, format: activeFormat })).tracks.length;
      }
      const where = activeFolder || 'the library root';
      toast(hosted ? `Queued ${plural(queued, 'track')} — saves to this device when done` : `Queued ${plural(queued, 'track')} → ${where}`, {
        action: { to: '/queue', label: 'View queue' },
      });
    } catch (err) {
      toast(err.message, { kind: 'err' });
    }
  }

  const engineDown = engine && !engine.ok;

  return (
    <main className="page">
      <section className="search-hero">
        <h1 className="search-hero__title display">
          Spotify link in. <em>Tagged files</em> out.
        </h1>
        <form
          className="search-bar"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          role="search"
        >
          <Icon.Search />
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={onPaste}
            placeholder="Paste a Spotify link, or search for a track, album, or playlist"
            aria-label="Search or paste a Spotify link"
            autoComplete="off"
            spellCheck={false}
          />
          {input && (
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              onClick={() => {
                setInput('');
                setParams({});
                inputRef.current?.focus();
              }}
              aria-label="Clear"
            >
              <Icon.X />
            </button>
          )}
          <button type="submit" className="btn btn--sleeve btn--lg" disabled={!input.trim() || state.mode === 'loading'}>
            {state.mode === 'loading' ? <span className="spinner" /> : null}
            {state.mode === 'loading' ? 'Looking up' : 'Look up'}
          </button>
        </form>
        <div className="search-hint">
          <span>Playlists and albums expand into a track list you can trim before downloading.</span>
          <span>
            <kbd>Enter</kbd> to look up
          </span>
        </div>
      </section>

      {engineDown && (
        <div className="notice notice--err">
          <span>
            <strong>The download engine isn’t reachable.</strong> No Python with spotdl was found — check Settings for what was tried.
          </span>
        </div>
      )}

      {state.mode === 'loading' && <LoadingList isLink={state.isLink} />}

      {state.mode === 'error' && (
        <div className="notice notice--err">
          <span>
            <strong>Couldn’t look that up.</strong> {state.message}
          </span>
          <button className="btn btn--sm btn--secondary" onClick={() => submit()}>
            Try again
          </button>
        </div>
      )}

      {state.mode === 'search' && (
        <SearchResults state={state} onOpen={(url) => setParams({ q: url })} onDownload={(t) => download([t], { kind: 'track', name: t.name, cover: t.cover, url: t.url })} />
      )}

      {state.mode === 'resolved' && (
        <section className="panel">
          <header className="source">
            <Disc src={state.source.cover} size="xl" />
            <div className="source__body">
              <div className="eyebrow source__kind">
                {state.source.kind}
                {state.source.owner ? ` · by ${state.source.owner}` : ''}
                {state.source.artists?.length && state.source.kind !== 'track' ? ` · ${artists(state.source.artists)}` : ''}
              </div>
              <h2 className="source__name display">{state.source.name}</h2>
              <div className="source__meta">
                {plural(songs.length, 'track')}
                {state.source.duration ? ` · ${longDuration(state.source.duration)}` : ''}
                {' · '}
                <a href={state.source.url} target="_blank" rel="noreferrer">
                  Open in Spotify
                </a>
              </div>
            </div>
          </header>

          <div className="panel__head" style={{ borderTop: 0 }}>
            <div className="download-bar">
              {songs.length > 1 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    className="check"
                    checked={allSelected}
                    ref={(el) => el && (el.indeterminate = selectedSongs.length > 0 && !allSelected)}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(songs.map((s) => s.url)))}
                  />
                  <span className="muted" style={{ fontSize: 'var(--text-sm)' }}>
                    {selectedSongs.length} of {songs.length}
                  </span>
                </label>
              )}
              <div className="download-bar__to">
                <Icon.Folder style={{ width: 16, height: 16 }} />
                <span>Save to</span>
                <FolderPicker value={activeFolder} onChange={setFolder} size="sm" />
              </div>
              <select className="select select--sm" value={activeFormat} onChange={(e) => setFormat(e.target.value)} aria-label="Format">
                {formats.map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                    {f === 'mp3' && settings?.bitrate && settings.bitrate !== 'auto' && settings.bitrate !== 'disable' ? ` · ${settings.bitrate}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="panel__actions">
              <button className="btn btn--primary btn--lg" disabled={!selectedSongs.length || engineDown} onClick={() => download(selectedSongs, state.source)}>
                <Icon.Download />
                Download {songs.length > 1 ? plural(selectedSongs.length, 'track') : ''}
              </button>
            </div>
          </div>

          <div role="table">
            {songs.map((s, i) => (
              <TrackRow
                key={s.url}
                track={s}
                selectable={songs.length > 1}
                selected={selected.has(s.url)}
                onToggle={() => toggle(s.url)}
                index={songs.length > 1 ? i + 1 : null}
                showAlbum={state.source.kind !== 'album'}
              />
            ))}
          </div>
        </section>
      )}

      {state.mode === 'idle' && <Recent onOpen={(entry) => setParams({ q: entry.kind === 'search' ? entry.label : entry.id })} />}
    </main>
  );
}

const KIND_TAG = { search: 'search', track: 'track', album: 'album', playlist: 'playlist', artist: 'artist' };

function Recent({ onOpen }) {
  const recent = useRecentSearches();
  if (!recent.length) return <IdleHint />;

  const pinnedCount = recent.filter((e) => e.pinned).length;

  return (
    <section aria-label="Recent searches">
      <div className="section-label">
        <h2 className="display">Recent</h2>
        <span className="mono">{recent.length}</span>
        {recent.length > pinnedCount && (
          <button className="btn btn--ghost btn--sm" style={{ marginLeft: 'auto' }} onClick={clearUnpinned}>
            Clear unpinned
          </button>
        )}
      </div>
      <div className="recent-grid">
        {recent.map((entry) => (
          <div key={entry.id} className={`recent-card ${entry.pinned ? 'recent-card--pinned' : ''}`}>
            <button className="recent-card__open" onClick={() => onOpen(entry)} title={`Search again: ${entry.label}`}>
              {entry.kind === 'search' ? (
                <span className="recent-card__glyph">
                  <Icon.Search />
                </span>
              ) : (
                <Disc src={entry.cover} size="sm" />
              )}
              <span className="recent-card__body">
                <span className="recent-card__label">{entry.label}</span>
                <span className="recent-card__sub">
                  <span className="recent-card__kind">{KIND_TAG[entry.kind] || entry.kind}</span>
                  {entry.sub ? ` · ${entry.sub}` : ''}
                </span>
              </span>
            </button>
            <button
              className={`recent-card__pin ${entry.pinned ? 'is-pinned' : ''}`}
              onClick={() => togglePin(entry.id)}
              aria-pressed={entry.pinned}
              title={entry.pinned ? 'Unpin' : 'Pin to keep'}
              aria-label={entry.pinned ? `Unpin ${entry.label}` : `Pin ${entry.label}`}
            >
              {entry.pinned ? <Icon.PinFilled /> : <Icon.Pin />}
            </button>
            <button className="recent-card__remove" onClick={() => forget(entry.id)} title="Remove" aria-label={`Remove ${entry.label}`}>
              <Icon.X />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function SearchResults({ state, onOpen, onDownload }) {
  const { tracks = [], albums = [], playlists = [] } = state;
  const nothing = !tracks.length && !albums.length && !playlists.length;
  if (nothing) {
    return (
      <div className="empty">
        <h2 className="empty__title display">No matches</h2>
        <p>Nothing on Spotify matched “{state.query}”. Try the artist and title together, or paste a link.</p>
      </div>
    );
  }
  return (
    <div className="results-grid">
      <section>
        <div className="section-label">
          <h2 className="display">Tracks</h2>
          <span className="mono">{tracks.length}</span>
        </div>
        <div className="panel" role="table">
          {tracks.map((t) => (
            <div className="track track--nocheck" key={t.url} role="row">
              <Disc src={t.cover} />
              <div className="track__main">
                <div className="track__title">
                  {t.name}
                  {t.explicit && <span className="explicit">E</span>}
                </div>
                <div className="track__sub">{artists(t.artists)}</div>
              </div>
              <div className="track__album" title={t.album || ''}>
                {t.album}
              </div>
              <div className="track__dur mono">{formatDur(t.duration)}</div>
              <div className="track__status">
                <button className="btn btn--secondary btn--sm" onClick={() => onDownload(t)}>
                  <Icon.Download />
                  Download
                </button>
              </div>
            </div>
          ))}
          {!tracks.length && <div className="empty" style={{ padding: 28 }}>No tracks matched.</div>}
        </div>
        {!state.official && (
          <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 10 }}>
            Album and playlist search needs your own Spotify API credentials in <code className="mono">~/.spotdl/config.json</code>. Links always work.
          </p>
        )}
      </section>

      <aside>
        {albums.length > 0 && (
          <>
            <div className="section-label">
              <h2 className="display">Albums</h2>
              <span className="mono">{albums.length}</span>
            </div>
            <div className="result-list">
              {albums.map((a) => (
                <button className="result-card" key={a.url} onClick={() => onOpen(a.url)}>
                  <Disc src={a.cover} />
                  <div>
                    <div className="result-card__title">{a.name}</div>
                    <div className="result-card__sub">
                      {artists(a.artists)}
                      {a.year ? ` · ${a.year}` : ''}
                    </div>
                  </div>
                  <span className="result-card__kind">{a.count} trk</span>
                </button>
              ))}
            </div>
          </>
        )}
        {playlists.length > 0 && (
          <>
            <div className="section-label">
              <h2 className="display">Playlists</h2>
              <span className="mono">{playlists.length}</span>
            </div>
            <div className="result-list">
              {playlists.map((p) => (
                <button className="result-card" key={p.url} onClick={() => onOpen(p.url)}>
                  <Disc src={p.cover} />
                  <div>
                    <div className="result-card__title">{p.name}</div>
                    <div className="result-card__sub">{p.owner ? `by ${p.owner}` : 'Playlist'}</div>
                  </div>
                  <span className="result-card__kind">{p.count ?? '–'} trk</span>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

function formatDur(s) {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function LoadingList({ isLink }) {
  return (
    <div className="panel" aria-busy="true" aria-label={isLink ? 'Reading the link' : 'Searching'}>
      {isLink && (
        <div className="source">
          <span className="skeleton" style={{ width: 120, height: 120, borderRadius: '50%' }} />
          <div style={{ flex: 1 }}>
            <span className="skeleton skeleton--line" style={{ width: 80 }} />
            <span className="skeleton skeleton--line" style={{ width: '50%', height: 28, marginTop: 10 }} />
            <span className="skeleton skeleton--line" style={{ width: 160, marginTop: 10 }} />
          </div>
        </div>
      )}
      {Array.from({ length: isLink ? 6 : 4 }).map((_, i) => (
        <div className="skeleton-row" key={i}>
          <span className="skeleton skeleton--disc" />
          <div>
            <span className="skeleton skeleton--line" style={{ display: 'block', width: `${55 + ((i * 17) % 30)}%` }} />
            <span className="skeleton skeleton--line" style={{ display: 'block' }} />
          </div>
          <span className="skeleton skeleton--line" />
        </div>
      ))}
      {isLink && (
        <div className="panel__foot">
          <span className="spinner" style={{ color: 'var(--ink-3)' }} />
          Reading every track in the list — big playlists take a few seconds.
        </div>
      )}
    </div>
  );
}

function IdleHint() {
  return (
    <div className="empty" style={{ paddingTop: 24 }}>
      <div className="empty__art">
        <Disc size="lg" />
      </div>
      <p>
        Search finds tracks, albums, and playlists on Spotify. A link skips straight to the track list. Everything you download is tagged with artwork and lands in the
        folder you pick.
      </p>
    </div>
  );
}
