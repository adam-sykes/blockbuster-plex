# blockbuster-plex

A low-poly, first-person browser app for browsing a Plex movie library like an old Blockbuster video store. Built with Three.js and a FastAPI backend proxy, packaged as a single Docker container.

## Features

- **The store:** A lit strip-mall storefront and parking lot, sliding glass doors, genre aisles with featured endcaps, New Releases walls, a checkout counter with three cashiers, and ceiling TVs.
- **Store directory:** A top-down floor plan of the genre aisles, New Releases walls and checkout, showing where you and the other shoppers are.
- **Browsing:** Walk the aisles, point at a case to see its title, and click for the poster, year, runtime, rating, synopsis and a link that opens it in Plex.
- **Sound:** Synthesized in the browser: store hum and lounge music, a door chime and case clicks.
- **VIP parking (optional):** Reserved stalls for your top watchers, from Tautulli.
- **Members only:** Visitors sign in with Plex, and get in only if their account can open the store's libraries on your server.
- **Proxy (`main.py`):** Loads the library with `python-plexapi` and serves posters through Plex's photo transcoder, so `X-Plex-Token` stays on the server.

## Controls

| Input | Action |
| --- | --- |
| WASD | Walk |
| Mouse | Look |
| Left click | Inspect the movie under the crosshair |
| Tab | Open or close the store map; you can keep walking and looking, and a click closes it too |
| Esc | Pause, or close the movie details or map |
| M | Mute or unmute (remembered between visits) |

On phones and tablets (a touch main pointer):

| Input | Action |
| --- | --- |
| D-pad | Walk; corners are diagonals |
| Drag | Look |
| Tap a case | Inspect the movie |
| ☰ Menu | Pause, or log out |
| Map | Open or close the store map |

## How movies are shelved

Each movie gets one aisle, its `primary_genre`, from the first rule that applies:

1. Tagged Animation or Anime: **Animation**. Failing that, Horror: **Horror**. Failing that, Documentary: **Documentary**. The tag's position in Plex's list does not matter.
2. Tagged Family or Kids: the aisle matching its *first* genre if that is in the list below, otherwise **Family**.
3. Otherwise the first match of **Sci-Fi** (only if among the first three genres), **Comedy**, **Action** (or Adventure), **Thriller** (or Crime, Mystery), **Drama**.
4. Anything else: **Other**.

Aisles are ordered alphabetically, with Other last, and titles within a genre A-Z.

