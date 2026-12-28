"""Blockbuster Plex: a small proxy between the browser and a Plex server.

PLEX_TOKEN is only ever sent from this process to Plex, as a request header.
Endpoints are plain `def` because plexapi and requests block; FastAPI runs them
in a thread pool.
"""

import io
import logging
import os
import shutil
import tempfile
import textwrap
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from itertools import zip_longest
from pathlib import Path
from urllib.parse import quote

import requests
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageDraw, ImageFont, ImageOps
from plexapi.server import PlexServer

STATIC_DIR = Path(__file__).parent / "static"
TIMEOUT = 15  # seconds, for every call to Plex
POSTER_WIDTH, POSTER_HEIGHT = 300, 450
ATLAS_DIR = Path(tempfile.gettempdir()) / "blockbuster-atlas"  # writable by the non-root user
SHEET_SIZE = 2048
TILE_WIDTH, TILE_HEIGHT = 170, 256
ATLAS_COLS, ATLAS_ROWS = 12, 8
TILES_PER_SHEET = ATLAS_COLS * ATLAS_ROWS
NEWEST_COUNT, NEW_RELEASE_DAYS = 40, 365
METADATA_BATCH = 100
# First match wins.
GENRE_PRIORITY = [
    ("Horror", {"horror"}),
    ("Sci-Fi", {"sci-fi", "science fiction"}),
    ("Animation", {"animation", "family"}),
    ("Comedy", {"comedy"}),
    ("Action", {"action", "adventure"}),
    ("Thriller", {"thriller", "crime", "mystery"}),
    ("Documentary", {"documentary"}),
    ("Drama", {"drama"}),
]

log = logging.getLogger("uvicorn.error")
app = FastAPI(title="blockbuster-plex")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

_lock = threading.Lock()
_cache = None  # see _fetch_library()
_downloads = ThreadPoolExecutor(max_workers=8)  # shared, so the bound holds across pages


def _config():
    url = os.getenv("PLEX_URL", "").strip().rstrip("/")
    token = os.getenv("PLEX_TOKEN", "").strip()
    names = os.getenv("PLEX_LIBRARY", "").split(",")
    libraries = [name.strip() for name in names if name.strip()] or ["Films"]
    if not url or not token:
        raise HTTPException(503, "PLEX_URL and PLEX_TOKEN must be set")
    try:
        limit = int(os.getenv("MOVIE_LIMIT", "").strip() or 0)
    except ValueError:
        limit = -1
    if limit < 0:
        raise HTTPException(503, "MOVIE_LIMIT must be 0 (no limit) or a positive integer")
    return url, token, libraries, limit or None  # None: no limit


def _primary_genre(genres):
    names = {genre.casefold() for genre in genres}
    return next((label for label, matches in GENRE_PRIORITY if names & matches), "Other")


def _genres(plex, items):
    """Return {rating_key: [genre, ...]}.

    Plex section listings stop at two genres, so movies listed with two may have
    more; those, and movies listed with none, are reloaded in batches.
    """
    genres = {int(item.ratingKey): [g.tag for g in item.genres or []] for item in items}
    incomplete = [key for key, tags in genres.items() if len(tags) in (0, 2)]
    for start in range(0, len(incomplete), METADATA_BATCH):
        for item in plex.fetchItems(incomplete[start:start + METADATA_BATCH]):
            item._autoReload = False
            genres[int(item.ratingKey)] = [g.tag for g in item.genres or []]
    return genres


def _flag_new_releases(movies, released):
    newest = sorted((m for m in movies if m["added_at"] is not None),
                    key=lambda m: m["added_at"], reverse=True)[:NEWEST_COUNT]
    newest_keys = {m["rating_key"] for m in newest}
    cutoff = datetime.now() - timedelta(days=NEW_RELEASE_DAYS)
    for m in movies:
        date = released[m["rating_key"]]
        m["is_new_release"] = m["rating_key"] in newest_keys or bool(date and date >= cutoff)


