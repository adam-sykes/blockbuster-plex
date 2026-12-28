"""Blockbuster Plex: a small proxy between the browser and a Plex server.

PLEX_TOKEN is only ever sent from this process to Plex, as a request header.
TAUTULLI_API_KEY only goes to Tautulli: as a header, or for versions too old to
read it, in the query string.
Endpoints are plain `def` because plexapi and requests block; FastAPI runs them
in a thread pool.
"""

import hashlib
import io
import json
import logging
import os
import re
import shutil
import tempfile
import textwrap
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from itertools import zip_longest
from pathlib import Path
from urllib.parse import quote

import requests
from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageDraw, ImageFont, ImageOps
from plexapi.server import PlexServer
from starlette.concurrency import run_in_threadpool

import auth
import presence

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
# Aisles claimed by their tag wherever Plex lists it. First match wins.
DEFINING_GENRES = [
    ("Animation", {"animation", "anime"}),
    ("Horror", {"horror"}),
    ("Documentary", {"documentary"}),
]
# The other aisles, in priority order.
GENRE_PRIORITY = [
    ("Sci-Fi", {"sci-fi", "science fiction"}),
    ("Comedy", {"comedy"}),
    ("Action", {"action", "adventure"}),
    ("Thriller", {"thriller", "crime", "mystery"}),
    ("Drama", {"drama"}),
]
FAMILY_GENRES = {"family", "kids"}
SCI_FI_DEPTH = 3  # Sci-Fi listed any later is a side note, not the film's aisle

VIP_SPOTS = 6
VIP_CACHE_SECONDS, VIP_RETRY_SECONDS = 30 * 60, 60
TAUTULLI_TIMEOUT = 5
VEHICLES = ("sedan", "hatchback", "pickup", "suv", "sports_car", "van", "delorean")
CAR_COLORS = ("#b22222", "#1f4fa8", "#2e7d4f", "#d9a520", "#e8e6df", "#6a3d9a", "#d2691e", "#1f8a8a")

log = logging.getLogger("uvicorn.error")


def _hide_api_key(record):
    """urllib3 puts whole URLs in some messages; drop any that carry the key."""
    return "apikey=" not in record.getMessage()


for _name in ("urllib3.connection", "urllib3.connectionpool"):
    logging.getLogger(_name).addFilter(_hide_api_key)


@asynccontextmanager
async def _lifespan(app):
    await run_in_threadpool(auth.startup)
    yield


# The API docs are only served when sign-in is off.
_docs = {} if not auth.auth_required() else {"docs_url": None, "redoc_url": None, "openapi_url": None}
app = FastAPI(title="blockbuster-plex", lifespan=_lifespan, **_docs)
app.include_router(auth.router)
app.include_router(presence.router)  # /ws/store checks the session itself
MEMBERS_ONLY = [Depends(auth.require_member)]  # every data route needs this
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

_lock = threading.Lock()
_cache = None  # see _fetch_library()
_downloads = ThreadPoolExecutor(max_workers=8)  # shared, so the bound holds across pages
_vip_lock = threading.Lock()
_vip = {"spots": [], "expires": 0.0}  # the last good list, and when to ask again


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


auth.plex_config = _config


def _primary_genre(genres):
    """The one aisle for a movie, given its genres in Plex's order."""
    ordered = [genre.casefold() for genre in genres]
    names = set(ordered)
    for label, matches in DEFINING_GENRES:
        if names & matches:
            return label
    if names & FAMILY_GENRES:
        # A family film leaves the Family aisle only if its first genre says so.
        return next((label for label, matches in GENRE_PRIORITY if ordered[0] in matches), "Family")
    for label, matches in GENRE_PRIORITY:
        candidates = ordered[:SCI_FI_DEPTH] if label == "Sci-Fi" else ordered
        if matches.intersection(candidates):
            return label
    return "Other"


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


def _vip_overrides():
    """VIP_PARKING_CONFIG (inline JSON, or a file) as {lowercased username: settings}."""
    source = os.getenv("VIP_PARKING_CONFIG", "").strip()
    if not source:
        return {}
    try:
        text = source if source.startswith("{") else Path(source).read_text(encoding="utf-8")
        return {name.casefold(): entry for name, entry in json.loads(text).items()
                if isinstance(entry, dict)}
    except (OSError, ValueError, AttributeError) as exc:
        log.warning("Ignoring VIP_PARKING_CONFIG: %s", type(exc).__name__)
        return {}


