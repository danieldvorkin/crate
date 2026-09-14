import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../components/Icons.jsx';
import { useApp } from '../store/app.jsx';

const OVERWRITE = [
  { value: 'skip', label: 'Skip it', hint: 'Leave the existing file alone (fastest).' },
  { value: 'metadata', label: 'Refresh tags', hint: 'Keep the audio, rewrite artwork and tags.' },
  { value: 'force', label: 'Download again', hint: 'Replace the file with a fresh download.' },
];

export default function Settings() {
  const { settings, engine, formats, bitrates, updateSettings, refreshStatus, refreshFolders, toast, hosted } = useApp();
  const [libraryDir, setLibraryDir] = useState('');
  const [cookiesBusy, setCookiesBusy] = useState(false);
  const [proxy, setProxy] = useState('');
  const fileRef = useRef(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (settings) {
      setLibraryDir(settings.libraryDir);
      setProxy(settings.proxy || '');
    }
  }, [settings?.libraryDir, settings?.proxy]); // eslint-disable-line react-hooks/exhaustive-deps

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

  async function uploadCookies(file) {
    if (!file) return;
    setCookiesBusy(true);
    try {
      const content = await file.text();
      const { cookies } = await api.uploadCookies(content);
      await updateSettings({}); // pull the fresh settings object into state
      toast(`Cookies set — ${cookies} youtube.com cookies`);
    } catch (err) {
      toast(err.message, { kind: 'err', ttl: 8000 });
    } finally {
      setCookiesBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeCookies() {
    setCookiesBusy(true);
    try {
      await api.removeCookies();
      await updateSettings({});
      toast('Cookies removed');
    } catch (err) {
      toast(err.message, { kind: 'err' });
    } finally {
      setCookiesBusy(false);
    }
  }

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
            <p>
              {hosted
                ? 'Needed when YouTube blocks this server’s IP (“bot check” / 403). A Premium account also unlocks 256 kbps sources.'
                : 'Optional. A Premium session unlocks 256 kbps sources instead of ~128 kbps.'}
            </p>
          </div>
          <div className="settings-grid__control">
            <div className="settings-grid__row">
              <input ref={fileRef} type="file" accept=".txt,text/plain" className="sr-only" id="cookies-file" onChange={(e) => uploadCookies(e.target.files?.[0])} />
              <label htmlFor="cookies-file" className="btn btn--secondary" style={{ cursor: cookiesBusy ? 'wait' : 'pointer' }}>
                {cookiesBusy ? <span className="spinner" /> : <Icon.Download style={{ transform: 'rotate(180deg)' }} />}
                {settings.cookieFile ? 'Replace cookies.txt' : 'Upload cookies.txt'}
              </label>
              {settings.cookieFile && (
                <>
                  <span className="stamp stamp--done stamp--solid">Set</span>
                  <button className="btn btn--ghost btn--sm btn--danger" onClick={removeCookies} disabled={cookiesBusy}>
                    Remove
                  </button>
                </>
              )}
            </div>
            <div className="field__hint">
              Export from a <strong>private window</strong>: open one, sign in to youtube.com, go to music.youtube.com, export with the “Get cookies.txt LOCALLY” extension, then close the window without
              signing out. Cookies taken from a normal tab get rotated by the browser and stop working within hours. It’s your login — the server stores it privately and only yt-dlp reads it.
            </div>
          </div>
        </div>

        <div className="settings-grid">
          <div className="settings-grid__label">
            Proxy for YouTube <span className="muted" style={{ fontWeight: 400 }}>· optional</span>
            <p>Leave this empty. It’s only a fallback if the cookies file ever stops working — a residential proxy URL would route downloads through a home-type IP instead.</p>
          </div>
          <div className="settings-grid__control">
            <form
              className="settings-grid__row"
              onSubmit={(e) => {
                e.preventDefault();
                save({ proxy }, proxy.trim() ? 'Proxy set' : 'Proxy cleared');
              }}
            >
              <input
                className="input input--mono"
                value={proxy}
                onChange={(e) => setProxy(e.target.value)}
                placeholder="http://user:pass@host:port  or  socks5://host:port"
                spellCheck={false}
                autoComplete="off"
                aria-label="Proxy URL"
              />
              <button className="btn btn--secondary" type="submit" disabled={saving || proxy === (settings.proxy || '')}>
                Save
              </button>
            </form>
            {errors.proxy && <div className="field__error">{errors.proxy}</div>}
            <div className="field__hint">Format: <code className="mono">http://user:pass@host:port</code> or <code className="mono">socks5://host:port</code> from a residential-proxy provider. Only the YouTube download uses it.</div>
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
