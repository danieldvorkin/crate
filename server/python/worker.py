"""
Crate worker — a thin JSON-lines bridge over the spotdl engine.

Each invocation does one thing and streams newline-delimited JSON to stdout:

  worker.py status
  worker.py search   --query "text" [--limit 8]
  worker.py resolve  --url "https://open.spotify.com/..."
  worker.py download            (reads {"songs": [...], "settings": {...}} from stdin)
  worker.py install-deno

Every line on stdout is a JSON object with a "type" field. Human-readable
logging from spotdl is captured and re-emitted as {"type": "log"} lines so
nothing else ever touches stdout.
"""

import argparse
import json
import logging
import os
import re
import sys
import threading
import time
import traceback as tb

_lock = threading.Lock()

# spotdl's default is YouTube Music alone. Crate falls back to the same uploads through
# Piped, then SoundCloud, unless the user's spotdl config picks its own order.
DEFAULT_SOURCES = ["youtube-music", "piped", "soundcloud"]


def emit(obj):
    with _lock:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        sys.stdout.flush()


class JsonLogHandler(logging.Handler):
    def emit(self, record):
        try:
            emit(
                {
                    "type": "log",
                    "level": record.levelname,
                    "logger": record.name,
                    "message": self.format(record),
                }
            )
        except Exception:  # never let logging break the stream
            pass


def setup_logging(level="INFO"):
    root = logging.getLogger()
    root.handlers = []
    handler = JsonLogHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    root.addHandler(handler)
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    # yt-dlp and spotipy are chatty at DEBUG; keep them at WARNING
    for noisy in ("spotipy", "urllib3", "asyncio", "httpx"):
        logging.getLogger(noisy).setLevel(logging.WARNING)


def load_spotdl_config():
    """Merge spotdl's defaults with the user's ~/.spotdl/config.json if present."""
    from spotdl.utils.config import DEFAULT_CONFIG, ConfigError, get_config

    config = dict(DEFAULT_CONFIG)
    try:
        config.update(get_config())
    except ConfigError:
        pass
    except Exception as exc:  # corrupt config shouldn't kill us
        emit({"type": "log", "level": "WARNING", "message": f"Could not read spotdl config: {exc}"})

    if config.get("audio_providers") in (None, ["youtube-music"]):
        config["audio_providers"] = list(DEFAULT_SOURCES)

    # Hosted deployments pass credentials as environment variables instead.
    if os.environ.get("SPOTIFY_CLIENT_ID") and os.environ.get("SPOTIFY_CLIENT_SECRET"):
        config["client_id"] = os.environ["SPOTIFY_CLIENT_ID"]
        config["client_secret"] = os.environ["SPOTIFY_CLIENT_SECRET"]
    return config


def init_spotify(config, prefer_official=None):
    from spotdl.utils.config import SPOTIFY_OPTIONS
    from spotdl.utils.spotify import SpotifyClient

    has_own_creds = (
        config.get("client_id") != SPOTIFY_OPTIONS["client_id"]
        or config.get("client_secret") != SPOTIFY_OPTIONS["client_secret"]
    )
    use_official = has_own_creds if prefer_official is None else prefer_official

    SpotifyClient.init(
        client_id=config["client_id"],
        client_secret=config["client_secret"],
        user_auth=False,
        cache_path=config.get("cache_path"),
        no_cache=bool(config.get("no_cache", False)),
        headless=True,
        max_retries=int(config.get("max_retries", 3)),
        use_cache_file=bool(config.get("use_cache_file", False)),
        use_official_api=use_official,
    )
    return use_official


# ---------------------------------------------------------------- status


def build_status():
    import shutil

    import spotdl
    from spotdl.utils.deno import get_deno_path, is_deno_installed
    from spotdl.utils.ffmpeg import get_ffmpeg_path

    ffmpeg = shutil.which("ffmpeg") or (str(get_ffmpeg_path()) if get_ffmpeg_path() else None)
    config = load_spotdl_config()
    from spotdl.utils.config import SPOTIFY_OPTIONS

    return {
        "type": "status",
        "python": sys.version.split()[0],
        "spotdl": spotdl.__version__,
        "ffmpeg": ffmpeg,
        "deno": str(get_deno_path()) if is_deno_installed() else None,
        "ownSpotifyCredentials": config.get("client_id") != SPOTIFY_OPTIONS["client_id"],
    }


def cmd_status(_args):
    emit(build_status())


# ---------------------------------------------------------------- search


