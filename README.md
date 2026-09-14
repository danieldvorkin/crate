<p align="center">
  <img src="docs/hero.svg" width="100%" alt="Crate — Spotify link in, tagged files out.">
</p>

<p align="center">
  A web interface over the <a href="https://github.com/spotDL/spotify-downloader">spotdl</a> engine, built for pulling tracks into set folders.<br>
  Runs on your Mac. Or on a server, behind a password, with every finished download landing on whatever device you're using.
</p>

<br>

<img src="docs/queue.png" width="100%" alt="The queue mid-download: four records spinning with progress rings, four waiting.">

<p align="center"><sub>Every track is a record. It spins while it downloads and the ring fills with progress. The die-cut hole in the sleeve shows whatever's on the platter, from any page.</sub></p>

<br>

## What it does

**Paste a link, trim the list, download.** A track, album, playlist, or artist link expands into its track list. Untick what you don't want, pick the set folder it goes to, and press Download. Plain text searches Spotify for tracks, albums, and playlists.

<table>
  <tr>
    <td width="50%"><img src="docs/search.png" alt="Search results for 'mau p': tracks on the left, albums and playlists on the right."></td>
    <td width="50%"><img src="docs/resolved.png" alt="An album expanded into a track list with a Download 15 tracks button."></td>
  </tr>
</table>

**Watch it press.** The queue shows each track's stage — finding audio, downloading, converting, tagging — and pairs every failure with the actual reason. Cancel a job, retry only what failed, clear the history.

**Play what you've got.** The library scans your download folder, reads the embedded artwork and tags, and plays tracks in a docked player. Filter by title or artist; tab through your set folders.

<img src="docs/library.png" width="100%" alt="The library: a list of tracks with cover art, folder tabs, and a docked player at the bottom.">

**Files come out tagged.** 320 kbps MP3 by default (FLAC, M4A, Opus, OGG, WAV available), with cover art, artist, album, year, track number, and lyrics written into the file. Filenames are `Artist - Title.mp3`, or numbered in playlist order if you ask.

<br>

## Run it on your Mac

You need **Node 20+**, **Python 3.9+**, and **ffmpeg** (`brew install ffmpeg`) on the machine. Then, one time, give Crate a Python environment with spotdl in it:

```bash
python3 -m venv ~/spotdl_venv
~/spotdl_venv/bin/pip install spotdl
```

Crate finds that venv automatically (it also checks `~/spotdl_venv_312`, `~/.venv/spotdl`, pipx, then plain `python3`) — point it elsewhere with `SPOTDL_PYTHON=/path/to/python` if you keep spotdl somewhere else. Settings → Engine shows exactly what Crate found and what's missing, so you always know what to fix.

Now clone and run:

```bash
git clone https://github.com/danieldvorkin/crate && cd crate
npm install
npm run dev
```

Open <http://localhost:4545>. Downloads land in `~/SetTracks` if it exists, otherwise `~/Music/Crate` — change it in Settings.

YouTube also needs a JS runtime — no terminal required, just **Settings → Engine → Install Deno** from inside the app.

Spotify credentials and anything else spotdl supports are read from `~/.spotdl/config.json`. With your own client ID and secret in there, search returns albums and playlists; with spotdl's built-in credentials, tracks only. Links always work.

For a single process serving the built client: `npm run build && npm start` → <http://localhost:3333>.

<br>

## Host it

Crate is one long-lived process with a real disk — a Python worker, ffmpeg, minutes-long jobs, a live event stream. That's a container on a persistent host, not a serverless function.

Set `CRATE_PASSWORD` and it becomes a **hosted crate**:

<table>
  <tr>
    <td width="50%"><img src="docs/login.png" alt="The login screen: a record on a white card with a password field."></td>
    <td width="50%" valign="top">
      <p><b>One password, remembered for 30 days.</b> Signed HttpOnly cookie, rate-limited login. Nothing works without it.</p>
      <p><b>Downloads come to you.</b> The moment a job finishes, your browser saves it — a single MP3, or a zip whose top-level folder matches the "Save to" choice so it unzips straight into your set folders. Download buttons on every job, track, and folder as a fallback.</p>
      <p><b>Configured by environment.</b> <code>SPOTIFY_CLIENT_ID</code>, <code>SPOTIFY_CLIENT_SECRET</code>, paths. No config file on the server.</p>
    </td>
  </tr>
</table>

### Fly.io

```bash
brew install flyctl && fly auth login
fly launch --copy-config --no-deploy
fly volumes create crate_data --size 10 --region yyz
fly secrets set CRATE_PASSWORD='…' SPOTIFY_CLIENT_ID='…' SPOTIFY_CLIENT_SECRET='…'
fly deploy && fly open
```

`fly.toml` keeps one machine always on — a download in progress must never be scaled to zero — with a 10 GB volume at `/data`. About $5 a month.

### Docker, anywhere

```bash
cp .env.example .env       # password + Spotify credentials
docker compose up -d --build
```

A VPS, a home server, a Raspberry Pi. Put TLS in front (Caddy, nginx, Cloudflare Tunnel). The image is Node 22, Python 3.11 with spotdl 4.5.2, ffmpeg, and Deno.

### When YouTube blocks the server

YouTube challenges datacenter IPs — a failed track will say so plainly ("bot check", 403). The fix is **Settings → YouTube Music cookies → Upload cookies.txt**: export cookies from a signed-in music.youtube.com tab (the "Get cookies.txt LOCALLY" extension does it) and upload. yt-dlp then looks like your browser. A box at home on a residential IP doesn't hit this at all.

<br>

## About sound quality

Be clear-eyed about the source. Without YouTube Premium, YouTube Music serves **Opus at about 128 kbps**; with Premium, 256 kbps. Crate's 320 kbps MP3 is a faithful transcode of that — the right encode for DJ software, no extra loss, but not more detail than went in. The cookies file above is also how you get the 256k source if the account has Premium. The library lists each file's real bitrate so you know what you have.

<br>

## How it's put together

```
server/
  python/worker.py       one-shot bridge over the spotdl API; streams JSON lines
  src/lib/python.js      finds a working interpreter, spawns the worker
  src/lib/jobs.js        the queue: one job at a time, per-track progress, retry/cancel
  src/lib/library.js     scans the library folder, caches tags + cover art
  src/lib/auth.js        the password gate (hosted mode only)
  src/lib/downloads.js   hands files and zips to the browser
  src/routes/api.js      REST + a server-sent event stream at /api/events
client/
  src/routes/            Search, Queue, Library, Settings
  src/components/        Disc (the record), Sleeve (the header), TrackRow, Player…
  src/styles/            tokens → base → components
Dockerfile · fly.toml · docker-compose.yml · .env.example
data/                    settings, job history, library cache (gitignored)
```

The worker prints nothing but JSON: spotdl's own logging is captured and forwarded as events, and each failure carries its full cause chain so the UI can say *why*.

<br>

<p align="center"><sub>Server on 3333, dev client on 4545. 33⅓ and 45.</sub></p>
