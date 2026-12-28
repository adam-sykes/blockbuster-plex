"""Fakes for Plex, so no test needs a real server."""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main

TOKEN = "secret-token-123"


def movie(key, guid=None, **fields):
    defaults = dict(
        ratingKey=key, guid=guid, title=f"Movie {key}", year=1999, duration=5_400_000,
        audienceRating=7.5, rating=6.0, contentRating="PG", summary="A film.",
        thumb=f"/library/metadata/{key}/thumb/1",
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
def environment(monkeypatch):
    monkeypatch.setenv("PLEX_URL", "http://plex.test:32400")
    monkeypatch.setenv("PLEX_TOKEN", TOKEN)
    monkeypatch.delenv("PLEX_LIBRARY", raising=False)
    monkeypatch.delenv("MOVIE_LIMIT", raising=False)
    monkeypatch.setattr(main, "_cache", None)


@pytest.fixture
def plex(monkeypatch):
    fake = FakePlex()
    monkeypatch.setattr(main, "PlexServer", fake.connect)
    return fake


@pytest.fixture
def client():
    return TestClient(main.app)