- New releases (see [API](#api)) go on the walls instead of the sides of the aisle racks. They can also be featured on an endcap.
- Each rack has an endcap of up to 6 featured titles: 4K copies first, then by rating, year and date added.
- A genre's endcaps take at most half of its titles that are not new releases, and those are not repeated on the sides.

## Quick Start

1. Copy `.env.example` to `.env` and set your Plex address, token and a `SESSION_SECRET` (`openssl rand -hex 32`):

```sh
cp .env.example .env
```

   Do not quote the values: `docker run --env-file` would keep the quotes.

2. Build and run:

```sh
docker build -t blockbuster-plex .
docker run --rm -p 8000:8000 --env-file .env blockbuster-plex
```

3. Open http://localhost:8000.

Instead of building, you can use the image that GitHub Actions publishes on every push to `main`, replacing `<owner>/<repo>` with this repository's path in lower case:

```sh
docker run --rm -p 8000:8000 --env-file .env ghcr.io/<owner>/<repo>:latest
```

`PLEX_LIBRARY` defaults to `Films` and accepts a comma-separated list, such as `Films,4k Films`. Movies are taken from each library in turn, a film found in several (same Plex guid) appears once, and `MOVIE_LIMIT` caps the combined list; `0` or unset means no limit. A name that does not exist makes the load fail.

`PLEX_URL` must be reachable from inside the container. `http://plex:32400` only works if the container shares a Docker network with a container named `plex` (add `--network <name>`); otherwise use the server's LAN address.

### Sign-in

Visitors see a "Membership required" card until they sign in with Plex. They get in if their account has your server and **every** library in `PLEX_LIBRARY`. Sign-in opens a popup, or uses the same tab if popups are blocked.

| Variable | Meaning |
| --- | --- |
| `PLEX_AUTH_REQUIRED` | Default `true`. Only `false` turns sign-in off, for local development. |
| `SESSION_SECRET` | Required while sign-in is on: at least 32 random characters. Changing it signs everyone out. |
| `PLEX_CLIENT_ID` | Optional ID this app presents to plex.tv. Derived from `SESSION_SECRET` if unset. |

- **Upgrading:** set `SESSION_SECRET` first, or the data endpoints answer 503.
- **"Allowed without auth":** if Plex lets this app in without a token (Settings, Network, "List of IP addresses and networks that are allowed without auth"), library access cannot be checked, so sign-in is refused and a warning is logged.
- **Sessions** last 24 hours and are not stored on the server. Removing someone's share takes effect when their session expires, and a copied cookie stays valid after logout until then.
- **Restrictions:** the store is loaded with your token, so members with rating or label restrictions still see every movie in the library.
- **HTTPS:** cookies are marked `Secure` for HTTPS requests, including those from a reverse proxy that sends `X-Forwarded-Proto: https`. Use HTTPS for anything beyond your own network.

### VIP parking (optional)

With [Tautulli](https://tautulli.com) configured, the top watchers get reserved stalls in the lot: a sign with their rank, name and hours, and a car. Up to 6 are shown (4 in a small store).

| Variable | Meaning |
| --- | --- |
| `TAUTULLI_URL` | For example `http://tautulli:8181`, including any URL base. Reachable from the container. |
| `TAUTULLI_API_KEY` | From Tautulli's Settings, Web Interface. Stays on the server. |
| `TAUTULLI_TIME_RANGE` | Days of history to rank by. Default `30`. |
| `VIP_PARKING_CONFIG` | Optional: a JSON file path, or the JSON itself. |

The config maps Plex usernames (any case) to a name, vehicle and color. Every field is optional.

```json
{"steve": {"name": "Big Steve", "vehicle": "pickup", "color": "#b22222"}}
```

Vehicles: `sedan`, `hatchback`, `pickup`, `suv`, `sports_car`, `van`, `delorean`. Colors are `#rrggbb`. Anyone not listed gets a vehicle and color picked from their username.

To use a file, mount it and point to it; it must be readable by the container's `nobody` user:

```sh
docker run --rm -p 8000:8000 --env-file .env \
  -v "$PWD/vip_parking.json:/app/vip_parking.json:ro" \
  -e VIP_PARKING_CONFIG=/app/vip_parking.json blockbuster-plex
```

Inline JSON in `.env` works with `docker run --env-file`, unquoted on one line. To source `.env` in a shell instead (below), wrap the JSON in single quotes or use a file.

**Privacy:** every signed-in member (or, with sign-in off, anyone who can reach the app) sees these users' names and watch hours, from the signs or `/api/vip-parking`. A sign shows the config `name`, else the Tautulli friendly name (often a real name), else the username. Leave the Tautulli variables unset if that is not acceptable.

The key is sent in the `X-Api-Key` header. If Tautulli rejects that, as versions before 2.18.0 do, it is retried as an `apikey` query parameter, which Tautulli or a proxy in front of it may record in access logs.

### Live shoppers

Everyone in the store sees the others walking around, with their Plex username over their head (guests are `Guest-XXXX` when sign-in is off). Shoppers do not collide. This uses a WebSocket at `/ws/store`:

- A reverse proxy must pass WebSocket upgrades (in Nginx Proxy Manager, turn on "Websockets Support"), and must keep the `Host` header or send `X-Forwarded-Host`, or the connection is refused.
- The room is held in memory, so run a single worker.
- Limits: 32 shoppers, and 4 connections per Plex account.

If the socket cannot connect, the store works as before.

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

The data endpoints below return 401 without a session. Sign-in uses `POST /api/auth/login`, `GET /api/auth/poll/{pin_id}`, `GET /api/auth/me` and `POST /api/auth/logout`.

- `GET /api/movies` returns `{"movies": [...], "atlas": {...}}`. The list is cached in memory; add `?refresh=true` to reload it and rebuild the atlases.
  - Each movie includes `genres`, `primary_genre`, `added_at` (Unix seconds), `title_sort`, `is_new_release` (among the 40 most recently added, or released in the last 365 days), `is_4k` (the kept copy is from a library with "4k" in its name) and its `atlas_page`, `atlas_col`, `atlas_row`.
  - `atlas` holds `cols`, `rows`, `pages`, `sheet_size`, `tile_width`, `tile_height` and `version`.
- `GET /api/atlas/{page}?v={version}` returns a 2048x2048 JPEG sheet of up to 96 posters, built on first request and cached in the system temp directory. An unknown page or stale version is a 404.
- `GET /api/poster/{rating_key}` returns a downscaled poster for a movie in that list.
- `GET /api/vip-parking` returns `{"enabled": bool, "spots": [{"rank", "display_name", "hours", "vehicle", "color"}]}`, cached for 30 minutes. If Tautulli fails, the last good list is kept (empty if there is none) and it is asked again after a minute.

## Notes

- The store's HTML and JavaScript are public so the sign-in card can load; movie and viewer data are not. With sign-in off, do not expose the app to the internet.
- The browser loads Three.js from the jsDelivr CDN, so it needs internet access.
- Every atlas sheet stays in GPU memory (about 22 MB each with mipmaps), so very large libraries need a capable graphics card.
