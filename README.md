# Crate

Spotify link in, tagged files out. A local web interface over the [spotdl](https://github.com/spotDL/spotify-downloader) engine, built for pulling tracks into set folders.

- **Search** tracks, albums, and playlists — or paste a link and get the full track list to trim before downloading.
- **Queue** shows every track as a record: it spins while it downloads and the ring fills with progress. The die-cut hole in the header shows whatever's on the platter, from any page.
- **Library** scans your download folder, reads the embedded artwork and tags, and plays tracks in a docked player.
- **Settings** for format, bitrate, overwrite policy, parallelism, lyrics — plus an engine check (spotdl, ffmpeg, Deno, Spotify API).

## Run it

```bash
npm install
npm run dev        # server on :3333, client on :4545 (hot reload)
```

Open http://localhost:4545.

For a single-process build:

```bash
npm run build
npm start          # serves the built client from :3333
```

## Requirements

- Node 20+
- A Python environment with `spotdl` installed. Crate looks for one at `~/spotdl_venv`, `~/spotdl_venv_312`, `~/.venv/spotdl`, the pipx venv, then `python3`. Point it somewhere else with `SPOTDL_PYTHON=/path/to/python`.
- `ffmpeg` on your PATH (`brew install ffmpeg`).
- Deno, for reliable YouTube downloads. Settings → Engine → *Install Deno* drops it into `~/.spotdl/` (same as `spotdl --download-deno`).

Spotify credentials, audio providers, cookies, and everything else spotdl supports are read from `~/.spotdl/config.json`. With your own Spotify client ID/secret in there, search returns albums and playlists too; with spotdl's built-in credentials only track search works (links always work).

## How it's put together

```
server/
  python/worker.py   one-shot bridge over the spotdl API; streams JSON lines
  src/lib/python.js  finds a working interpreter, spawns the worker
  src/lib/jobs.js    the queue: one job at a time, per-track progress, retry/cancel
  src/lib/library.js scans the library folder, caches tags + cover art
  src/routes/api.js  REST + an SSE stream at /api/events
client/
  src/routes/        Search, Queue, Library, Settings
  src/components/    Disc (the record), Sleeve (header), TrackRow, Player…
  src/styles/        tokens → base → components
data/                settings.json, jobs.json, library-cache.json (gitignored)
```

The worker never prints anything but JSON to stdout — spotdl's own logging is captured and forwarded as `{"type":"log"}` events, and each track failure is paired with its reason.

## Ports

3333 for the server, 4545 for the dev client. (33⅓ and 45.)
