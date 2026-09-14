import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../store/app.jsx';

const OVERWRITE = [
  { value: 'skip', label: 'Skip it', hint: 'Leave the existing file alone (fastest).' },
  { value: 'metadata', label: 'Refresh tags', hint: 'Keep the audio, rewrite artwork and tags.' },
  { value: 'force', label: 'Download again', hint: 'Replace the file with a fresh download.' },
];

export default function Settings() {
  const { settings, engine, formats, bitrates, updateSettings, refreshStatus, refreshFolders, toast } = useApp();
  const [libraryDir, setLibraryDir] = useState('');
  const [cookieFile, setCookieFile] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (settings) {
      setLibraryDir(settings.libraryDir);
      setCookieFile(settings.cookieFile || '');
    }
  }, [settings?.libraryDir, settings?.cookieFile]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!settings) return <main className="page" aria-busy="true" />;

  async function save(patch, okMessage = 'Saved') {
    setSaving(true);
    setErrors({});
    try {
      await updateSettings(patch);
      if (patch.libraryDir !== undefined) await refreshFolders();
      toast(okMessage);
    } catch (err) {
      setErrors(err.fields || { _: err.message });
      toast(err.message, { kind: 'err' });
    } finally {
      setSaving(false);
    }
  }

  async function installDeno() {
    setInstalling(true);
    try {
      await api.installDeno();
      await refreshStatus(true);
      toast('Deno installed');
    } catch (err) {
      toast(err.message, { kind: 'err' });
    } finally {
      setInstalling(false);
    }
  }

  const bitrateDisabled = !['mp3', 'm4a', 'opus', 'ogg'].includes(settings.format);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Settings</div>
          <h1 className="page-title display">How tracks get pressed</h1>
        </div>
      </div>

      <section className="panel">
        <div className="settings-grid">
          <div className="settings-grid__label">
            Library folder
            <p>Every download goes here, into the subfolder you pick at download time.</p>
          </div>
          <div className="settings-grid__control">
            <form
              className="settings-grid__row"
              onSubmit={(e) => {
                e.preventDefault();
                save({ libraryDir }, 'Library folder updated');
              }}
            >
              <input className="input input--mono" value={libraryDir} onChange={(e) => setLibraryDir(e.target.value)} spellCheck={false} aria-label="Library folder path" />
              <button className="btn btn--secondary" type="submit" disabled={saving || libraryDir === settings.libraryDir}>
                Save
              </button>
            </form>
            {errors.libraryDir && <div className="field__error">{errors.libraryDir}</div>}
          </div>
        </div>

        <div className="settings-grid">
          <div className="settings-grid__label">
            Format
            <p>What the file is converted to after download.</p>
          </div>
          <div className="settings-grid__control">
            <div className="settings-grid__row">
              <select className="select" value={settings.format} onChange={(e) => save({ format: e.target.value }, `Format set to ${e.target.value.toUpperCase()}`)} aria-label="Format">
                {formats.map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={settings.bitrate}
                disabled={bitrateDisabled}
                onChange={(e) => save({ bitrate: e.target.value }, `Bitrate set to ${e.target.value}`)}
                aria-label="Bitrate"
                title={bitrateDisabled ? 'Lossless formats have no bitrate setting' : ''}
              >
                {bitrates.map((b) => (
                  <option key={b} value={b}>
                    {b === 'auto' ? 'Auto bitrate' : b === 'disable' ? 'Keep source bitrate' : b}
                  </option>
                ))}
              </select>
            </div>
            <div className="field__hint">
              {settings.format === 'mp3'
                ? '320k is the DJ-safe encode. The source from YouTube Music is ~128k Opus without Premium, 256k with — see below.'
                : bitrateDisabled
                  ? 'Lossless — the bitrate setting doesn’t apply.'
                  : ''}
            </div>
          </div>
        </div>

        <div className="settings-grid">
          <div className="settings-grid__label">
            YouTube Music cookies
            <p>Optional. A Premium session unlocks 256 kbps sources instead of ~128 kbps.</p>
          </div>
          <div className="settings-grid__control">
            <form
              className="settings-grid__row"
              onSubmit={(e) => {
                e.preventDefault();
                save({ cookieFile }, cookieFile.trim() ? 'Cookies file set' : 'Cookies file cleared');
              }}
            >
              <input
                className="input input--mono"
                value={cookieFile}
                onChange={(e) => setCookieFile(e.target.value)}
                placeholder="~/Downloads/music.youtube.com_cookies.txt"
                spellCheck={false}
                aria-label="Cookies file path"
              />
              <button className="btn btn--secondary" type="submit" disabled={saving || cookieFile === (settings.cookieFile || '')}>
                Save
              </button>
            </form>
            {errors.cookieFile && <div className="field__error">{errors.cookieFile}</div>}
            <div className="field__hint">
              Export a Netscape-format cookies.txt while logged in to music.youtube.com (the “Get cookies.txt LOCALLY” extension works). Keep the file private — it’s your login.
            </div>
          </div>
        </div>

        <div className="settings-grid">
          <div className="settings-grid__label">
            If the file already exists
            <p>What happens when a track is already in the folder.</p>
          </div>
          <div className="settings-grid__control">
            {OVERWRITE.map((o) => (
              <label key={o.value} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
                <input type="radio" name="overwrite" value={o.value} checked={settings.overwrite === o.value} onChange={() => save({ overwrite: o.value })} style={{ marginTop: 4, accentColor: 'var(--stamp)' }} />
                <span>
                  <span style={{ fontWeight: 500 }}>{o.label}</span>
                  <span className="field__hint" style={{ display: 'block' }}>
                    {o.hint}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="settings-grid">
          <div className="settings-grid__label">
            Parallel downloads
            <p>How many tracks download at once inside a job.</p>
          </div>
          <div className="settings-grid__control">
            <div className="settings-grid__row">
              <input type="range" min={1} max={8} value={settings.threads} onChange={(e) => save({ threads: Number(e.target.value) }, `${e.target.value} at a time`)} style={{ accentColor: 'var(--stamp)', width: 200 }} aria-label="Parallel downloads" />
              <span className="mono">{settings.threads} at a time</span>
            </div>
            <div className="field__hint">More isn’t always faster — YouTube throttles bursts. 4 is a good balance.</div>
          </div>
        </div>

        <div className="settings-grid">
          <div className="settings-grid__label">
            Extras
          </div>
          <div className="settings-grid__control">
            <Toggle label="Embed lyrics" hint="Looks lyrics up on Genius / Musixmatch and writes them into the file. Adds a little time per track." checked={settings.lyrics} onChange={(v) => save({ lyrics: v })} />
            <Toggle label="Number playlist tracks" hint="Prefix filenames with the playlist position, so the folder sorts in set order." checked={settings.playlistNumbering} onChange={(v) => save({ playlistNumbering: v })} />
            <Toggle label="Skip sponsor segments" hint="Cuts SponsorBlock-flagged intros and outros from the source." checked={settings.sponsorBlock} onChange={(v) => save({ sponsorBlock: v })} />
          </div>
        </div>
      </section>

      <div className="section-label">
        <h2 className="display">Engine</h2>
        <button className="btn btn--ghost btn--sm" onClick={() => refreshStatus(true).then(() => toast('Engine re-checked'))}>
          Re-check
        </button>
      </div>
      <section className="panel">
        {engine?.ok ? (
          <>
            <EngineRow name="spotdl" ok value={`${engine.spotdl} · ${engine.python}`} />
            <EngineRow name="ffmpeg" ok={Boolean(engine.ffmpeg)} value={engine.ffmpeg || 'Not found — install with: brew install ffmpeg'} />
            <EngineRow name="Deno" ok={Boolean(engine.deno)} warn={!engine.deno} value={engine.deno || 'Not installed — some YouTube downloads will fail without it'}>
              {!engine.deno && (
                <button className="btn btn--secondary btn--sm" onClick={installDeno} disabled={installing}>
                  {installing ? <span className="spinner" /> : null}
                  {installing ? 'Installing…' : 'Install Deno'}
                </button>
              )}
            </EngineRow>
            <EngineRow name="Spotify API" ok value={engine.ownSpotifyCredentials ? 'Your credentials from ~/.spotdl/config.json (official API)' : 'Built-in credentials — album/playlist search unavailable'} />
          </>
        ) : engine ? (
          <div style={{ padding: 20 }}>
            <div className="notice notice--err" style={{ marginBottom: 12 }}>
              <span>
                <strong>No Python with spotdl found.</strong> Set <code className="mono">SPOTDL_PYTHON</code> to the interpreter inside your spotdl venv and restart the server.
              </span>
            </div>
            <div className="mono muted" style={{ fontSize: 'var(--text-xs)' }}>
              Tried:
              {engine.tried?.map((t) => (
                <div key={t.python}>
                  {t.python} — {t.error}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="skeleton-row">
            <span className="skeleton skeleton--line" />
          </div>
        )}
      </section>
      <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 12 }}>
        Anything not listed here (audio providers, cookies, proxies) is read from <code className="mono">~/.spotdl/config.json</code>.
      </p>
    </main>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="switch" style={{ alignItems: 'flex-start' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch__track" style={{ marginTop: 1 }} />
      <span>
        <span style={{ fontWeight: 500 }}>{label}</span>
        <span className="field__hint" style={{ display: 'block' }}>
          {hint}
        </span>
      </span>
    </label>
  );
}

function EngineRow({ name, ok, warn, value, children }) {
  return (
    <div className="engine-row">
      <div className="engine-row__name">
        <span className={`dot ${ok ? 'dot--ok' : warn ? 'dot--warn' : 'dot--err'}`} />
        {name}
      </div>
      <div className="engine-row__value" title={value}>
        {value}
      </div>
      <div>{children}</div>
    </div>
  );
}
