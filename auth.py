"""Plex sign-in: only people who can open the store's libraries get a session.

The PIN flow runs here, so a user's Plex token never reaches the browser and is
dropped once their access has been checked. Sessions are signed, stateless
cookies. Plex tokens, PIN codes and SESSION_SECRET are never logged.
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import threading
import time
from urllib.parse import urlencode

import requests
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse

PLEX_TV = "https://plex.tv/api/v2"
PLEX_APP_AUTH = "https://app.plex.tv/auth"
PRODUCT = "Blockbuster Plex"
TIMEOUT = 15
SESSION_COOKIE, PIN_COOKIE = "bb_session", "bb_pin"
SESSION_SECONDS = 24 * 60 * 60
PIN_SECONDS = 15 * 60
MIN_SECRET_LENGTH = 32
NOT_A_MEMBER = "Membership not found \u2014 you don't have access to this Plex library"
NO_STORE = {"Cache-Control": "no-store"}

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/auth")

plex_config = None  # set by main: () -> (url, token, libraries, limit)
_machine_lock = threading.Lock()
_machine = {}  # PLEX_URL -> machineIdentifier


def auth_required():
    """Fail closed: only an explicit "false" turns sign-in off."""
    return os.getenv("PLEX_AUTH_REQUIRED", "").strip().lower() != "false"


def _secret():
    secret = os.getenv("SESSION_SECRET", "").strip()
    if len(secret) < MIN_SECRET_LENGTH:
        raise HTTPException(503, f"SESSION_SECRET must be set to at least {MIN_SECRET_LENGTH} characters")
    return secret.encode()


def _mac(purpose, body):
    return base64.urlsafe_b64encode(
        hmac.new(_secret(), f"{purpose}.{body}".encode(), hashlib.sha256).digest()).decode()


def sign(purpose, data, lifetime):
    payload = json.dumps({**data, "exp": int(time.time()) + lifetime})
    body = base64.urlsafe_b64encode(payload.encode()).decode()
    return f"{body}.{_mac(purpose, body)}"


def _unsign(purpose, value):
    """The signed data, or None if it is missing, altered or expired."""
    body, _, signature = (value or "").partition(".")
    if not hmac.compare_digest(signature.encode(), _mac(purpose, body).encode()):
        return None
    data = json.loads(base64.urlsafe_b64decode(body))  # safe: we signed it
    return data if data["exp"] > time.time() else None


def require_member(request: Request):
    """Dependency for every data route. Returns the session, or None with sign-in off."""
    if not auth_required():
        return None
    session = _unsign("session", request.cookies.get(SESSION_COOKIE))
    if session is None:
        raise HTTPException(401, "Sign in with Plex to continue")
    return session


def _is_https(request):
    forwarded = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return request.url.scheme == "https" or forwarded == "https"


def _cookie_options(request, path):
    return {"path": path, "httponly": True, "samesite": "lax", "secure": _is_https(request)}


def _headers(token=None):
    client_id = os.getenv("PLEX_CLIENT_ID", "").strip() or hmac.new(
        _secret(), b"client-id", hashlib.sha256).hexdigest()[:32]
    headers = {"Accept": "application/json", "X-Plex-Client-Identifier": client_id,
               "X-Plex-Product": PRODUCT}
    if token:
        headers["X-Plex-Token"] = token
    return headers


def _send(method, url, **kwargs):
    """A request that never follows redirects, so a token stays with its host."""
    try:
        return method(url, timeout=TIMEOUT, allow_redirects=False, **kwargs)
    except requests.RequestException as exc:
        log.error("Plex sign-in request failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not reach Plex") from None


def _json(response):
    try:
        if response.status_code in (200, 201):
            return response.json()
    except ValueError:
        pass
    log.error("Plex sign-in: unexpected response (HTTP %s)", response.status_code)
    raise HTTPException(502, "Plex returned an unexpected response")


def machine_identifier():
    """Our server's ID, asked once and then cached."""
    url, token, _, _ = plex_config()
    with _machine_lock:
        if url not in _machine:
            body = _json(_send(requests.get, f"{url}/identity", headers=_headers(token)))
            try:
                _machine[url] = body["MediaContainer"]["machineIdentifier"]
            except (KeyError, TypeError):
                raise HTTPException(502, "Plex returned an unexpected response") from None
        return _machine[url]


def check_server_rejects_anonymous():
    """The library check means nothing if Plex lets this app in without a token."""
    url = plex_config()[0]
    status = _send(requests.get, f"{url}/library/sections",
                   headers={"Accept": "application/json"}).status_code
    if status == 200:
        log.warning(
            "SIGN-IN DISABLED: PLEX_URL accepted an unauthenticated request to /library/sections, "
            "so user library access cannot be verified. This is likely Plex's \"List of IP addresses "
            "and networks that are allowed without auth\" (Settings > Network) including this app's "
            "address. Remove it from that list.")
        raise HTTPException(503, "Sign-in is unavailable: the Plex server allows unauthenticated access")
    if status not in (401, 403):
        log.error("Plex sign-in: unexpected response (HTTP %s)", status)
        raise HTTPException(502, "Plex returned an unexpected response")


