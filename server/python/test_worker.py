"""Run: <spotdl venv>/bin/python -m unittest discover server/python"""

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))

import worker  # noqa: E402
from spotdl.utils.spotify import SpotifyClient  # noqa: E402
from spotipy.exceptions import SpotifyException  # noqa: E402

URL = "https://open.spotify.com/playlist/37i9dQZF1E4zpIuiukHz6y"
OFFICIAL, FREE = object(), object()
SONG = SimpleNamespace(json={"name": "High On Me"}, duration=200, list_name="Rossi. Radio")
META = ({"name": "Rossi. Radio", "author_name": "Spotify"}, [])
# What spotipy raises when the Web API 404s a Spotify-owned playlist (it retries the 404s, then calls it a 429)
REFUSED = SpotifyException(429, -1, "/v1/playlists/37i9dQZF1E4zpIuiukHz6y: Max Retries, reason: too many 404 error responses")


def only_free(result):
    def call(*_a, **_k):
        if SpotifyClient._instance is not FREE:
            raise REFUSED
        return result

    return call


class ResolveFallback(unittest.TestCase):
    def setUp(self):
        self.free = mock.patch("SpotipyFree.Spotify", return_value=FREE).start()
        self.songs = mock.patch("spotdl.utils.search.get_simple_songs", side_effect=only_free([SONG])).start()
        self.meta = mock.patch("spotdl.types.playlist.Playlist.get_metadata", side_effect=only_free(META)).start()
        mock.patch.object(SpotifyClient, "_instance", OFFICIAL).start()
        mock.patch.object(SpotifyClient, "_use_official_api", True).start()
        self.addCleanup(mock.patch.stopall)

    def test_official_api_refusal_falls_back_to_free_client(self):
        res = worker.do_resolve({}, URL)
        self.assertEqual(res["type"], "resolved")
        self.assertEqual(res["source"]["name"], "Rossi. Radio")
        self.assertEqual(res["source"]["count"], 1)
        self.assertIs(SpotifyClient._instance, OFFICIAL)  # official client restored for later searches

    def test_official_client_restored_when_free_client_also_fails(self):
        self.songs.side_effect = REFUSED
        with self.assertRaises(SpotifyException):
            worker.do_resolve({}, URL)
        self.assertIs(SpotifyClient._instance, OFFICIAL)

    def test_official_success_never_touches_free_client(self):
        self.songs.side_effect = None
        self.songs.return_value = [SONG]
        self.meta.side_effect = None
        self.meta.return_value = META
        self.assertEqual(worker.do_resolve({}, URL)["type"], "resolved")
        self.free.assert_not_called()

    def test_free_client_failure_is_not_retried(self):
        SpotifyClient._use_official_api = False
        with self.assertRaises(SpotifyException):
            worker.do_resolve({}, URL)
        self.free.assert_not_called()


if __name__ == "__main__":
    unittest.main()
