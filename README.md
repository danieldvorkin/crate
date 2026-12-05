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

**It doesn't give up easily.** When YouTube Music has no match or a dead upload, Crate tries the next source. Failures caused by timeouts or throttling go back in the queue on their own. Failures that are blocked on purpose stay failed and say why. [More below](#when-a-download-fails).

**Play what you've got.** The library scans your download folder, reads the embedded artwork and tags, and plays tracks in a docked player. Filter by title or artist; tab through your set folders.

<img src="docs/library.png" width="100%" alt="The library: a list of tracks with cover art, folder tabs, and a docked player at the bottom.">

**Files come out tagged.** 320 kbps MP3 by default (FLAC, M4A, Opus, OGG, WAV available), with cover art, artist, album, year, track number, and lyrics written into the file. Filenames are `Artist - Title.mp3`, or numbered in playlist order if you ask.

<br>

## Run it on your Mac

You need **Node 20+**, **Python 3.9+**, and **ffmpeg** (`brew install ffmpeg`). Then, once, give Crate a Python environment with spotdl in it:

```bash
python3 -m venv ~/spotdl_venv
~/spotdl_venv/bin/pip install spotdl
```

Crate finds that venv automatically. It also checks `~/spotdl_venv_312`, `~/.venv/spotdl`, pipx, then plain `python3`. If spotdl lives somewhere else, set `SPOTDL_PYTHON=/path/to/python`. **Settings → Engine** shows what Crate found and what's missing.

Clone and run:

```bash
git clone https://github.com/danieldvorkin/crate && cd crate
npm install
npm run dev
```

Open <http://localhost:4545>. Downloads land in `~/SetTracks` if it exists, otherwise `~/Music/Crate`. Change it in Settings.

YouTube also needs a JavaScript runtime. **Settings → Engine → Install Deno** sets it up from inside the app.

For a single process serving the built client: `npm run build && npm start` → <http://localhost:3333>.

### Your own Spotify keys (recommended)

Links work without keys. Keys add **albums and playlists to search**; without them, search returns tracks only.

1. Go to <https://developer.spotify.com/dashboard> → **Create app**.
2. Give it any name and description. Under **Redirect URIs**, add `http://127.0.0.1:9900/`. Crate never uses it, but the form requires one, and Spotify rejects `localhost`.
3. Tick **Web API**, accept the terms, and save.
4. From the app's **Settings**, copy the Client ID and Client secret into `~/.spotdl/config.json` as `client_id` and `client_secret`.

Spotify's own playlists (radios, Daily Mixes, "This Is …", editorial lists) return 404 from the Web API to any app registered after November 2024. Crate notices and reads them from Spotify's web player instead, so those links still work.

<br>

## Where the audio comes from

Spotify only provides the track list. The audio comes from public sources, tried in order until one has the track:

| Order | Source | What it serves |
|---|---|---|
| 1 | **YouTube Music** | Official artist and label uploads. Opus ~130–160 kbps (AAC 256 kbps with Premium cookies). |
| 2 | **Piped** | The same YouTube uploads through a different front door. Same audio, and it still answers when YouTube Music's search is throttled. |
| 3 | **SoundCloud** | Mostly label and artist accounts. AAC 160 kbps. The last resort for underground releases. |

Set the order in `~/.spotdl/config.json`:

```json
"audio_providers": ["youtube-music", "piped", "soundcloud"]
```

spotdl also offers `youtube` and `bandcamp`. On spotdl 4.5.2 the first fails to search and the second rarely matches, so they're left out. Matching is spotdl's: it compares title, artists and duration, so a 30-second preview or a different mix doesn't count as a match.

<br>

## When a download fails

Crate separates failures that are random from ones that are blocked on purpose.

**Inside a job**, every track that didn't land gets up to three passes. Each pass starts from the next source, so a dead upload on YouTube Music becomes a Piped or SoundCloud download.

**After a job**, the tracks that failed for a random reason go back in the queue automatically: after 1 minute, then 5, then 15. The queue shows them as *Retrying 4 tracks at 9:41 PM*. Random means timeouts, throttling (403, 429), a download that dropped partway, a conversion error, or a worker crash.

**Blocked on purpose** is not retried, because the answer won't change:

- the upload is unavailable, private, removed, or taken down for copyright
- it's region-locked, age-restricted, or members-only
- YouTube's "confirm you're not a bot" wall. Upload cookies instead, see below.
- no source has the track at all

Those stay failed with the reason on the track. **Retry failed** on the job still re-queues everything by hand.

<br>

## Host it

Crate is one long-lived process with a real disk: a Python worker, ffmpeg, minutes-long jobs, a live event stream. That's a container on a persistent host, not a serverless function.

Set `CRATE_PASSWORD` and it becomes a **hosted crate**:

<table>
  <tr>
    <td width="50%"><img src="docs/login.png" alt="The login screen: a record on a white card with a password field."></td>
    <td width="50%" valign="top">
      <p><b>One password, remembered for 30 days.</b> Signed HttpOnly cookie, rate-limited login. Nothing works without it.</p>
      <p><b>Downloads come to you.</b> The moment a job finishes, your browser saves it. That's a single MP3, or a zip whose top-level folder matches the "Save to" choice so it unzips straight into your set folders. Every job, track and folder also has a download button.</p>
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