def startup():
    """Warm the cache and surface setup problems in the logs; never stop the app."""
    if not auth_required():
        log.warning("PLEX_AUTH_REQUIRED=false: anyone who can reach this app can use it")
        return
    try:
        _secret()
        machine_identifier()
        check_server_rejects_anonymous()
    except HTTPException as exc:
        log.warning("Plex sign-in is not ready: %s", exc.detail)


def _has_access(user_token):
    """Whether this account can open every library the store shows."""
    url, _, libraries, _ = plex_config()
    machine_id = machine_identifier()
    resources = _json(_send(requests.get, f"{PLEX_TV}/resources",
                            params={"includeHttps": 1}, headers=_headers(user_token)))
    # Player devices are listed too, many with no accessToken.
    server_token = next((
        r.get("accessToken") for r in resources
        if r.get("clientIdentifier") == machine_id and "server" in (r.get("provides") or "").split(",")
    ), None)
    if not server_token:
        return False
    response = _send(requests.get, f"{url}/library/sections",
                     headers={"Accept": "application/json", "X-Plex-Token": server_token})
    if response.status_code in (401, 403):
        return False
    sections = _json(response).get("MediaContainer", {}).get("Directory") or []
    titles = {str(s.get("title", "")).strip().casefold() for s in sections}
    return all(name.casefold() in titles for name in libraries)


@router.post("/login")
def login(request: Request, response: Response, popup: bool = False):
    if not auth_required():
        raise HTTPException(404, "Sign-in is turned off")
    headers = _headers()  # checks SESSION_SECRET
    check_server_rejects_anonymous()
    pin = _json(_send(requests.post, f"{PLEX_TV}/pins", data={"strong": "true"}, headers=headers))
    origin = request.headers.get("origin", "")
    if not origin.startswith(("http://", "https://")):
        scheme = "https" if _is_https(request) else "http"
        origin = f"{scheme}://{request.headers.get('host', '')}"
    query = {"plex_pin": pin["id"], **({"popup": 1} if popup else {})}
    auth_url = f"{PLEX_APP_AUTH}#?" + urlencode({
        "clientID": headers["X-Plex-Client-Identifier"],
        "code": pin["code"],
        "context[device][product]": PRODUCT,
        "forwardUrl": f"{origin}/?{urlencode(query)}",
    })
    # Ties the PIN to this browser: PIN ids are guessable.
    response.set_cookie(PIN_COOKIE, sign("pin", {"pin": pin["id"]}, PIN_SECONDS),
                        max_age=PIN_SECONDS, **_cookie_options(request, "/api/auth"))
    response.headers.update(NO_STORE)
    return {"pin_id": pin["id"], "auth_url": auth_url}


@router.get("/poll/{pin_id}")
def poll(pin_id: int, request: Request, response: Response):
    if not auth_required():
        raise HTTPException(404, "Sign-in is turned off")
    pending = _unsign("pin", request.cookies.get(PIN_COOKIE))
    if pending is None or pending["pin"] != pin_id:
        raise HTTPException(404, "No sign-in in progress. Please try again.")
    reply = _send(requests.get, f"{PLEX_TV}/pins/{pin_id}", headers=_headers())
    if reply.status_code == 404:
        raise HTTPException(404, "That sign-in expired. Please try again.")
    user_token = _json(reply).get("authToken")
    response.headers.update(NO_STORE)
    if not user_token:
        return {"authenticated": False}

    check_server_rejects_anonymous()
    pin_path = _cookie_options(request, "/api/auth")
    if not _has_access(user_token):
        log.info("Plex sign-in refused: no access to the configured library")
        refusal = JSONResponse({"detail": NOT_A_MEMBER}, status_code=403, headers=NO_STORE)
        refusal.delete_cookie(PIN_COOKIE, **pin_path)
        return refusal
    user = _json(_send(requests.get, f"{PLEX_TV}/user", headers=_headers(user_token)))
    username = user.get("username") or user.get("title") or "Member"
    session = sign("session", {"username": username, "thumb": user.get("thumb")}, SESSION_SECONDS)
    response.set_cookie(SESSION_COOKIE, session, max_age=SESSION_SECONDS,
                        **_cookie_options(request, "/"))
    response.delete_cookie(PIN_COOKIE, **pin_path)
    return {"authenticated": True, "username": username}


@router.get("/me")
def me(request: Request, response: Response):
    session = require_member(request)
    response.headers.update(NO_STORE)
    return {"authenticated": True, "username": session and session["username"]}


@router.post("/logout")
def logout(request: Request, response: Response):
    response.delete_cookie(SESSION_COOKIE, **_cookie_options(request, "/"))
    response.delete_cookie(PIN_COOKIE, **_cookie_options(request, "/api/auth"))
    response.headers.update(NO_STORE)
    return {"authenticated": False}
