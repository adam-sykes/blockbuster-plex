"""/ws/store: who gets in, what they see of each other, and how they leave."""

import asyncio
import json
import math
import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import auth
import main
import presence


@pytest.fixture(autouse=True)
def empty_room(monkeypatch):
    monkeypatch.setattr(presence, "_room", {})
    monkeypatch.setattr(presence, "_ticker", None)
    monkeypatch.setattr(auth, "startup", lambda: None)  # no Plex to warm up against


@pytest.fixture
def client():
    with TestClient(main.app) as client:  # one event loop for every socket
        yield client


def cookie(username="amy", lifetime=3600):
    session = auth.sign("session", {"username": username}, lifetime)
    return {"cookie": f"{auth.SESSION_COOKIE}={session}"}


def connect(client, username="amy", **headers):
    return client.websocket_connect("/ws/store", headers={**cookie(username), **headers})


def closed_with(socket):
    with pytest.raises(WebSocketDisconnect) as closed:
        socket.receive_json()
    return closed.value.code


def move(socket, x=1.0, z=2.0, yaw=0.5):
    socket.send_text(json.dumps({"type": "move", "x": x, "z": z, "yaw": yaw}))


def receive_past_state(socket):
    message = socket.receive_json()
    while message["type"] == "state":
        message = socket.receive_json()
    return message


def wait_until(condition):
    deadline = time.monotonic() + 2
    while not condition():
        assert time.monotonic() < deadline
        time.sleep(0.01)


@pytest.mark.parametrize("headers", [
    lambda: {},
    lambda: {"cookie": "bb_session=nonsense"},
    lambda: {"cookie": "bb_session=e30=.forged"},
    lambda: cookie(lifetime=-10),
], ids=["no cookie", "garbage", "forged", "expired"])
def test_rejects_without_a_valid_session(client, headers):
    with client.websocket_connect("/ws/store", headers=headers()) as socket:
        assert closed_with(socket) == 4401
    assert presence._room == {}


def test_rejects_when_the_secret_is_missing(client, monkeypatch):
    headers = cookie()
    monkeypatch.delenv("SESSION_SECRET")
    with client.websocket_connect("/ws/store", headers=headers) as socket:
        assert closed_with(socket) == 1011
    assert presence._room == {}


def test_member_joins_under_their_plex_username(client):
    with connect(client, "amy.pond@example.com") as amy:
        welcome = amy.receive_json()
        assert welcome["type"] == "welcome" and welcome["shoppers"] == []
        assert presence._room[welcome["id"]].name == "amy.pond"  # no email domain


def test_guest_name_when_sign_in_is_off(client, monkeypatch):
    monkeypatch.setenv("PLEX_AUTH_REQUIRED", "false")
    with client.websocket_connect("/ws/store") as guest:
        name = presence._room[guest.receive_json()["id"]].name
        assert name.startswith("Guest-") and len(name) == 10


def test_join_move_leave(client):
    with connect(client, "amy") as amy:
        amy_id = amy.receive_json()["id"]
        move(amy, 1, 2, 0.5)
        wait_until(lambda: presence._room[amy_id].x == 1)
        with connect(client, "rory") as rory:
            welcome = rory.receive_json()
            assert welcome["shoppers"] == [{"id": amy_id, "name": "amy", "x": 1, "z": 2, "yaw": 0.5}]
            assert receive_past_state(amy) == {"type": "join", "shopper": {
                "id": welcome["id"], "name": "rory", "x": None, "z": None, "yaw": None}}
            move(rory, -3, -4, 1.5)
            moved = []
            while not moved:  # her own first move may be batched with his, or come first
                state = amy.receive_json()
                assert state["type"] == "state"
                moved = [s for s in state["shoppers"] if s["id"] == welcome["id"]]
            assert moved == [{"id": welcome["id"], "x": -3, "z": -4, "yaw": 1.5}]
        assert receive_past_state(amy) == {"type": "leave", "id": welcome["id"]}
        assert list(presence._room) == [amy_id]
    wait_until(lambda: not presence._room)
    assert presence._ticker is None


def test_same_account_on_two_devices(client):
    with connect(client) as first, connect(client) as second:
        assert first.receive_json()["id"] != second.receive_json()["id"]
        assert len(presence._room) == 2


def test_coordinates_are_clamped_and_yaw_wrapped(client):
    with connect(client) as amy:
        shopper = presence._room[amy.receive_json()["id"]]
        move(amy, 1e9, -1e9, 3 * math.pi + 0.1)
        wait_until(lambda: shopper.x is not None)
        assert (shopper.x, shopper.z) == (presence.X_LIMIT, presence.Z_MIN)
        assert shopper.yaw == pytest.approx(-math.pi + 0.1)