def _image(images):
    if not images:
        return None
    # Spotify returns largest first; a 300px image is plenty for a disc
    for img in images:
        if img.get("width") and img["width"] <= 320:
            return img.get("url")
    return images[-1].get("url")


def _track_summary(t):
    album = t.get("album") or {}
    return {
        "kind": "track",
        "id": t.get("id"),
        "url": (t.get("external_urls") or {}).get("spotify") or f"https://open.spotify.com/track/{t.get('id')}",
        "name": t.get("name"),
        "artists": [a.get("name") for a in (t.get("artists") or [])],
        "album": album.get("name"),
        "cover": _image(album.get("images")),
        "duration": int((t.get("duration_ms") or 0) / 1000),
        "explicit": bool(t.get("explicit")),
        "year": (album.get("release_date") or "")[:4] or None,
    }


def do_search(query, limit, official):
    from spotdl.utils.spotify import SpotifyClient

    client = SpotifyClient()
    limit = max(1, min(int(limit), 20))
    tracks, albums, playlists = [], [], []

    if official:
        res = client.search(query, type="track,album,playlist", limit=limit)
        for t in (res.get("tracks") or {}).get("items") or []:
            if t:
                tracks.append(_track_summary(t))
        for a in (res.get("albums") or {}).get("items") or []:
            if not a:
                continue
            albums.append(
                {
                    "kind": "album",
                    "id": a.get("id"),
                    "url": (a.get("external_urls") or {}).get("spotify"),
                    "name": a.get("name"),
                    "artists": [x.get("name") for x in (a.get("artists") or [])],
                    "cover": _image(a.get("images")),
                    "count": a.get("total_tracks"),
                    "year": (a.get("release_date") or "")[:4] or None,
                    "albumType": a.get("album_type"),
                }
            )
        for p in (res.get("playlists") or {}).get("items") or []:
            if not p:
                continue
            playlists.append(
                {
                    "kind": "playlist",
                    "id": p.get("id"),
                    "url": (p.get("external_urls") or {}).get("spotify"),
                    "name": p.get("name"),
                    "owner": (p.get("owner") or {}).get("display_name"),
                    "cover": _image(p.get("images")),
                    "count": (p.get("tracks") or {}).get("total"),
                }
            )
    else:
        # The free client only knows how to search tracks.
        res = client.search(query, type="track")
        for t in ((res.get("tracks") or {}).get("items") or [])[:limit]:
            if t:
                tracks.append(_track_summary(t))

    return {
        "type": "results",
        "query": query,
        "official": official,
        "tracks": tracks,
        "albums": albums,
        "playlists": playlists,
    }


def cmd_search(args):
    config = load_spotdl_config()
    official = init_spotify(config, args.official)
    emit(do_search(args.query, args.limit, official))


# ---------------------------------------------------------------- resolve

SPOTIFY_KIND = re.compile(r"open\.spotify\.com/(?:intl-\w+/)?(track|album|playlist|artist)/([A-Za-z0-9]+)")


def _simple_song(song):
    d = song.json
    return {
        "id": d.get("song_id"),
        "url": d.get("url"),
        "name": d.get("name"),
        "artists": d.get("artists") or [],
        "album": d.get("album_name"),
        "cover": d.get("cover_url"),
        "duration": d.get("duration"),
        "explicit": d.get("explicit"),
        "year": d.get("year"),
        "listPosition": d.get("list_position"),
        "raw": d,  # full spotdl Song payload, handed back verbatim on download
    }


def do_resolve(config, raw_url):
    from spotdl.utils.spotify import SpotifyClient
    from spotipy.exceptions import SpotifyException

    url = re.sub(r"/intl-\w+/", "/", raw_url.strip())
    match = SPOTIFY_KIND.search(url)
    if not match:
        return {"type": "error", "message": "That isn't a Spotify track, album, playlist, or artist link."}
    kind = match.group(1)
    clean_url = f"https://open.spotify.com/{kind}/{match.group(2)}"

    try:
        return _lookup(config, kind, clean_url)
    except SpotifyException as exc:
        if not SpotifyClient.is_using_official_api():
            raise
        # The Web API 404s Spotify-made playlists (radios, mixes, editorial) for apps registered
        # after Nov 2024; spotdl's free client reads them from the web player instead.
        emit({"type": "log", "level": "WARNING", "message": f"Official API refused {kind}, retrying without it: {exc}"})
        from SpotipyFree import Spotify as FreeSpotify

        official = SpotifyClient._instance
        SpotifyClient._instance = FreeSpotify()  # safe: the worker serves one request at a time
        try:
            return _lookup(config, kind, clean_url)
        finally:
            SpotifyClient._instance = official


