# blockbuster-plex

A low-poly, first-person browser app for browsing a Plex movie library like an old Blockbuster video store. Built with Three.js and a FastAPI backend proxy, packaged as a single Docker container.

## Current Prototype

- **FastAPI proxy (`main.py`):** Pulls movie metadata via `python-plexapi` and proxies downscaled posters through Plex's photo transcoder so `X-Plex-Token` stays server-side.
- **First-person browsing (`static/index.html`):** Standard WASD + mouse-look navigation (`PointerLockControls`) in a simple 3D room.
- **Shelf & inspection:** Displays up to 30 movies on a walkable shelf with hover highlights, a click-to-inspect modal (poster, year, runtime, rating, synopsis), and a direct link to open the title in Plex.

## Quick Start

1. Create a `.env` file in the project root:

```env
PLEX_URL=http://plex:32400
PLEX_TOKEN=your_plex_token_here
PLEX_LIBRARY=Movies
MOVIE_LIMIT=30