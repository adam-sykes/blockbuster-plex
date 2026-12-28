import io
from datetime import datetime, timedelta

import pytest
import requests
from PIL import Image

import main
from conftest import TOKEN, movie, tags


def keys(response):
    return [m["rating_key"] for m in response.json()["movies"]]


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
    ("/static/js/layout.js", "javascript"),
    ("/static/js/auth.js", "javascript"),
    ("/static/js/store.js", "javascript"),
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
    assert response.json()["movies"][0] == {
        "rating_key": 1, "title": "Movie 1", "year": 1999, "runtime": 90, "rating": 7.5,
        "content_rating": "PG", "summary": "A film.", "poster": "/api/poster/1",
        "plex_url": "https://app.plex.tv/desktop/#!/server/machine-1/details"
                    "?key=%2Flibrary%2Fmetadata%2F1",
        "genres": ["Drama"], "primary_genre": "Drama",
        "added_at": int(datetime(2020, 1, 1).timestamp()), "title_sort": "Movie 1",
        "is_new_release": True, "is_4k": False,
        "atlas_page": 0, "atlas_col": 0, "atlas_row": 0,
    }
    assert plex.searches == [("Films", "movie", None)]  # default library, no limit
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
    ("PLEX_URL", ""), ("PLEX_TOKEN", ""), ("MOVIE_LIMIT", "-1"), ("MOVIE_LIMIT", "many"),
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


@pytest.mark.parametrize("genres, expected", [
    (["Drama", "Comedy", "Horror"], "Horror"),
    (["Comedy", "Science Fiction"], "Sci-Fi"),
    (["Action", "Sci-Fi"], "Sci-Fi"),
    (["Comedy", "Family"], "Comedy"),
    (["Adventure", "Animation"], "Animation"),
    (["Action", "Comedy"], "Comedy"),
    (["Crime", "Adventure"], "Action"),
    (["Documentary", "Mystery"], "Documentary"),
    (["Comedy", "Music", "Family"], "Comedy"),  # School of Rock
    (["Family", "Musical", "Music", "Biography", "Drama", "Romance"], "Family"),  # The Sound of Music
    (["Musical", "Fantasy", "Romance", "Drama", "Family"], "Family"),  # Wicked
    (["Family", "Musical", "Fantasy", "Drama", "Romance", "Adventure"], "Family"),  # Wicked: For Good
    (["Action", "Adventure", "Comedy", "Family", "Fantasy", "Musical", "Science Fiction",
      "TV Movie", "Drama"], "Action"),  # Descendants: Wicked Wonderland
    (["Animation", "Family", "Comedy"], "Animation"),
    (["Action", "Anime"], "Animation"),
    (["Fantasy", "Kids"], "Family"),
    (["Musical", "Music"], "Other"),
    (["Drama", "Documentary"], "Documentary"),
    (["drama"], "Drama"),
    (["Western"], "Other"),
    ([], "Other"),
])
def test_primary_genre(client, plex, genres, expected):
    plex.libraries["Films"] = [movie(1, genres=tags(*genres))]
    result = client.get("/api/movies").json()["movies"][0]
    assert (result["genres"], result["primary_genre"]) == (genres, expected)


@pytest.mark.parametrize("value", [None, "", "0"])
def test_no_limit(client, plex, monkeypatch, value):
    if value is not None:
        monkeypatch.setenv("MOVIE_LIMIT", value)
    monkeypatch.setenv("PLEX_LIBRARY", "Films,4k Films")
    plex.libraries = {"Films": [movie(k) for k in range(1, 151)],
                      "4k Films": [movie(k) for k in range(1001, 1061)]}
    assert len(keys(client.get("/api/movies"))) == 210
    assert [s[2] for s in plex.searches] == [None, None]


@pytest.mark.parametrize("genres", [["Drama"], ["Drama", "Comedy", "Action"]])
def test_complete_genres_are_not_reloaded(client, plex, genres):
    plex.libraries["Films"] = [movie(1, genres=tags(*genres))]
    client.get("/api/movies")
    assert plex.fetches == []


def test_two_genre_movies_are_reloaded_in_batches(client, plex):
    listed = tags("Drama", "Comedy")  # Plex cuts section listings off at two
    plex.libraries["Films"] = [movie(k, genres=listed) for k in range(1, 206)] + [movie(500)]
    plex.full_metadata = {k: movie(k, genres=tags("Drama", "Comedy", "Horror"))
                          for k in range(1, 206)}
    movies = client.get("/api/movies").json()["movies"]
    assert [len(batch) for batch in plex.fetches] == [100, 100, 5]
    assert all(m["genres"] == ["Drama", "Comedy", "Horror"] for m in movies[:205])
    assert {m["primary_genre"] for m in movies[:205]} == {"Horror"}
    assert movies[-1]["genres"] == ["Drama"]


def test_missing_genres_are_reloaded_in_batches(client, plex):
    plex.libraries["Films"] = [movie(k, genres=[]) for k in range(1, 206)] + [movie(500)]
    plex.full_metadata = {k: movie(k, genres=tags("Horror")) for k in range(1, 206)}
    movies = client.get("/api/movies").json()["movies"]
    assert [len(batch) for batch in plex.fetches] == [100, 100, 5]
    assert movies[0]["primary_genre"] == "Horror"
    assert movies[-1]["primary_genre"] == "Drama"