def _lookup(config, kind, clean_url):
    from spotdl.types.album import Album
    from spotdl.types.artist import Artist
    from spotdl.types.playlist import Playlist
    from spotdl.types.song import Song
    from spotdl.utils.search import get_simple_songs

    source = {"kind": kind, "url": clean_url}
    if kind == "track":
        song = Song.from_url(clean_url)
        songs = [song]
        source.update({"name": song.name, "cover": song.cover_url, "artists": song.artists})
    else:
        songs = get_simple_songs(
            [clean_url],
            use_ytm_data=bool(config.get("ytm_data")),
            playlist_numbering=bool(config.get("playlist_numbering")),
            album_type=config.get("album_type"),
            playlist_retain_track_cover=bool(config.get("playlist_retain_track_cover")),
        )
        try:
            if kind == "playlist":
                meta, _ = Playlist.get_metadata(clean_url)
                source.update(
                    {
                        "name": meta.get("name"),
                        "cover": meta.get("cover_url"),
                        "owner": meta.get("author_name"),
                        "description": meta.get("description"),
                    }
                )
            elif kind == "album":
                meta, _ = Album.get_metadata(clean_url)
                source.update(
                    {
                        "name": meta.get("name"),
                        "artists": [meta.get("artist", {}).get("name")],
                        "cover": songs[0].cover_url if songs else None,
                    }
                )
            elif kind == "artist":
                meta, _ = Artist.get_metadata(clean_url)
                source.update({"name": meta.get("name"), "cover": songs[0].cover_url if songs else None})
        except Exception as exc:  # metadata is a nicety; the songs are what matter
            emit({"type": "log", "level": "WARNING", "message": f"List metadata unavailable: {exc}"})
            source.setdefault("name", songs[0].list_name if songs else kind.title())

    return {
        "type": "resolved",
        "source": {**source, "count": len(songs), "duration": sum((s.duration or 0) for s in songs)},
        "songs": [_simple_song(s) for s in songs],
    }


def cmd_resolve(args):
    config = load_spotdl_config()
    init_spotify(config, args.official)
    emit(do_resolve(config, args.url))


def cmd_serve(args):
    """
    Long-lived query worker: import spotdl and init the Spotify client once,
    then answer newline-delimited JSON commands from stdin. This is what keeps
    search/resolve/status snappy — the ~2s import cost is paid once, not per call.

    Each request: {"id": <n>, "cmd": "search|resolve|status|ping", ...}
    Each reply is tagged with the same "id".
    """
    config = load_spotdl_config()
    official = init_spotify(config, args.official)
    emit({"type": "ready", "official": official})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        rid = req.get("id")
        cmd = req.get("cmd")
        try:
            if cmd == "search":
                result = do_search(req.get("query", ""), req.get("limit", 8), official)
            elif cmd == "resolve":
                result = do_resolve(config, req.get("url", ""))
            elif cmd == "status":
                result = build_status()
            elif cmd == "ping":
                result = {"type": "pong"}
            else:
                result = {"type": "error", "message": f"Unknown command: {cmd}"}
        except Exception as exc:  # one bad request must not kill the worker
            result = {"type": "error", "message": str(exc) or exc.__class__.__name__, "trace": tb.format_exc()}
        emit({**result, "id": rid})


# ---------------------------------------------------------------- download


