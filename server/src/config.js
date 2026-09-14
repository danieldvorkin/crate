import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, '..', '..');
export const DATA_DIR = process.env.CRATE_DATA_DIR || path.join(ROOT, 'data');
export const CLIENT_DIST = path.join(ROOT, 'client', 'dist');
export const WORKER = path.join(ROOT, 'server', 'python', 'worker.py');
export const COOKIES_FILE = path.join(DATA_DIR, 'youtube-cookies.txt');
export const PORT = Number(process.env.PORT) || 3333;

// Local by default. Containers and hosted deployments set HOST=0.0.0.0.
export const HOST = process.env.HOST || '127.0.0.1';

// Hosted mode = behind a password. It changes a few UI affordances
// (no "Reveal in Finder", download buttons instead).
export const HOSTED = Boolean(process.env.CRATE_PASSWORD);

// Hosted downloads are ephemeral: they land here (the container's own disk,
// NOT the persistent volume), get handed to the browser, then swept. This is
// what keeps a hosted server from accumulating audio it has to pay to store.
export const JOBS_TMP = process.env.CRATE_TMP_DIR || path.join(os.tmpdir(), 'crate-jobs');
// How long a finished job's files stay on the server before the sweep removes
// them. Long enough to re-grab a download, short enough to stay cheap.
export const JOB_TTL_MS = Number(process.env.CRATE_JOB_TTL_MS) || 60 * 60 * 1000;

fs.mkdirSync(DATA_DIR, { recursive: true });

/**
 * Find a Python that has spotdl importable. Checked in order:
 *   $SPOTDL_PYTHON, ~/spotdl_venv, ~/spotdl_venv_312, ~/.venv/spotdl, python3 on PATH
 */
export function candidatePythons() {
  const home = os.homedir();
  const list = [
    process.env.SPOTDL_PYTHON,
    path.join(home, 'spotdl_venv', 'bin', 'python'),
    path.join(home, 'spotdl_venv_312', 'bin', 'python'),
    path.join(home, '.venv', 'spotdl', 'bin', 'python'),
    path.join(home, '.local', 'pipx', 'venvs', 'spotdl', 'bin', 'python'),
    'python3',
  ];
  return list.filter(Boolean);
}

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.m4a', '.opus', '.ogg', '.wav']);

export const FORMATS = ['mp3', 'flac', 'm4a', 'opus', 'ogg', 'wav'];
export const BITRATES = ['auto', '128k', '192k', '256k', '320k', 'disable'];

/** What this server can do, so the client can adapt its controls. */
export const CAPABILITIES = Object.freeze({
  reveal: process.platform === 'darwin' && !HOSTED, // "Show in Finder"
  hosted: HOSTED,
  library: !HOSTED, // hosted downloads are ephemeral, so there's no library to browse
});
