import { useEffect, useMemo, useState } from 'react';
import { api, saveToDevice } from '../api.js';
import { Disc } from '../components/Disc.jsx';
import { Empty } from '../components/Empty.jsx';
import { Icon } from '../components/Icons.jsx';
import { bytes, duration, plural } from '../lib/format.js';
import { useApp } from '../store/app.jsx';
import { useJobs } from '../store/jobs.jsx';

function shortPath(p) {
  return p ? p.replace(/^\/Users\/[^/]+/, '~') : '';
}

export default function Library() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [folder, setFolder] = useState('all');
  const [filter, setFilter] = useState('');
  const { nowPlaying, setNowPlaying, toast, capabilities, hosted } = useApp();
  const { jobs } = useJobs();

  // Re-scan whenever a job finishes so new files show up without a refresh.
  const finishedStamp = jobs.filter((j) => j.status === 'done').map((j) => j.finishedAt).join('|');

  useEffect(() => {
    let cancelled = false;
    api
      .library()
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [finishedStamp]);

  const folders = useMemo(() => {
    if (!data) return [];
    const counts = new Map();
    for (const t of data.tracks) counts.set(t.folder, (counts.get(t.folder) || 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }));
  }, [data]);

  const visible = useMemo(() => {
    if (!data) return [];
    const q = filter.trim().toLowerCase();
    return data.tracks.filter((t) => (folder === 'all' || t.folder === folder) && (!q || `${t.title} ${t.artist} ${t.album} ${t.name}`.toLowerCase().includes(q)));
  }, [data, folder, filter]);

  async function reveal(t) {
    try {
      await api.reveal(t.path);
    } catch (err) {
      toast(err.message, { kind: 'err' });
    }
  }

  async function remove(t) {
    if (!window.confirm(`Delete “${t.name}” from disk? This can’t be undone.`)) return;
    try {
      await api.deleteFile(t.path);
      setData((d) => ({ ...d, tracks: d.tracks.filter((x) => x.path !== t.path) }));
      if (nowPlaying?.track.path === t.path) setNowPlaying(null);
      toast('Deleted');
    } catch (err) {
      toast(err.message, { kind: 'err' });
    }
  }

  const rootName = data?.root?.split('/').pop();

  function downloadFolder() {
    const name = folder === 'all' ? '' : folder;
    saveToDevice(api.folderDownloadUrl(name), `${name || rootName}.zip`);
    toast(`Zipping ${name || rootName} — the save starts when it’s ready`);
  }

  return (
    <main className="page" style={{ paddingBottom: nowPlaying ? 140 : undefined }}>
      <div className="page-head">
        <div>
          <div className="eyebrow">Library</div>
          <h1 className="page-title display">The crate</h1>
        </div>
        {data && (
          <div className="mono muted" title={shortPath(data.root)} style={{ whiteSpace: 'nowrap' }}>
            {plural(data.tracks.length, 'track')}
          </div>
        )}
      </div>

      {error && (
        <div className="notice notice--err">
          <span>
            <strong>Couldn’t read the library.</strong> {error}
          </span>
        </div>
      )}

      {data && data.tracks.length > 0 && (
        <>
          <div className="library-tools">
            <div className="search-bar">
              <Icon.Search />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by title, artist, or album" aria-label="Filter library" />
              {filter && (
                <button className="btn btn--ghost btn--icon btn--sm" onClick={() => setFilter('')} aria-label="Clear filter">
                  <Icon.X />
                </button>
              )}
            </div>
            {hosted && (
              <button className="btn btn--secondary" onClick={downloadFolder} title="Zip this folder and save it to this device">
                <Icon.Download />
                {folder === 'all' ? 'Download root folder' : `Download ${folder || rootName}`}
              </button>
            )}
          </div>
          {folders.length > 1 && (
            <div className="folder-tabs" role="tablist" aria-label="Folders">
              <button role="tab" aria-selected={folder === 'all'} className={`folder-tab ${folder === 'all' ? 'folder-tab--active' : ''}`} onClick={() => setFolder('all')}>
                Everything <span className="count">{data.tracks.length}</span>
              </button>
              {folders.map(([name, count]) => (
                <button key={name} role="tab" aria-selected={folder === name} className={`folder-tab ${folder === name ? 'folder-tab--active' : ''}`} onClick={() => setFolder(name)}>
                  {name || rootName} <span className="count">{count}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="panel" role="table">
        {!data && !error && (
          <>
            {Array.from({ length: 6 }).map((_, i) => (
              <div className="skeleton-row" key={i}>
                <span className="skeleton skeleton--disc" />
                <div>
                  <span className="skeleton skeleton--line" style={{ display: 'block', width: `${50 + ((i * 23) % 35)}%` }} />
                  <span className="skeleton skeleton--line" style={{ display: 'block' }} />
                </div>
                <span className="skeleton skeleton--line" />
              </div>
            ))}
          </>
        )}
        {data && data.tracks.length === 0 && (
          <Empty title="No tracks yet" action={{ to: '/', label: 'Search for something' }}>
            Anything you download lands here, sorted newest first. Files already in {rootName} show up too.
          </Empty>
        )}
        {data && data.tracks.length > 0 && visible.length === 0 && (
          <div className="empty">
            <h2 className="empty__title display">Nothing matches</h2>
            <p>No tracks match “{filter}” in this folder.</p>
          </div>
        )}
        {visible.map((t) => {
          const playing = nowPlaying?.track.path === t.path;
          return (
            <div className={`record ${playing ? 'record--playing' : ''}`} key={t.path} role="row">
              <button className="record__play" onClick={() => setNowPlaying(playing ? null : { track: t, list: visible })} aria-label={playing ? `Stop ${t.title}` : `Play ${t.title}`}>
                <Disc src={t.hasCover ? api.coverUrl(t.path) : null} spinning={playing} />
                {playing ? <Icon.Pause /> : <Icon.Play />}
              </button>
              <div className="track__main">
                <div className="track__title">{t.title}</div>
                <div className="track__sub">{t.artist || <span className="muted">Unknown artist</span>}</div>
              </div>
              <div className="record__folder" title={t.folder || rootName}>
                {t.folder || rootName}
              </div>
              <div className="record__spec">
                {t.format.toUpperCase()}
                {t.bitrate ? ` ${t.bitrate}k` : ''}
                {t.size ? ` · ${bytes(t.size)}` : ''}
              </div>
              <div className="track__dur mono record__dur">{duration(t.duration)}</div>
              <div className="record__actions">
                {hosted && (
                  <button
                    className="btn btn--ghost btn--icon btn--sm"
                    onClick={() => saveToDevice(api.downloadUrl(t.path), t.name)}
                    title="Save to this device"
                    aria-label="Save to this device"
                  >
                    <Icon.Download />
                  </button>
                )}
                {capabilities.reveal && (
                  <button className="btn btn--ghost btn--icon btn--sm" onClick={() => reveal(t)} title="Show in Finder" aria-label="Show in Finder">
                    <Icon.Reveal />
                  </button>
                )}
                <button className="btn btn--ghost btn--icon btn--sm btn--danger" onClick={() => remove(t)} title="Delete file" aria-label="Delete file">
                  <Icon.Trash />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}