def test_new_release_flags(client, plex):
    base = datetime(2020, 1, 1)
    films = [movie(k, addedAt=base + timedelta(days=k)) for k in range(1, 43)]
    films[0].originallyAvailableAt = datetime.now() - timedelta(days=30)
    films[1].originallyAvailableAt = None
    plex.libraries["Films"] = films
    flags = [m["is_new_release"] for m in client.get("/api/movies").json()["movies"]]
    assert flags == [True, False] + [True] * 40


def test_is_4k_and_dates_follow_the_kept_copy(client, plex, monkeypatch):
    monkeypatch.setenv("PLEX_LIBRARY", "Films,4K Films")
    plex.libraries = {
        "Films": [movie(1, "shared", titleSort="Sorted", addedAt=None)],
        "4K Films": [movie(11, "shared"), movie(12, "other")],
    }
    first, second = client.get("/api/movies").json()["movies"]
    assert (first["rating_key"], first["is_4k"]) == (1, False)
    assert (first["title_sort"], first["added_at"]) == ("Sorted", None)
    assert (second["rating_key"], second["is_4k"]) == (12, True)


def jpeg(color):
    buffer = io.BytesIO()
    Image.new("RGB", (300, 450), color).save(buffer, "JPEG")
    return buffer.getvalue()


def sheet_pixel(response, col, row):
    image = Image.open(io.BytesIO(response.content))
    assert image.size == (2048, 2048)
    return image.getpixel((col * 170 + 8, row * 256 + 8))


def close(pixel, expected):
    return all(abs(a - b) < 12 for a, b in zip(pixel, expected))


BLUE_TILE = (0x1C, 0x3F, 0x9E)


def test_atlas_layout_and_pages(client, plex, upstream, caplog):
    upstream.content = jpeg((255, 0, 0))
    plex.libraries["Films"] = [movie(k) for k in range(1, 111)]
    body = client.get("/api/movies").json()
    atlas = body["atlas"]
    assert (atlas["cols"], atlas["rows"], atlas["pages"]) == (12, 8, 2)
    assert [body["movies"][109][f] for f in ("atlas_page", "atlas_col", "atlas_row")] == [1, 1, 1]
    assert upstream.calls == []  # sheets are built on demand

    response = client.get(f"/api/atlas/1?v={atlas['version']}")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert close(sheet_pixel(response, 1, 1), (255, 0, 0))
    assert close(sheet_pixel(response, 2, 1), (0, 0, 0))  # unused slot
    assert len(upstream.calls) == 14
    for url, kwargs in upstream.calls:
        assert kwargs["headers"] == {"X-Plex-Token": TOKEN}
        assert kwargs["allow_redirects"] is False
        assert TOKEN not in url + str(kwargs["params"])
    assert client.get("/api/atlas/1").content == response.content
    assert len(upstream.calls) == 14  # cached on disk
    assert_no_token(response, caplog)


@pytest.mark.parametrize("path", ["/api/atlas/1", "/api/atlas/-1", "/api/atlas/0?v=stale"])
def test_atlas_404(client, plex, upstream, path):
    assert client.get(path).status_code == 404
    assert upstream.calls == []


def test_atlas_empty_library_is_404(client, plex):
    plex.libraries["Films"] = []
    assert client.get("/api/movies").json()["atlas"]["pages"] == 0
    assert client.get("/api/atlas/0").status_code == 404


def test_atlas_placeholders(client, plex, monkeypatch, caplog):
    plex.libraries["Films"] = [movie(1), movie(2), movie(3, thumb=None), movie(4)]
    good = jpeg((255, 0, 0))

    def get(url, params, **kwargs):
        key = int(params["url"].split("/")[3])
        if key == 2:
            raise requests.ConnectionError(f"failed with {TOKEN}")
        content = b"not an image " + TOKEN.encode() if key == 4 else good
        return type("R", (), {"status_code": 200, "content": content,
                              "headers": {"Content-Type": "image/jpeg"}})

    monkeypatch.setattr(main.requests, "get", get)
    response = client.get("/api/atlas/0")
    assert response.status_code == 200
    assert close(sheet_pixel(response, 0, 0), (255, 0, 0))
    for col in (1, 2, 3):
        assert close(sheet_pixel(response, col, 0), BLUE_TILE)
    assert_no_token(response, caplog)


def test_atlas_total_failure_is_not_cached(client, plex, upstream, caplog):
    upstream.status_code = 500
    response = client.get("/api/atlas/0")
    assert response.headers["cache-control"] == "no-store"
    assert close(sheet_pixel(response, 0, 0), BLUE_TILE)
    upstream.status_code = 200
    upstream.content = jpeg((255, 0, 0))
    assert close(sheet_pixel(client.get("/api/atlas/0"), 0, 0), (255, 0, 0))
    assert_no_token(response, caplog)


def test_refresh_rebuilds_atlas(client, plex, upstream):
    upstream.content = jpeg((255, 0, 0))
    old = client.get("/api/movies").json()["atlas"]["version"]
    client.get("/api/atlas/0")
    upstream.content = jpeg((0, 255, 0))
    new = client.get("/api/movies?refresh=true").json()["atlas"]["version"]
    assert new != old
    assert not (main.ATLAS_DIR / old).exists()
    assert close(sheet_pixel(client.get(f"/api/atlas/0?v={new}"), 0, 0), (0, 255, 0))
