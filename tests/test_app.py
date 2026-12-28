import pytest
import requests

import main
from conftest import TOKEN, movie


def keys(response):
    return [m["rating_key"] for m in response.json()]


def assert_no_token(response, caplog):
    assert TOKEN not in response.text
    assert TOKEN not in str(response.headers)
    assert TOKEN not in caplog.text


@pytest.fixture
def upstream(monkeypatch):
    """Fake requests.get for the poster transcoder."""

    class Upstream:
        status_code = 200
        headers = {"Content-Type": "image/jpeg"}
        content = b"jpeg-bytes"
        error = None
        calls = []

        def get(self, url, **kwargs):
            self.calls.append((url, kwargs))
            if self.error:
                raise self.error
            return self

    fake = Upstream()
    fake.calls = []
    monkeypatch.setattr(main.requests, "get", fake.get)
    return fake


def test_index(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "/static/js/main.js" in response.text
    assert "/static/css/styles.css" in response.text


@pytest.mark.parametrize("path, content_type", [
    ("/static/js/main.js", "javascript"),
    ("/static/js/scene.js", "javascript"),
    ("/static/js/controls.js", "javascript"),
    ("/static/js/shelf.js", "javascript"),
    ("/static/js/ui.js", "javascript"),
    ("/static/css/styles.css", "text/css"),
])
def test_static_assets(client, path, content_type):
    response = client.get(path)
    assert response.status_code == 200
    assert content_type in response.headers["content-type"]


def test_static_does_not_escape_its_directory(client):
    assert client.get("/static/%2e%2e/main.py").status_code == 404


def test_movies(client, plex, caplog):
    response = client.get("/api/movies")
    assert response.status_code == 200
    assert response.json()[0] == {
        "rating_key": 1, "title": "Movie 1", "year": 1999, "runtime": 90, "rating": 7.5,
        "content_rating": "PG", "summary": "A film.", "poster": "/api/poster/1",
        "plex_url": "https://app.plex.tv/desktop/#!/server/machine-1/details"
                    "?key=%2Flibrary%2Fmetadata%2F1",
    }
    assert plex.searches == [("Films", "movie", 30)]  # default library and limit
    assert_no_token(response, caplog)


@pytest.mark.parametrize("value", ["", " , ,"])
def test_blank_library_falls_back_to_films(client, plex, monkeypatch, value):
    monkeypatch.setenv("PLEX_LIBRARY", value)
    assert client.get("/api/movies").status_code == 200
    assert [s[0] for s in plex.searches] == ["Films"]


def test_libraries_are_trimmed_alternated_and_limited(client, plex, monkeypatch):
    monkeypatch.setenv("PLEX_LIBRARY", " Films , 4k Films ,")
    monkeypatch.setenv("MOVIE_LIMIT", "4")
    plex.libraries = {
        "Films": [movie(k, f"g{k}") for k in (1, 2, 3, 4)],
        "4k Films": [movie(k, f"g{k}") for k in (11, 12, 13, 14)],
    }
    assert keys(client.get("/api/movies")) == [1, 11, 2, 12]
    assert plex.searches == [("Films", "movie", 4), ("4k Films", "movie", 4)]


def test_uneven_libraries(client, plex, monkeypatch):
    monkeypatch.setenv("PLEX_LIBRARY", "Films,4k Films")
    plex.libraries = {"Films": [movie(1)], "4k Films": [movie(11), movie(12), movie(13)]}
    assert keys(client.get("/api/movies")) == [1, 11, 12, 13]


def test_same_guid_keeps_first_listed_library(client, plex, monkeypatch):
    monkeypatch.setenv("PLEX_LIBRARY", "Films,4k Films")
    plex.libraries = {
        "Films": [movie(1, "x"), movie(2, "shared")],
        "4k Films": [movie(12, "shared"), movie(11, "y")],
    }
    # "shared" turns up first via 4k Films (row 1), but the Films copy (2) is kept.
    assert keys(client.get("/api/movies")) == [1, 2, 11]
    assert client.get("/api/poster/12").status_code == 404


def test_missing_guid_falls_back_to_rating_key(client, plex, monkeypatch):
    monkeypatch.setenv("PLEX_LIBRARY", "Films,Films")
    plex.libraries = {"Films": [movie(1), movie(2)]}
    assert keys(client.get("/api/movies")) == [1, 2]


def test_cache_and_refresh(client, plex):
    assert keys(client.get("/api/movies")) == [1, 2]
    plex.libraries["Films"] = [movie(3)]
    assert keys(client.get("/api/movies")) == [1, 2]
    assert len(plex.connections) == 1
    assert keys(client.get("/api/movies?refresh=true")) == [3]
    assert len(plex.connections) == 2


@pytest.mark.parametrize("name, value", [
    ("PLEX_URL", ""), ("PLEX_TOKEN", ""), ("MOVIE_LIMIT", "0"), ("MOVIE_LIMIT", "many"),
])
def test_bad_config_is_503(client, plex, monkeypatch, caplog, name, value):
    monkeypatch.setenv(name, value)
    response = client.get("/api/movies")
    assert response.status_code == 503
    assert plex.connections == []
    assert_no_token(response, caplog)


def test_plex_error_is_502_without_token(client, plex, caplog):
    plex.error = RuntimeError(f"http://plex.test/?X-Plex-Token={TOKEN}")
    response = client.get("/api/movies")
    assert response.status_code == 502
    assert "RuntimeError" in caplog.text
    assert_no_token(response, caplog)


def test_missing_library_is_502(client, plex, monkeypatch, caplog):
    monkeypatch.setenv("PLEX_LIBRARY", "Films,Nope")
    response = client.get("/api/movies")
    assert response.status_code == 502
    assert_no_token(response, caplog)


def test_poster(client, plex, upstream, caplog):
    response = client.get("/api/poster/1")
    assert response.status_code == 200
    assert response.content == b"jpeg-bytes"
    assert response.headers["content-type"] == "image/jpeg"
    url, kwargs = upstream.calls[0]
    assert url == "http://plex.test:32400/photo/:/transcode"
    assert kwargs["headers"] == {"X-Plex-Token": TOKEN}
    assert kwargs["allow_redirects"] is False
    assert TOKEN not in url + str(kwargs["params"])
    assert_no_token(response, caplog)


def test_poster_unknown_key_is_404(client, plex, upstream):
    assert client.get("/api/poster/999").status_code == 404
    assert upstream.calls == []


@pytest.mark.parametrize("status, content_type", [(500, "image/jpeg"), (302, ""), (200, "text/html")])
def test_poster_bad_upstream_is_502(client, plex, upstream, caplog, status, content_type):
    upstream.status_code = status
    upstream.headers = {"Content-Type": content_type}
    upstream.content = TOKEN.encode()
    response = client.get("/api/poster/1")
    assert response.status_code == 502
    assert_no_token(response, caplog)


def test_poster_request_error_is_502_without_token(client, plex, upstream, caplog):
    upstream.error = requests.ConnectionError(f"failed with {TOKEN}")
    response = client.get("/api/poster/1")
    assert response.status_code == 502
    assert_no_token(response, caplog)