def _fetch_library():
    url, token, libraries, limit = _config()
    try:
        plex = PlexServer(url, token, timeout=TIMEOUT)
        results = [
            plex.library.section(name).search(libtype="movie", maxresults=limit)
            for name in libraries
        ]
        machine_id = plex.machineIdentifier
        # rating_key differs between libraries; guid identifies the film. Where two
        # libraries hold it, keep the copy from the first-listed one.
        preferred = {}
        for name, items in zip(libraries, results):
            for item in items:
                # Without this, reading an empty field costs one extra request per movie.
                item._autoReload = False
                preferred.setdefault(item.guid or int(item.ratingKey), (item, name))
        chosen, seen = [], set()  # [(item, library name)]
        # Alternate between libraries so the first one cannot use up the whole limit.
        for item in (item for row in zip_longest(*results) for item in row):
            if item is None:  # a shorter library has run out
                continue
            if len(chosen) == limit:
                break
            identity = item.guid or int(item.ratingKey)
            if identity in seen:
                continue
            seen.add(identity)
            chosen.append(preferred[identity])

        genres = _genres(plex, [item for item, _ in chosen])
        movies, thumbs, released = [], {}, {}
        for index, (item, library) in enumerate(chosen):
            key = int(item.ratingKey)
            if item.thumb:
                thumbs[key] = item.thumb
            released[key] = item.originallyAvailableAt
            slot = index % TILES_PER_SHEET
            score = item.audienceRating if item.audienceRating is not None else item.rating
            details = quote(f"/library/metadata/{key}", safe="")
            movies.append({
                "rating_key": key,
                "title": item.title,
                "year": item.year,
                "runtime": round(item.duration / 60000) if item.duration else None,
                "rating": score,
                "content_rating": item.contentRating,
                "summary": item.summary or "",
                "poster": f"/api/poster/{key}" if item.thumb else None,
                "plex_url": f"https://app.plex.tv/desktop/#!/server/{machine_id}/details?key={details}",
                "genres": genres[key],
                "primary_genre": _primary_genre(genres[key]),
                "added_at": int(item.addedAt.timestamp()) if item.addedAt else None,
                "title_sort": item.titleSort or item.title,
                "is_4k": "4k" in library.casefold(),
                "atlas_page": index // TILES_PER_SHEET,
                "atlas_col": slot % ATLAS_COLS,
                "atlas_row": slot // ATLAS_COLS,
            })
        _flag_new_releases(movies, released)
    except Exception as exc:
        # Log and return the type only: exception text can contain URLs or secrets.
        log.error("Plex library load failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not load the movie library from Plex") from None
    atlas = {
        "cols": ATLAS_COLS,
        "rows": ATLAS_ROWS,
        "pages": -(-len(movies) // TILES_PER_SHEET),
        "sheet_size": SHEET_SIZE,
        "tile_width": TILE_WIDTH,
        "tile_height": TILE_HEIGHT,
        "version": uuid.uuid4().hex,
    }
    return {"movies": movies, "thumbs": thumbs, "atlas": atlas,
            "locks": [threading.Lock() for _ in range(atlas["pages"])]}


def _library(refresh=False):
    global _cache
    with _lock:
        if refresh or _cache is None:
            _cache = _fetch_library()
            shutil.rmtree(ATLAS_DIR, ignore_errors=True)  # sheets from earlier loads
        return _cache


def _transcode(url, token, thumb, width, height):
    return requests.get(
        f"{url}/photo/:/transcode",
        params={"url": thumb, "width": width, "height": height, "minSize": 1, "upscale": 1},
        headers={"X-Plex-Token": token},
        timeout=TIMEOUT,
        allow_redirects=False,  # never forward the token to another host
    )


def _is_image(upstream):
    return upstream.status_code == 200 and upstream.headers.get("Content-Type", "").startswith("image/")


def _placeholder(title):
    tile = Image.new("RGB", (TILE_WIDTH, TILE_HEIGHT), "#1c3f9e")
    ImageDraw.Draw(tile).multiline_text(
        (TILE_WIDTH / 2, TILE_HEIGHT / 2), "\n".join(textwrap.wrap(title, 14)[:8]),
        fill="#ffcc00", font=ImageFont.load_default(size=20), anchor="mm", align="center")
    return tile


def _tile(url, token, thumb):
    """One downscaled poster, or None if it cannot be fetched or decoded."""
    try:
        upstream = _transcode(url, token, thumb, TILE_WIDTH, TILE_HEIGHT)
        if not _is_image(upstream):
            return None
        with Image.open(io.BytesIO(upstream.content)) as image:
            return ImageOps.fit(image.convert("RGB"), (TILE_WIDTH, TILE_HEIGHT))
    except Exception as exc:
        log.warning("Atlas poster failed: %s", type(exc).__name__)
        return None


def _build_sheet(library, page):
    """Return (jpeg_bytes, complete_failure)."""
    url, token, _, _ = _config()
    movies = library["movies"][page * TILES_PER_SHEET:(page + 1) * TILES_PER_SHEET]
    thumbs = [library["thumbs"].get(m["rating_key"]) for m in movies]
    tiles = list(_downloads.map(lambda thumb: thumb and _tile(url, token, thumb), thumbs))
    sheet = Image.new("RGB", (SHEET_SIZE, SHEET_SIZE))
    for movie, tile in zip(movies, tiles):
        sheet.paste(tile or _placeholder(movie["title"]),
                    (movie["atlas_col"] * TILE_WIDTH, movie["atlas_row"] * TILE_HEIGHT))
    buffer = io.BytesIO()
    sheet.save(buffer, "JPEG", quality=85)
    return buffer.getvalue(), any(thumbs) and not any(tiles)


def _sheet(library, page):
    version = library["atlas"]["version"]
    path = ATLAS_DIR / version / f"{page}.jpg"
    with library["locks"][page]:
        try:
            return path.read_bytes(), False
        except OSError:
            pass
        data, failed = _build_sheet(library, page)
        if not failed:  # do not keep a sheet made while Plex was unreachable
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                partial = path.with_suffix(".tmp")
                partial.write_bytes(data)
                partial.replace(path)
            except OSError as exc:
                log.warning("Could not cache atlas sheet: %s", type(exc).__name__)
        return data, failed


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/movies")
def movies(refresh: bool = False):
    library = _library(refresh)
    return {"movies": library["movies"], "atlas": library["atlas"]}


@app.get("/api/atlas/{page}")
def atlas(page: int, v: str | None = None):
    library = _library()
    version = library["atlas"]["version"]
    # A stale version would put the wrong posters on the cases, so it is not served.
    if not 0 <= page < library["atlas"]["pages"] or v not in (None, version):
        raise HTTPException(404, "Atlas page not found")
    data, failed = _sheet(library, page)
    if failed:
        cache = "no-store"
    else:
        cache = "private, max-age=86400" if v else "private, no-cache"
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": cache})


@app.get("/api/poster/{rating_key}")
def poster(rating_key: int):
    thumb = _library()["thumbs"].get(rating_key)
    if not thumb:
        raise HTTPException(404, "Poster not found")
    url, token, _, _ = _config()
    try:
        upstream = _transcode(url, token, thumb, POSTER_WIDTH, POSTER_HEIGHT)
    except requests.RequestException as exc:
        log.error("Poster request failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not fetch poster from Plex") from None
    content_type = upstream.headers.get("Content-Type", "")
    if not _is_image(upstream):
        raise HTTPException(502, "Could not fetch poster from Plex")
    return Response(upstream.content, media_type=content_type,
                    headers={"Cache-Control": "private, max-age=86400"})
