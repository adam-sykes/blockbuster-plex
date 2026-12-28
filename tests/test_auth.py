import logging
from urllib.parse import parse_qs, urlsplit

import pytest
import requests
from fastapi.testclient import TestClient

import auth
import main
from conftest import SECRET, TOKEN

USER_TOKEN, SERVER_TOKEN, CODE = "user-token-abc", "server-token-def", "pin-code-ghi"
PROTECTED = ["/api/movies", "/api/movies?refresh=true", "/api/vip-parking",
             "/api/atlas/0", "/api/poster/1", "/api/auth/me"]


class Reply:
    def __init__(self, status_code=200, body=None):
        self.status_code, self.body = status_code, body

    def json(self):
        return self.body


def resources(token=SERVER_TOKEN, server="machine-1"):
    return [
        {"clientIdentifier": "phone", "provides": "player", "accessToken": None},
        {"clientIdentifier": "tv", "provides": "client,player"},
        {"clientIdentifier": server, "provides": "server", "accessToken": token},
    ]


class Plex:
    """plex.tv and the local server. Tweak the attributes to change who is signing in."""

    def __init__(self):
        self.auth_token = USER_TOKEN
        self.resources = resources()
        self.sections = ["Films"]
        self.anonymous_status = 401
        self.server_token = SERVER_TOKEN
        self.user = {"username": "steve", "thumb": "https://plex.tv/users/x/avatar"}
        self.calls = []

    def post(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return Reply(201, {"id": 42, "code": CODE, "authToken": None})

    def get(self, url, **kwargs):
        self.calls.append((url, kwargs))
        token = kwargs["headers"].get("X-Plex-Token")
        if url == f"{auth.PLEX_TV}/pins/42":
            return Reply(200, {"id": 42, "authToken": self.auth_token})
        if url == f"{auth.PLEX_TV}/resources":
            return Reply(200, self.resources)
        if url == f"{auth.PLEX_TV}/user":
            return Reply(200, self.user)
        if url == "http://plex.test:32400/identity":
            return Reply(200, {"MediaContainer": {"machineIdentifier": "machine-1"}})
        assert url == "http://plex.test:32400/library/sections"
        if token is None:
            return Reply(self.anonymous_status)
        assert token == self.server_token
        return Reply(200, {"MediaContainer": {"Directory": [{"title": t} for t in self.sections]}})


@pytest.fixture
def tv(monkeypatch):
    fake = Plex()
    monkeypatch.setattr(auth.requests, "get", fake.get)
    monkeypatch.setattr(auth.requests, "post", fake.post)
    return fake


def sign_in(client, **headers):
    assert client.post("/api/auth/login", headers=headers).status_code == 200
    return client.get("/api/auth/poll/42", headers=headers)


def assert_no_secrets(response, caplog):
    seen = response.text + str(response.headers) + caplog.text
    for secret in (TOKEN, USER_TOKEN, SERVER_TOKEN, SECRET):
        assert secret not in seen
    assert CODE not in caplog.text


@pytest.mark.parametrize("path", PROTECTED)
def test_anonymous_is_401(anonymous, plex, path):
    assert anonymous.get(path).status_code == 401
    assert plex.connections == []


def test_every_data_route_is_guarded():
    public = {"/api/auth/login", "/api/auth/poll/{pin_id}", "/api/auth/me", "/api/auth/logout"}
    for route in main.app.routes:
        path = getattr(route, "path", "")
        if path.startswith("/api/") and path not in public:
            assert auth.require_member in [d.call for d in route.dependant.dependencies], path


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_api_docs_are_off(anonymous, path):
    assert anonymous.get(path).status_code == 404


def test_login_url(anonymous, tv, caplog):
    response = anonymous.post("/api/auth/login?popup=true", headers={"Origin": "http://store:8090"})
    body = response.json()
    assert body["pin_id"] == 42
    url = urlsplit(body["auth_url"])
    assert (url.netloc, url.path) == ("app.plex.tv", "/auth")
    query = parse_qs(url.fragment.lstrip("?"))
    assert query["code"] == [CODE]
    assert query["context[device][product]"] == ["Blockbuster Plex"]
    assert query["forwardUrl"] == ["http://store:8090/?plex_pin=42&popup=1"]
    pins = next(kwargs for url, kwargs in tv.calls if url.endswith("/pins"))
    assert pins["data"] == {"strong": "true"}
    assert pins["headers"]["X-Plex-Product"] == "Blockbuster Plex"
    assert query["clientID"] == [pins["headers"]["X-Plex-Client-Identifier"]]
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "secure" not in cookie
    assert_no_secrets(response, caplog)


def test_configured_client_id(anonymous, tv, monkeypatch):
    monkeypatch.setenv("PLEX_CLIENT_ID", "my-store")
    assert "clientID=my-store" in anonymous.post("/api/auth/login").json()["auth_url"]


def test_waiting_for_the_user(anonymous, tv):
    tv.auth_token = None
    assert sign_in(anonymous).json() == {"authenticated": False}
    assert anonymous.get("/api/movies").status_code == 401


@pytest.mark.parametrize("token", [TOKEN, SERVER_TOKEN], ids=["owner", "shared-user"])
def test_member_gets_in(anonymous, tv, plex, caplog, token):
    caplog.set_level(logging.DEBUG)
    tv.server_token = token  # the owner's server token is the configured one
    tv.resources = resources(token)
    response = sign_in(anonymous)
    assert response.json() == {"authenticated": True, "username": "steve"}
    assert anonymous.get("/api/auth/me").json() == {"authenticated": True, "username": "steve"}
    assert anonymous.get("/api/movies").status_code == 200
    for url, kwargs in tv.calls:
        assert kwargs["allow_redirects"] is False and kwargs["timeout"]
        assert USER_TOKEN not in url and token not in url
    assert_no_secrets(response, caplog)


@pytest.mark.parametrize("listing", [
    resources(server="someone-elses"), resources(token=None), [],
])
def test_no_access_to_server_is_403(anonymous, tv, caplog, listing):
    tv.resources = listing
    response = sign_in(anonymous)
    assert response.status_code == 403
    assert response.json()["detail"].startswith("Membership not found")
    assert anonymous.get("/api/movies").status_code == 401
    assert_no_secrets(response, caplog)


@pytest.mark.parametrize("libraries, sections", [
    ("Films", []), ("Films", ["TV Shows"]), ("Films,4k Films", ["Films"]),
])
def test_no_access_to_library_is_403(anonymous, tv, monkeypatch, libraries, sections):
    monkeypatch.setenv("PLEX_LIBRARY", libraries)
    tv.sections = sections
    assert sign_in(anonymous).status_code == 403
    assert anonymous.get("/api/movies").status_code == 401


def test_all_libraries_ignoring_case(anonymous, tv, monkeypatch):
    monkeypatch.setenv("PLEX_LIBRARY", "films,4K Films")
    tv.sections = ["Films", "4k Films", "TV"]
    assert sign_in(anonymous).status_code == 200


def test_pin_is_bound_to_the_browser(anonymous, tv):
    anonymous.post("/api/auth/login")
    stranger = TestClient(main.app)
    assert stranger.get("/api/auth/poll/42").status_code == 404
    assert anonymous.get("/api/auth/poll/43").status_code == 404
    assert not any("/pins/" in url for url, _ in tv.calls)


@pytest.mark.parametrize("value", [b"", b"rubbish", b"a.b", b"\xe9.\xe9"])
def test_bad_cookie_is_401(anonymous, value):
    cookie = [(b"cookie", auth.SESSION_COOKIE.encode() + b"=" + value)]
    assert anonymous.get("/api/movies", headers=cookie).status_code == 401


@pytest.mark.parametrize("make", [
    lambda: auth.sign("session", {"username": "amy"}, -1),  # expired
    lambda: auth.sign("pin", {"username": "amy"}, 60),  # signed for another purpose
    lambda: auth.sign("session", {"username": "amy"}, 60)[:-2] + "xx",  # altered signature
    lambda: "x" + auth.sign("session", {"username": "amy"}, 60),  # altered data
])
def test_tampered_or_expired_session_is_401(anonymous, make):
    anonymous.cookies.set(auth.SESSION_COOKIE, make())
    for path in PROTECTED:
        assert anonymous.get(path).status_code == 401


def test_changing_the_secret_signs_everyone_out(client, monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "another-secret-0123456789-abcdefgh")
    assert client.get("/api/auth/me").status_code == 401


def test_logout(anonymous, tv):
    sign_in(anonymous)
    assert anonymous.post("/api/auth/logout").status_code == 200
    assert anonymous.get("/api/auth/me").status_code == 401
    assert anonymous.get("/api/movies").status_code == 401


@pytest.mark.parametrize("base, headers, secure", [
    ("http://localhost:8090", {}, False),
    ("https://store.test", {}, True),
    ("http://store.test", {"X-Forwarded-Proto": "https"}, True),
    ("http://store.test", {"X-Forwarded-Proto": "HTTPS, http"}, True),
])
def test_secure_flag(tv, base, headers, secure):
    browser = TestClient(main.app, base_url=base)
    login = browser.post("/api/auth/login", headers=headers)
    assert ("secure" in login.headers["set-cookie"].lower()) is secure
    # Sent by hand: the test client withholds Secure cookies from http URLs, unlike a proxy.
    pending = login.headers["set-cookie"].split(";")[0]
    poll = browser.get("/api/auth/poll/42", headers={**headers, "Cookie": pending})
    session = next(c for c in poll.headers.get_list("set-cookie")
                   if c.startswith(auth.SESSION_COOKIE)).lower()
    assert ("secure" in session) is secure
    assert "httponly" in session and "samesite=lax" in session


@pytest.mark.parametrize("secret", ["", "too-short"])
def test_missing_secret_fails_closed(client, anonymous, tv, plex, monkeypatch, secret):
    monkeypatch.setenv("SESSION_SECRET", secret)
    for browser in (client, anonymous):
        for path in PROTECTED:
            assert browser.get(path).status_code == 503
    assert anonymous.post("/api/auth/login").status_code == 503
    assert plex.connections == [] and tv.calls == []


@pytest.mark.parametrize("value", ["", "true", "0", "no", "flase"])
def test_only_false_turns_sign_in_off(anonymous, monkeypatch, value):
    monkeypatch.setenv("PLEX_AUTH_REQUIRED", value)
    assert anonymous.get("/api/movies").status_code == 401


def test_sign_in_off(anonymous, plex, monkeypatch):
    monkeypatch.setenv("PLEX_AUTH_REQUIRED", "False")
    monkeypatch.delenv("SESSION_SECRET")
    assert anonymous.get("/api/movies").status_code == 200
    assert anonymous.get("/api/auth/me").json() == {"authenticated": True, "username": None}


def test_server_open_without_auth_refuses_sign_in(anonymous, tv, caplog):
    tv.anonymous_status = 200
    response = anonymous.post("/api/auth/login")
    assert response.status_code == 503
    assert "PLEX_URL accepted an unauthenticated request" in caplog.text
    assert "allowed without auth" in caplog.text
    assert not any(url.endswith("/pins") for url, _ in tv.calls)


def test_server_opened_mid_sign_in_grants_nothing(anonymous, tv):
    anonymous.post("/api/auth/login")
    tv.anonymous_status = 200
    assert anonymous.get("/api/auth/poll/42").status_code == 503
    assert anonymous.get("/api/movies").status_code == 401


def test_startup_caches_machine_id_and_warns(tv, caplog):
    tv.anonymous_status = 200
    with TestClient(main.app):
        pass
    assert "PLEX_URL accepted an unauthenticated request" in caplog.text
    assert auth.machine_identifier() == "machine-1"
    assert sum(url.endswith("/identity") for url, _ in tv.calls) == 1


def test_startup_survives_plex_being_down(monkeypatch, caplog):
    def down(url, **kwargs):
        raise requests.ConnectionError(f"failed with {TOKEN}")

    monkeypatch.setattr(auth.requests, "get", down)
    with TestClient(main.app) as browser:
        assert browser.get("/").status_code == 200
    assert "not ready" in caplog.text and TOKEN not in caplog.text
