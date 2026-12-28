# blockbuster-plex

A low-poly, first-person browser app for browsing a Plex movie library like an old Blockbuster video store. Built with Three.js and a FastAPI backend proxy, packaged as a single Docker container.

## Current Prototype

- **FastAPI proxy (`main.py`):** Pulls movie metadata via `python-plexapi` and proxies downscaled posters through Plex's photo transcoder so `X-Plex-Token` stays server-side.
- **First-person browsing (`static/`):** Standard WASD + mouse-look navigation (`PointerLockControls`) in a simple 3D room.
- **Shelf & inspection:** Displays up to 30 movies on a walkable shelf with hover highlights, a click-to-inspect modal (poster, year, runtime, rating, synopsis), and a direct link to open the title in Plex.

## Quick Start

1. Create a `.env` file in the project root:

```env
PLEX_URL=http://plex:32400
PLEX_TOKEN=your_plex_token_here
PLEX_LIBRARY=Films
MOVIE_LIMIT=30
```

   Do not quote the values: `docker run --env-file` would keep the quotes.

2. Build and run:

```sh
docker build -t blockbuster-plex .
docker run --rm -p 8000:8000 --env-file .env blockbuster-plex
```

3. Open http://localhost:8000.

`PLEX_LIBRARY` defaults to `Films` and accepts a comma-separated list, such as `Films,4k Films`. Movies are taken from each library in turn, a film found in several (same Plex guid) appears once, and `MOVIE_LIMIT` applies to the combined list. A name that does not exist makes the load fail.

`PLEX_URL` must be reachable from inside the container. `http://plex:32400` only works if the container shares a Docker network with a container named `plex` (add `--network <name>`); otherwise use the server's LAN address.

### Run without Docker

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
set -a; . ./.env; set +a
uvicorn main:app --port 8000
```

### Tests

```sh
pip install -r requirements-dev.txt
pytest
```

Plex is mocked, so no server is needed.

## API

- `GET /api/movies` returns up to `MOVIE_LIMIT` movies. The list is cached in memory; add `?refresh=true` to reload it.
- `GET /api/poster/{rating_key}` returns a downscaled poster for a movie in that list.

## Notes

- The app has no login. Anyone who can reach port 8000 can see the movie list, so do not expose it to the internet as is.
- The browser loads Three.js from the jsDelivr CDN, so it needs internet access.
- The shelf shows at most 30 movies, even if `MOVIE_LIMIT` is higher.
