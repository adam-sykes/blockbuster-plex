"""Fakes for Plex, so no test needs a real server."""

from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import auth
import main

TOKEN = "secret-token-123"
SECRET = "test-session-secret-0123456789abcdef"


def tags(*names):
    return [SimpleNamespace(tag=name) for name in names]


def movie(key, guid=None, **fields):
    defaults = dict(
        ratingKey=key, guid=guid, title=f"Movie {key}", year=1999, duration=5_400_000,
        audienceRating=7.5, rating=6.0, contentRating="PG", summary="A film.",
        thumb=f"/library/metadata/{key}/thumb/1", genres=tags("Drama"), titleSort=None,
        addedAt=datetime(2020, 1, 1), originallyAvailableAt=datetime(1999, 1, 1),
    )
    return SimpleNamespace(**{**defaults, **fields})


class FakePlex:
    machineIdentifier = "machine-1"

    def __init__(self):
        self.libraries = {"Films": [movie(1, "plex://movie/a"), movie(2, "plex://movie/b")]}
        self.connections = []
        self.searches = []
        self.error = None
        self.library = self
        self.full_metadata = {}  # rating_key -> movie returned by fetchItems
        self.fetches = []

    def fetchItems(self, rating_keys):
        self.fetches.append(list(rating_keys))
        return [self.full_metadata[k] for k in rating_keys if k in self.full_metadata]

    def connect(self, url, token, timeout=None):
        self.connections.append((url, token))
        if self.error:
            raise self.error
        return self

    def section(self, name):
        items = self.libraries[name]  # KeyError stands in for plexapi's NotFound

        def search(libtype, maxresults):
            self.searches.append((name, libtype, maxresults))
            return items[:maxresults]

        return SimpleNamespace(search=search)


@pytest.fixture(autouse=True)
def environment(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "ATLAS_DIR", tmp_path / "atlas")
    monkeypatch.setenv("PLEX_URL", "http://plex.test:32400")
    monkeypatch.setenv("PLEX_TOKEN", TOKEN)
    monkeypatch.delenv("PLEX_LIBRARY", raising=False)
    monkeypatch.delenv("MOVIE_LIMIT", raising=False)
    monkeypatch.setattr(main, "_cache", None)
    for name in ("URL", "API_KEY", "TIME_RANGE"):
        monkeypatch.delenv(f"TAUTULLI_{name}", raising=False)
    monkeypatch.delenv("VIP_PARKING_CONFIG", raising=False)
    monkeypatch.setattr(main, "_vip", {"spots": [], "expires": 0.0})
    monkeypatch.delenv("PLEX_AUTH_REQUIRED", raising=False)  # tests run with sign-in on
    monkeypatch.delenv("PLEX_CLIENT_ID", raising=False)
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.setattr(auth, "_machine", {})


@pytest.fixture
def plex(monkeypatch):
    fake = FakePlex()
    monkeypatch.setattr(main, "PlexServer", fake.connect)
    return fake


@pytest.fixture
def anonymous():
    return TestClient(main.app)


@pytest.fixture
def client():
    """A signed-in member."""
    member = TestClient(main.app)
    member.cookies.set(auth.SESSION_COOKIE, auth.sign("session", {"username": "amy"}, 3600))
    return member