def cmd_download(args):
    payload = json.load(sys.stdin)
    songs_in = payload.get("songs") or []
    overrides = payload.get("settings") or {}

    config = load_spotdl_config()
    init_spotify(config, args.official)

    from spotdl.download.downloader import Downloader
    from spotdl.download.progress_handler import ProgressHandler, SongTracker
    from spotdl.types.song import Song
    from spotdl.utils.config import DOWNLOADER_OPTIONS

    settings = {k: config.get(k, v) for k, v in DOWNLOADER_OPTIONS.items()}
    settings.update(overrides)
    settings["simple_tui"] = True
    settings["print_errors"] = False

    downloader = Downloader(settings=settings)

    def on_update(tracker, message):
        emit(
            {
                "type": "progress",
                "url": tracker.song.url,
                "progress": int(tracker.progress),
                "message": message,
                "path": tracker.path,
            }
        )

    downloader.progress_handler = ProgressHandler(simple_tui=True, update_callback=on_update, web_ui=True)

    # Pair each failure with its reason: spotdl only logs it, so intercept notify_error.
    original_notify_error = SongTracker.notify_error

    def notify_error(self, message, error, finish=False):
        # spotdl wraps the real failure ("HTTP Error 403", "Sign in to confirm
        # you're not a bot"…) in an AudioProviderError; walk the cause chain
        # so the UI can show the reason that actually matters.
        chain = []
        seen = set()
        current = error
        while current is not None and id(current) not in seen:
            seen.add(id(current))
            chain.append(f"{current.__class__.__name__}: {str(current).strip().splitlines()[-1] if str(current).strip() else ''}")
            current = current.__cause__ or current.__context__
        emit(
            {
                "type": "song_error",
                "url": self.song.url,
                "message": message,
                "error": chain[0] if chain else str(error),
                "root": chain[-1] if chain else str(error),
                "chain": chain,
            }
        )
        original_notify_error(self, message, error, finish)

    SongTracker.notify_error = notify_error

    # spotdl sets the final path right after "Done"; forward it so the UI can
    # link the file before the whole job finishes.
    original_set_path = SongTracker.set_path

    def set_path(self, path):
        original_set_path(self, path)
        emit({"type": "song_path", "url": self.song.url, "path": path})

    SongTracker.set_path = set_path

    songs = []
    for s in songs_in:
        raw = s.get("raw") if isinstance(s, dict) else None
        if raw:
            songs.append(Song.from_dict(raw))
        elif s.get("url"):
            songs.append(Song.from_url(s["url"]))

    emit({"type": "count", "total": len(songs)})

    results = _download_with_retries(downloader, songs)
    emit(
        {
            "type": "done",
            "results": [{"url": song.url, "path": str(path) if path else None} for song, path in results],
            "errors": [f"{song.url} - failed after {MAX_ATTEMPTS} attempts" for song, path in results if path is None],
        }
    )


MAX_ATTEMPTS = 3


def _download_with_retries(downloader, songs, sleep=time.sleep):
    """
    YouTube Music's search API occasionally hands a datacenter IP an empty
    body (JSONDecodeError / StopIteration) or throttles a download, and a
    source can pick an upload that's gone ("This video is not available").
    So retry the tracks that produced no file, each pass starting from the
    next audio source; already-downloaded ones are skipped.
    """
    results_by_url = {}
    pending = songs
    for attempt in range(1, MAX_ATTEMPTS + 1):
        downloader.errors.clear()
        for song, path in downloader.download_multiple_songs(pending):
            results_by_url[song.url] = (song, path)
        pending = [song for song, path in results_by_url.values() if path is None]
        if not pending or attempt == MAX_ATTEMPTS:
            break
        emit(
            {
                "type": "log",
                "level": "INFO",
                "message": f"Retrying {len(pending)} track(s) that didn't land (attempt {attempt + 1}/{MAX_ATTEMPTS})",
            }
        )
        downloader.audio_providers.append(downloader.audio_providers.pop(0))
        sleep(2 * attempt)
    return list(results_by_url.values())


# ---------------------------------------------------------------- deno


def cmd_install_deno(_args):
    from spotdl.utils.deno import download_deno

    path = download_deno()
    emit({"type": "deno", "path": str(path)})


# ---------------------------------------------------------------- main


def main():
    parser = argparse.ArgumentParser(prog="crate-worker")
    parser.add_argument("--log-level", default="INFO")
    parser.add_argument(
        "--official",
        default=None,
        type=lambda v: v.lower() in ("1", "true", "yes"),
        help="Use the official Spotify Web API (default: only if config has its own credentials)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("status")
    p = sub.add_parser("search")
    p.add_argument("--query", required=True)
    p.add_argument("--limit", default=8)
    p = sub.add_parser("resolve")
    p.add_argument("--url", required=True)
    sub.add_parser("download")
    sub.add_parser("install-deno")
    sub.add_parser("serve")

    args = parser.parse_args()
    setup_logging(args.log_level)

    try:
        {
            "serve": cmd_serve,
            "status": cmd_status,
            "search": cmd_search,
            "resolve": cmd_resolve,
            "download": cmd_download,
            "install-deno": cmd_install_deno,
        }[args.command](args)
    except Exception as exc:  # surface everything as a structured error
        emit({"type": "error", "message": str(exc) or exc.__class__.__name__, "trace": tb.format_exc()})
        sys.exit(1)


if __name__ == "__main__":
    main()