@pytest.mark.parametrize("bad", [
    "NaN", "Infinity", "-Infinity", "1e999", "true", "false", '"1"', "null", "[1]",
    "1" + "0" * 400,
], ids=["nan", "inf", "-inf", "overflow", "true", "false", "string", "null", "list", "huge int"])
@pytest.mark.parametrize("field", ["x", "z", "yaw"])
def test_non_finite_and_non_numbers_are_ignored(client, field, bad):
    values = {"x": "1", "z": "2", "yaw": "0", field: bad}
    with connect(client) as amy:
        shopper = presence._room[amy.receive_json()["id"]]
        amy.send_text('{"type":"move",%s}' % ",".join(f'"{k}":{v}' for k, v in values.items()))
        move(amy, 5, 6, 0)  # handled after the bad one
        wait_until(lambda: shopper.x == 5)
        assert (shopper.z, shopper.yaw) == (6, 0)


def test_junk_does_not_disconnect(client):
    with connect(client) as amy:
        shopper = presence._room[amy.receive_json()["id"]]
        for junk in ["", "{", "[]", "5", '{"type":"other"}', "[" * 1000, "x" * 5000]:
            amy.send_text(junk)
        amy.send_bytes(b"\x00\x01")
        move(amy, 7)
        wait_until(lambda: shopper.x == 7)


def test_excess_messages_are_dropped_then_a_flood_disconnects(client):
    with connect(client) as amy:
        shopper = presence._room[amy.receive_json()["id"]]
        for n in range(presence.BURST + 20):
            move(amy, n)
        wait_until(lambda: shopper.x is not None and shopper.x >= presence.BURST - 1)
        time.sleep(0.05)
        assert shopper.x < presence.BURST + 10
        for n in range(presence.MAX_DROPPED + 50):
            move(amy, n)
        message = amy.receive()
        while message["type"] != "websocket.close":
            message = amy.receive()
        assert message["code"] == 1008
    wait_until(lambda: not presence._room)


def test_room_cap(client, monkeypatch):
    monkeypatch.setattr(presence, "MAX_SHOPPERS", 2)
    with connect(client, "a") as a, connect(client, "b") as b:
        a.receive_json(), b.receive_json()
        with connect(client, "c") as c:
            assert closed_with(c) == 4429
        assert len(presence._room) == 2


def test_per_account_cap(client):
    sockets = [connect(client) for _ in range(presence.MAX_PER_USER)]
    for socket in sockets:
        socket.__enter__().receive_json()
    with connect(client) as extra:
        assert closed_with(extra) == 4429
    with connect(client, "rory") as rory:
        assert rory.receive_json()["type"] == "welcome"
    for socket in sockets:
        socket.__exit__(None, None, None)
    wait_until(lambda: not presence._room)


@pytest.mark.parametrize("headers", [
    {"origin": "http://localhost:8090", "host": "localhost:8090"},
    {"origin": "http://127.0.0.1:8090", "host": "127.0.0.1:8090"},
    {"origin": "http://[::1]:8090", "host": "[::1]:8090"},
    {"origin": "https://store.example.com", "host": "store.example.com"},
    {"origin": "https://store.example.com", "host": "store.example.com:443"},
    {"origin": "https://store.example.com", "host": "app:8000",
     "x-forwarded-host": "store.example.com, inner.proxy"},
    {"origin": "https://store.example.com:8443", "host": "app:8000",
     "x-forwarded-host": "store.example.com:8443"},
])
def test_own_origin_is_accepted(client, headers):
    with connect(client, **headers) as socket:
        assert socket.receive_json()["type"] == "welcome"


@pytest.mark.parametrize("headers", [
    {"origin": "https://evil.example", "host": "store.example.com"},
    {"origin": "http://localhost:8091", "host": "localhost:8090"},
    {"origin": "http://localhost:8090", "host": "127.0.0.1:8090"},
    {"origin": "https://store.example.com", "host": "app:8000",
     "x-forwarded-host": "other.example, store.example.com"},
    {"origin": "null", "host": "localhost:8090"},
    {"origin": "http://localhost:notaport", "host": "localhost:8090"},
    {"origin": "http://[bad", "host": "localhost:8090"},
])
def test_foreign_origin_is_refused(client, headers):
    with connect(client, **headers) as socket:
        assert closed_with(socket) == 4403
    assert presence._room == {}


def test_session_expiry_closes_an_open_socket(client):
    with client.websocket_connect("/ws/store", headers=cookie(lifetime=2)) as socket:
        socket.receive_json()
        assert closed_with(socket) == 4401
    wait_until(lambda: not presence._room)


def test_a_stalled_client_is_dropped_without_holding_up_others(client, monkeypatch):
    real = presence._write

    async def write(websocket, queue):
        if "stall" in websocket.headers:
            await asyncio.sleep(3600)
        await real(websocket, queue)

    monkeypatch.setattr(presence, "_write", write)
    monkeypatch.setattr(presence, "QUEUE_SIZE", 3)
    with connect(client, "slow", stall="1"), connect(client, "amy") as amy:
        amy.receive_json()
        for n in range(3):  # joins and leaves pile up in the stalled queue
            with connect(client, f"guest{n}") as other:
                other.receive_json()
        wait_until(lambda: [s.name for s in presence._room.values()] == ["amy"])