`fly.toml` keeps one machine always on, because a download in progress must never be scaled to zero. It has a 10 GB volume at `/data`. About $5 a month.

### Docker, anywhere

```bash
cp .env.example .env       # password + Spotify credentials
docker compose up -d --build
```

A VPS, a home server, a Raspberry Pi. Put TLS in front (Caddy, nginx, Cloudflare Tunnel). The image is Node 22, Python 3.11 with spotdl 4.5.2, ffmpeg, and Deno. It runs as `node`, so the source order above goes in `/home/node/.spotdl/config.json`. Without that file, spotdl uses YouTube Music only.

### When YouTube blocks the server

YouTube challenges datacenter IPs, and a failed track will say so ("bot check", 403). The fix is **Settings → YouTube Music cookies → Upload cookies.txt**: export cookies from a signed-in music.youtube.com tab (the "Get cookies.txt LOCALLY" extension does it) and upload them. yt-dlp then looks like your browser. A box at home on a residential IP doesn't hit this at all.

<br>

## About sound quality

Every source above is lossy, and none is better than about 160 kbps without a Premium account. Crate's 320 kbps MP3 is a faithful transcode of that source. It's the right encode for DJ software and adds no extra loss, but it can't add detail that wasn't there. A YouTube Music Premium cookies file raises the YouTube source to 256 kbps. The library lists each file's real bitrate, so you know what you have.

<br>

## Ask an assistant

Stuck on setup, a failing track, or a deploy? Copy this into Claude, ChatGPT, or any assistant, then fill in the last three lines.

<details>
<summary><b>Copy-paste prompt</b> · Crate setup &amp; troubleshooting</summary>

```text
You are helping me run Crate (github.com/danieldvorkin/crate), a self-hosted web app
that turns Spotify links into tagged audio files using the spotdl engine.

How Crate works:
- Node server (Express, port 3333) + React client (Vite dev server, port 4545).
- server/python/worker.py is a JSON-lines bridge over spotdl 4.5.2; the server spawns it
  for search/resolve (one long-lived process) and once per download job.
- Python: first of $SPOTDL_PYTHON, ~/spotdl_venv, ~/spotdl_venv_312, ~/.venv/spotdl,
  pipx's spotdl venv, python3. Needs ffmpeg; YouTube also needs Deno (Settings → Engine).
- Spotify keys and the audio source order live in ~/.spotdl/config.json
  (client_id, client_secret, audio_providers). Hosted: SPOTIFY_CLIENT_ID /
  SPOTIFY_CLIENT_SECRET env vars, CRATE_PASSWORD turns on the password gate.
- Spotify-made playlists 404 on the Web API; Crate falls back to the web player.
- Sources, in order: youtube-music → piped → soundcloud. Each in-job retry starts from the
  next source. Random failures re-queue automatically after 1, 5, 15 minutes; failures
  blocked by design (unavailable, private, region/age-locked, bot check, no match) don't.
- YouTube 403 / "not a bot" on a server → upload a cookies.txt in Settings.
- Settings, job history and logs: data/ (CRATE_DATA_DIR when hosted).

Rules: ask for the exact error text before guessing. Prefer Crate's Settings page over
editing files. Never ask me to paste my Spotify client secret or my CRATE_PASSWORD.

My setup (Mac / Linux / Docker / Fly.io):
What I'm trying to do:
What happens instead (paste the error or the failed track's reason):
```

</details>

<br>

## How it's put together

```
server/
  python/worker.py       bridge over the spotdl API; streams JSON lines
  python/test_worker.py  resolve fallback + per-pass source rotation
  src/lib/python.js      finds a working interpreter, spawns the worker
  src/lib/jobs.js        the queue: one job at a time, per-track progress, retry/cancel
  src/lib/retry-policy.js  random vs blocked-by-design failures, automatic retry rounds
  src/lib/library.js     scans the library folder, caches tags + cover art
  src/lib/auth.js        the password gate (hosted mode only)
  src/lib/downloads.js   hands files and zips to the browser
  src/routes/api.js      REST + a server-sent event stream at /api/events
  test/                  node:test suites; a fake worker stands in for Python
client/
  src/routes/            Search, Queue, Library, Settings
  src/components/        Disc (the record), Sleeve (the header), TrackRow, Player…
  src/styles/            tokens → base → components
Dockerfile · fly.toml · docker-compose.yml · .env.example
data/                    settings, job history, library cache (gitignored)
```

The worker prints nothing but JSON. spotdl's own logging is captured and forwarded as events, and each failure carries its full cause chain so the UI can say *why*.

### Tests

```bash
npm test -w server                                        # queue + retry policy
~/spotdl_venv/bin/python -m unittest discover -s server/python   # worker
```

<br>

<p align="center"><sub>Server on 3333, dev client on 4545. 33⅓ and 45.</sub></p>
