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

## Hosting it

Crate runs as one long-lived process with a real disk, so it belongs in a container on a persistent host — not on serverless platforms (Vercel, Netlify, Lambda), which can't run Python/ffmpeg/Deno for minutes at a time or keep files.

Hosted mode switches on when `CRATE_PASSWORD` is set:

- Every request needs a session (signed HttpOnly cookie, 30 days, rate-limited login).
- Finished jobs are handed to the browser automatically — one MP3, or a zip whose top-level folder matches the "Save to" choice, so it unzips straight into your set folders. Manual Download buttons exist on jobs, tracks, and whole folders.
- Spotify credentials come from `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`.

### Fly.io (recommended)

```bash
brew install flyctl && fly auth login
fly launch --copy-config --no-deploy          # pick an app name; keep the generated settings
fly volumes create crate_data --size 10 --region yyz
fly secrets set CRATE_PASSWORD='...' SPOTIFY_CLIENT_ID='...' SPOTIFY_CLIENT_SECRET='...'
fly deploy
fly open
```

`fly.toml` keeps one machine always running (a download in progress must never be scaled to zero) with a 10 GB volume at `/data`. Roughly $5/month.

### Docker anywhere (VPS, home server, Raspberry Pi)

```bash
cp .env.example .env    # set CRATE_PASSWORD and Spotify creds
docker compose up -d --build
```

Put TLS in front (Caddy, nginx, or a Cloudflare Tunnel). The image is built from `Dockerfile`: Node 22, Python 3.11 + spotdl 4.5.2, ffmpeg, Deno.

### YouTube and datacenter IPs

YouTube sometimes challenges cloud IPs ("Sign in to confirm you're not a bot"). If downloads start failing that way on a hosted box, set a **YouTube Music cookies file** in Settings — export `cookies.txt` from a logged-in music.youtube.com session, upload it to the volume (`fly ssh sftp shell`), and point Settings at the path. A box at home on a residential IP doesn't hit this.

## How it's put together

```
server/
  python/worker.py     one-shot bridge over the spotdl API; streams JSON lines
  src/lib/python.js    finds a working interpreter, spawns the worker
  src/lib/jobs.js      the queue: one job at a time, per-track progress, retry/cancel
  src/lib/library.js   scans the library folder, caches tags + cover art
  src/lib/auth.js      the password gate (hosted mode only)
  src/lib/downloads.js hands files/zips to the browser
  src/routes/api.js    REST + an SSE stream at /api/events
Dockerfile · fly.toml · docker-compose.yml · .env.example
client/
  src/routes/        Search, Queue, Library, Settings
  src/components/    Disc (the record), Sleeve (header), TrackRow, Player…
  src/styles/        tokens → base → components
data/                settings.json, jobs.json, library-cache.json (gitignored)
```

The worker never prints anything but JSON to stdout — spotdl's own logging is captured and forwarded as `{"type":"log"}` events, and each track failure is paired with its reason.

## Ports

3333 for the server, 4545 for the dev client. (33⅓ and 45.)
