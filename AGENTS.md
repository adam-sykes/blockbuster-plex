# blockbuster-plex

Low-poly, first-person Three.js browser app for browsing a Plex movie library like an old Blockbuster store, backed by a FastAPI proxy in a single Docker container.

## Architecture & Conventions
- **Backend (`main.py`):** FastAPI + `python-plexapi`. Keep blocking Plex/HTTP routes as regular `def` (not `async def`). Always send `X-Plex-Token` as a request header, sanitize all error responses/logs so the token can never leak, and restrict `/api/poster/{rating_key}` to cached keys only.
- **Config:** Read `PLEX_URL`, `PLEX_TOKEN`, `PLEX_LIBRARY` (default `Films`), and `MOVIE_LIMIT` (default `0`, meaning no limit) from environment variables.
- **Frontend (`static/`):** Plain HTML/CSS + Three.js via CDN ES module importmap (no Node build step unless explicitly requested). Keep JS split into small, focused ES modules rather than one monolithic file.
- **Container:** `Dockerfile` uses `python:3.12-slim`, runs as a non-root user, and listens on port `8000`.
- **Testing:** Keep mocked backend tests in `tests/` (never require a live Plex server) and run `pytest` after backend changes.

## Hard Rules
- Never read, print, or modify `.env`.
- Never run `git commit`, `git push`, `git checkout`, `git merge`, or `git rebase` (the host handles all Git operations).
- Do not modify `.github/` unless explicitly asked.
- Always propose a brief file-by-file plan and wait for approval before writing or editing files.