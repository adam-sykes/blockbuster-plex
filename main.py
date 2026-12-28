"""Blockbuster Plex: a small proxy between the browser and a Plex server.

PLEX_TOKEN is only ever sent from this process to Plex, as a request header.
Endpoints are plain `def` because plexapi and requests block; FastAPI runs them
in a thread pool.
"""

import logging
import os
import threading
from pathlib import Path
from urllib.parse import quote

import requests
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from plexapi.server import PlexServer

INDEX_HTML = Path(__file__).parent / "static" / "index.html"
TIMEOUT = 15  # seconds, for every call to Plex
POSTER_WIDTH, POSTER_HEIGHT = 300, 450

log = logging.getLogger("uvicorn.error")
app = FastAPI(title="blockbuster-plex")

_lock = threading.Lock()
_cache = None  # {"movies": [...], "thumbs": {rating_key: thumb_path}}


def _config():
    url = os.getenv("PLEX_URL", "").strip().rstrip("/")
    token = os.getenv("PLEX_TOKEN", "").strip()
    library = os.getenv("PLEX_LIBRARY", "").strip() or "Movies"
    if not url or not token:
        raise HTTPException(503, "PLEX_URL and PLEX_TOKEN must be set")
    try:
        limit = int(os.getenv("MOVIE_LIMIT", "").strip() or 30)
    except ValueError:
        limit = 0
    if limit < 1:
        raise HTTPException(503, "MOVIE_LIMIT must be a positive integer")
    return url, token, library, limit


def _fetch_library():
    url, token, library, limit = _config()
    try:
        plex = PlexServer(url, token, timeout=TIMEOUT)
        items = plex.library.section(library).search(libtype="movie", maxresults=limit)
        machine_id = plex.machineIdentifier
        movies, thumbs = [], {}
        for item in items:
            # Without this, reading an empty field costs one extra request per movie.
            item._autoReload = False
            key = int(item.ratingKey)
            if item.thumb:
                thumbs[key] = item.thumb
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
            })
    except Exception as exc:
        # Log and return the type only: exception text can contain URLs or secrets.
        log.error("Plex library load failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not load the movie library from Plex") from None
    return {"movies": movies, "thumbs": thumbs}


def _library(refresh=False):
    global _cache
    with _lock:
        if refresh or _cache is None:
            _cache = _fetch_library()
        return _cache


@app.get("/")
def index():
    return FileResponse(INDEX_HTML)


@app.get("/api/movies")
def movies(refresh: bool = False):
    return _library(refresh)["movies"]


@app.get("/api/poster/{rating_key}")
def poster(rating_key: int):
    thumb = _library()["thumbs"].get(rating_key)
    if not thumb:
        raise HTTPException(404, "Poster not found")
    url, token, _, _ = _config()
    try:
        upstream = requests.get(
            f"{url}/photo/:/transcode",
            params={"url": thumb, "width": POSTER_WIDTH, "height": POSTER_HEIGHT,
                    "minSize": 1, "upscale": 1},
            headers={"X-Plex-Token": token},
            timeout=TIMEOUT,
            allow_redirects=False,  # never forward the token to another host
        )
    except requests.RequestException as exc:
        log.error("Poster request failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not fetch poster from Plex") from None
    content_type = upstream.headers.get("Content-Type", "")
    if upstream.status_code != 200 or not content_type.startswith("image/"):
        raise HTTPException(502, "Could not fetch poster from Plex")
    return Response(upstream.content, media_type=content_type,
                    headers={"Cache-Control": "private, max-age=86400"})
