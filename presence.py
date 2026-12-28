"""Live shoppers: who is in the store right now, and where they are standing.

The room lives in this process's memory, so run a single worker. Each socket has
its own send queue and writer task, so a stalled client never delays the others.
"""

import asyncio
import json
import math
import secrets
import time
from contextlib import suppress
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, WebSocket

import auth

MAX_SHOPPERS = 32
MAX_PER_USER = 4  # sockets per signed-in account; guests are only bound by the room
# Generous limits: only the browser knows the room's size, which grows with the library.
X_LIMIT, Z_MIN, Z_MAX = 500.0, -1000.0, 100.0
TICK = 0.1  # seconds between state broadcasts
RATE, BURST = 20, 30  # messages per second per socket
MAX_DROPPED = 200  # this many over the limit without a pause is a flood
MAX_MESSAGE = 1024  # characters
QUEUE_SIZE = 64
CLOSE_TIMEOUT = 1

SIGNED_OUT, FOREIGN_ORIGIN, ROOM_FULL = 4401, 4403, 4429

router = APIRouter()
display_name = str  # set by main, to tidy usernames before others see them
_room = {}  # client_id -> Shopper
_ticker = None


class Shopper:
    def __init__(self, user, name):
        self.id = secrets.token_hex(8)
        self.user, self.name = user, name
        self.x = self.z = self.yaw = None  # until the first move
        self.moved = False
        self.queue = asyncio.Queue(QUEUE_SIZE)
        self.writer = None

    def public(self):
        return {"id": self.id, "name": self.name, "x": self.x, "z": self.z, "yaw": self.yaw}

    def send(self, text):
        try:
            self.queue.put_nowait(text)
        except asyncio.QueueFull:
            self.writer.cancel()  # too far behind: the handler cleans up


def _encode(kind, **fields):
    return json.dumps({"type": kind, **fields}, separators=(",", ":"), allow_nan=False)


def _broadcast(text, skip=None):
    for shopper in list(_room.values()):
        if shopper is not skip:
            shopper.send(text)


async def _tick():
    while _room:
        await asyncio.sleep(TICK)
        moved = [s for s in _room.values() if s.moved]
        if not moved:
            continue
        for shopper in moved:
            shopper.moved = False
        _broadcast(_encode("state", shoppers=[
            {"id": s.id, "x": s.x, "z": s.z, "yaw": s.yaw} for s in moved]))


def _endpoint(netloc, scheme):
    """(host, port) with the scheme's default port filled in, or None if malformed."""
    try:
        parts = urlsplit(f"//{netloc.strip()}")
        port = parts.port or (443 if scheme == "https" else 80)
    except ValueError:
        return None
    return (parts.hostname, port) if parts.hostname else None


def _same_origin(headers):
    """Browsers always send Origin, and pages cannot forge it or the Host headers."""
    origin = headers.get("origin")
    if origin is None:  # not a browser, so there are no ambient cookies to abuse
        return True
    try:
        parts = urlsplit(origin)
    except ValueError:
        return False
    wanted = _endpoint(parts.netloc, parts.scheme)
    hosts = (headers.get("host", ""), headers.get("x-forwarded-host", "").split(",")[0])
    return wanted is not None and any(_endpoint(host, parts.scheme) == wanted for host in hosts)


def _number(value):
    """A finite float, or None. bool is an int to Python, but not a coordinate."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        return float(value) if math.isfinite(value) else None
    except OverflowError:  # an integer too big for a float
        return None


def _move(shopper, text):
    """Apply one client message; anything malformed is ignored."""
    if text is None or len(text) > MAX_MESSAGE:
        return
    try:
        message = json.loads(text)
    except (ValueError, RecursionError):
        return
    if not isinstance(message, dict) or message.get("type") != "move":
        return
    x, z, yaw = (_number(message.get(key)) for key in ("x", "z", "yaw"))
    if x is None or z is None or yaw is None:
        return
    pose = (max(-X_LIMIT, min(X_LIMIT, x)), max(Z_MIN, min(Z_MAX, z)), math.remainder(yaw, math.tau))
    if pose != (shopper.x, shopper.z, shopper.yaw):
        shopper.x, shopper.z, shopper.yaw = pose
        shopper.moved = True


async def _read(websocket, shopper, expires):
    """Take messages until the client goes; returns the code to close with."""
    tokens, dropped, last = BURST, 0, time.monotonic()
    while True:
        try:
            timeout = None if expires is None else max(0, expires - time.time())
            message = await asyncio.wait_for(websocket.receive(), timeout)
        except TimeoutError:
            return SIGNED_OUT
        if message["type"] == "websocket.disconnect":
            return 1000
        now = time.monotonic()
        tokens, last = min(BURST, tokens + (now - last) * RATE), now
        if tokens >= BURST:
            dropped = 0
        if tokens < 1:
            dropped += 1
            if dropped > MAX_DROPPED:
                return 1008
            continue
        tokens -= 1
        _move(shopper, message.get("text"))


async def _write(websocket, queue):
    while True:
        await websocket.send_text(await queue.get())


async def _close(websocket, code):
    with suppress(Exception):  # it may already be gone
        await asyncio.wait_for(websocket.close(code), CLOSE_TIMEOUT)


@router.websocket("/ws/store")
async def store_socket(websocket: WebSocket):
    global _ticker
    # Accepted before any refusal: a browser only sees the close code of an open socket.
    await websocket.accept()
    if not _same_origin(websocket.headers):
        return await _close(websocket, FOREIGN_ORIGIN)
    try:
        session = auth.require_member(websocket)  # only reads the cookies
    except HTTPException as exc:
        return await _close(websocket, SIGNED_OUT if exc.status_code == 401 else 1011)

    user = session and session["username"]
    # No await from here to joining the room, so the limits cannot be raced.
    if len(_room) >= MAX_SHOPPERS or (
            user and sum(s.user == user for s in _room.values()) >= MAX_PER_USER):
        return await _close(websocket, ROOM_FULL)
    name = display_name(user) if user else f"Guest-{secrets.token_hex(2).upper()}"
    shopper = Shopper(user, name)
    shopper.writer = asyncio.create_task(_write(websocket, shopper.queue))
    shopper.send(_encode("welcome", id=shopper.id, shoppers=[s.public() for s in _room.values()]))
    _room[shopper.id] = shopper
    _broadcast(_encode("join", shopper=shopper.public()), skip=shopper)
    if _ticker is None or _ticker.done():
        _ticker = asyncio.create_task(_tick())

    reader = asyncio.create_task(_read(websocket, shopper, session and session["exp"]))
    try:
        await asyncio.wait({reader, shopper.writer}, return_when=asyncio.FIRST_COMPLETED)
    finally:
        del _room[shopper.id]
        _broadcast(_encode("leave", id=shopper.id))
        if not _room:
            _ticker.cancel()
            _ticker = None
        # 1013, try again later: the writer stopped, so this client fell behind or broke.
        code = reader.result() if reader.done() and not reader.exception() else 1013
        tasks = (reader, shopper.writer)
        for task in tasks:
            task.cancel()
        # Not gather(): it can turn a cancel of this handler into one its canceller
        # does not recognise.
        await asyncio.wait(tasks)
        for task in tasks:
            if not task.cancelled():
                task.exception()  # a broken socket is expected; do not log it as unretrieved
        await _close(websocket, code)
