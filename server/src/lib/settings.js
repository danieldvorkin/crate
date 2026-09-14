import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fsExists from 'node:fs';
import { BITRATES, COOKIES_FILE, FORMATS, HOSTED } from '../config.js';
import { JsonStore } from './store.js';

const store = new JsonStore('settings.json');

function defaultLibraryDir() {
  if (process.env.CRATE_LIBRARY_DIR) return expandHome(process.env.CRATE_LIBRARY_DIR);
  const home = os.homedir();
  const setTracks = path.join(home, 'SetTracks');
  if (fs.existsSync(setTracks)) return setTracks;
  return path.join(home, 'Music', 'Crate');
}

/** Hosted deployments can move the library around, but never outside this. */
export const LIBRARY_CEILING = process.env.CRATE_LIBRARY_DIR ? path.resolve(expandHome(process.env.CRATE_LIBRARY_DIR)) : null;

function insideCeiling(dir) {
  if (!LIBRARY_CEILING) return true;
  const abs = path.resolve(dir);
  return abs === LIBRARY_CEILING || abs.startsWith(LIBRARY_CEILING + path.sep);
}

export const DEFAULTS = Object.freeze({
  libraryDir: defaultLibraryDir(),
  format: 'mp3',
  bitrate: '320k',
  threads: 4,
  overwrite: 'skip', // skip | force | metadata
  lyrics: true,
  playlistNumbering: false,
  sponsorBlock: false,
  officialApi: null, // null = auto (official when config has its own credentials)
  cookieFile: '', // Netscape cookies.txt from a YouTube Music Premium session → 256k sources
  proxy: process.env.CRATE_PROXY || '', // routes yt-dlp (YouTube) traffic; residential IPs pass the bot check
  lastFolder: '',
});

let current = { ...DEFAULTS, ...store.read({}) };

// A cookies.txt dropped on the data volume (uploaded, or placed by an
// operator) is picked up automatically so it survives restarts.
if (!current.cookieFile && fsExists.existsSync(COOKIES_FILE)) current.cookieFile = COOKIES_FILE;

export function getSettings() {
  return { ...current };
}

/** Validate + merge a partial update. Throws on bad values. */
export function updateSettings(patch) {
  const next = { ...current };
  const errors = {};

  if (patch.libraryDir !== undefined) {
    const dir = expandHome(String(patch.libraryDir).trim());
    if (!dir) errors.libraryDir = 'Choose a folder.';
    else if (HOSTED && !insideCeiling(dir)) {
      // On a shared server the password holder must stay inside the mounted
      // library; anything else would expose the rest of the container.
      errors.libraryDir = `On a hosted crate the library has to stay inside ${LIBRARY_CEILING}.`;
    } else {
      try {
        fs.mkdirSync(dir, { recursive: true });
        next.libraryDir = fs.realpathSync(dir);
      } catch (err) {
        errors.libraryDir = `Can't create that folder: ${err.message}`;
      }
    }
  }
  if (patch.format !== undefined) {
    if (!FORMATS.includes(patch.format)) errors.format = 'Unknown format.';
    else next.format = patch.format;
  }
  if (patch.bitrate !== undefined) {
    if (!BITRATES.includes(patch.bitrate)) errors.bitrate = 'Unknown bitrate.';
    else next.bitrate = patch.bitrate;
  }
  if (patch.threads !== undefined) {
    const n = Number(patch.threads);
    if (!Number.isInteger(n) || n < 1 || n > 16) errors.threads = 'Between 1 and 16.';
    else next.threads = n;
  }
  if (patch.overwrite !== undefined) {
    if (!['skip', 'force', 'metadata'].includes(patch.overwrite)) errors.overwrite = 'Unknown policy.';
    else next.overwrite = patch.overwrite;
  }
  for (const key of ['lyrics', 'playlistNumbering', 'sponsorBlock']) {
    if (patch[key] !== undefined) next[key] = Boolean(patch[key]);
  }
  if (patch.officialApi !== undefined) {
    next.officialApi = patch.officialApi === null ? null : Boolean(patch.officialApi);
  }
  if (patch.cookieFile !== undefined) {
    const file = expandHome(String(patch.cookieFile).trim());
    if (!file) next.cookieFile = '';
    else if (!fs.existsSync(file) || !fs.statSync(file).isFile()) errors.cookieFile = 'No file at that path.';
    else next.cookieFile = path.resolve(file);
  }
  if (patch.proxy !== undefined) {
    const value = String(patch.proxy).trim();
    if (!value) next.proxy = '';
    else if (!/^(https?|socks4a?|socks5h?):\/\/\S+$/i.test(value)) errors.proxy = 'Use a full URL like http://user:pass@host:port or socks5://host:port.';
    else next.proxy = value;
  }
  if (patch.lastFolder !== undefined) next.lastFolder = String(patch.lastFolder);

  if (Object.keys(errors).length) {
    const err = new Error('Some settings are invalid.');
    err.status = 400;
    err.fields = errors;
    throw err;
  }

  current = next;
  store.write(current, { immediate: true });
  return getSettings();
}

export function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Translate app settings into spotdl DownloaderOptions overrides. */
export function toDownloaderSettings(settings, destinationDir) {
  const template = settings.playlistNumbering
    ? '{list-position} - {artists} - {title}.{output-ext}'
    : '{artists} - {title}.{output-ext}';
  const s = {
    output: path.join(destinationDir, template),
    format: settings.format,
    bitrate: settings.bitrate === 'auto' ? null : settings.bitrate,
    threads: settings.threads,
    overwrite: settings.overwrite,
    playlist_numbering: settings.playlistNumbering,
    sponsor_block: settings.sponsorBlock,
  };
  if (!settings.lyrics) s.lyrics_providers = [];
  if (settings.cookieFile) s.cookie_file = settings.cookieFile;
  // spotdl's own `proxy` only covers lyrics requests; yt-dlp needs it as an argument.
  if (settings.proxy) s.yt_dlp_args = `--proxy ${JSON.stringify(settings.proxy)}`;
  return s;
}