def _display_name(*candidates):
    """The first usable name: printable, without any email domain, and short."""
    for candidate in candidates:
        if isinstance(candidate, str):
            name = "".join(c for c in candidate.split("@")[0] if c.isprintable())
            name = " ".join(name.split())[:24].strip()
            if name:
                return name
    return "Member"


presence.display_name = _display_name


def _vip_spot(rank, row, overrides):
    username = str(row.get("user") or row.get("friendly_name") or "")
    custom = overrides.get(username.casefold(), {})
    digest = hashlib.sha256(username.casefold().encode()).digest()
    vehicle, color = custom.get("vehicle"), custom.get("color")
    if vehicle not in VEHICLES:
        vehicle = VEHICLES[digest[0] % len(VEHICLES)]
    if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        color = CAR_COLORS[digest[1] % len(CAR_COLORS)]
    return {
        "rank": rank,
        "display_name": _display_name(custom.get("name"), row.get("friendly_name"), username),
        "hours": max(1, round(row["total_duration"] / 3600)),
        "vehicle": vehicle,
        "color": color,
    }


def _rejected_key(response):
    if response.status_code in (401, 403):
        return True
    try:
        result = response.json()["response"]
        return result["result"] == "error" and "apikey" in result["message"].lower()
    except (ValueError, KeyError, TypeError, AttributeError):
        return False


def _top_users(url, key):
    """Raw top_users rows from Tautulli, most watch time first."""
    try:
        days = max(1, int(os.getenv("TAUTULLI_TIME_RANGE", "").strip() or 30))
    except ValueError:
        days = 30
    # stats_type: without it Tautulli ranks, and cuts off, by number of plays.
    params = {"cmd": "get_home_stats", "stat_id": "top_users", "stats_type": "duration",
              "time_range": days, "stats_count": VIP_SPOTS}
    options = {"timeout": TAUTULLI_TIMEOUT, "allow_redirects": False}
    response = requests.get(f"{url}/api/v2", params=params, headers={"X-Api-Key": key}, **options)
    if _rejected_key(response):  # before 2.18.0 only the query parameter is read
        response = requests.get(f"{url}/api/v2", params={**params, "apikey": key}, **options)
    if response.status_code != 200 or response.json()["response"]["result"] != "success":
        raise ValueError("Tautulli refused the request")
    rows = response.json()["response"]["data"]["rows"]
    watched = [row for row in rows if (row.get("total_duration") or 0) > 0]
    return sorted(watched, key=lambda row: row["total_duration"], reverse=True)[:VIP_SPOTS]


@app.get("/api/vip-parking", dependencies=MEMBERS_ONLY)
def vip_parking():
    url = os.getenv("TAUTULLI_URL", "").strip().rstrip("/")
    key = os.getenv("TAUTULLI_API_KEY", "").strip()
    if not url or not key:
        return {"enabled": False, "spots": []}
    with _vip_lock:
        if time.monotonic() >= _vip["expires"]:
            try:
                overrides = _vip_overrides()
                _vip["spots"] = [_vip_spot(rank, row, overrides)
                                 for rank, row in enumerate(_top_users(url, key), 1)]
                _vip["expires"] = time.monotonic() + VIP_CACHE_SECONDS
            except Exception as exc:
                # The type only: the message can hold a URL with the key in it.
                log.warning("Tautulli request failed: %s", type(exc).__name__)
                _vip["expires"] = time.monotonic() + VIP_RETRY_SECONDS
        return {"enabled": True, "spots": _vip["spots"]}


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/movies", dependencies=MEMBERS_ONLY)
def movies(refresh: bool = False):
    library = _library(refresh)
    return {"movies": library["movies"], "atlas": library["atlas"]}


@app.get("/api/atlas/{page}", dependencies=MEMBERS_ONLY)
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


@app.get("/api/poster/{rating_key}", dependencies=MEMBERS_ONLY)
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
