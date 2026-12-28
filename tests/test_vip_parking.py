import json
import logging

import pytest
import requests

import main

KEY = "tautulli-key-456"


def row(user, hours, friendly=None):
    return {"user": user, "friendly_name": friendly or user, "total_duration": int(hours * 3600)}


class Reply:
    def __init__(self, status_code=200, body=None):
        self.status_code, self.body = status_code, body

    def json(self):
        if self.body is None:
            raise ValueError(f"not json {KEY}")
        return self.body


def success(rows):
    return Reply(200, {"response": {"result": "success", "message": None,
                                    "data": {"stat_id": "top_users", "rows": rows}}})


class Tautulli:
    def __init__(self):
        self.replies = [success([row("amy", 10), row("steve", 141.6, "Steve R")])]
        self.calls = []

    def get(self, url, **kwargs):
        self.calls.append((url, kwargs))
        reply = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        if isinstance(reply, Exception):
            raise reply
        return reply


@pytest.fixture
def tautulli(monkeypatch):
    monkeypatch.setenv("TAUTULLI_URL", "http://tautulli.test:8181/")
    monkeypatch.setenv("TAUTULLI_API_KEY", KEY)
    fake = Tautulli()
    monkeypatch.setattr(main.requests, "get", fake.get)
    return fake


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(main.time, "monotonic", lambda: now[0])
    return now


def assert_no_key(response, caplog):
    assert KEY not in response.text
    assert KEY not in str(response.headers)
    assert KEY not in caplog.text


@pytest.mark.parametrize("missing", ["TAUTULLI_URL", "TAUTULLI_API_KEY"])
def test_disabled(client, tautulli, monkeypatch, missing):
    monkeypatch.delenv(missing)
    assert client.get("/api/vip-parking").json() == {"enabled": False, "spots": []}
    assert tautulli.calls == []


def test_parses_and_ranks_by_duration(client, tautulli, caplog):
    response = client.get("/api/vip-parking")
    body = response.json()
    assert body["enabled"]
    assert [(s["rank"], s["display_name"], s["hours"]) for s in body["spots"]] == [
        (1, "Steve R", 142), (2, "amy", 10)]
    url, options = tautulli.calls[0]
    assert url == "http://tautulli.test:8181/api/v2"
    assert options["headers"] == {"X-Api-Key": KEY}
    assert "apikey" not in options["params"]
    assert options["params"]["stats_type"] == "duration"
    assert options["params"]["time_range"] == 30
    assert options["allow_redirects"] is False and options["timeout"]
    assert_no_key(response, caplog)


def test_at_most_six_and_idle_users_left_out(client, tautulli, monkeypatch):
    monkeypatch.setenv("TAUTULLI_TIME_RANGE", "7")
    tautulli.replies = [success([row(f"u{i}", i) for i in range(9)])]
    spots = client.get("/api/vip-parking").json()["spots"]
    assert [s["hours"] for s in spots] == [8, 7, 6, 5, 4, 3]
    assert tautulli.calls[0][1]["params"]["time_range"] == 7


def test_cached_for_thirty_minutes(client, tautulli, clock):
    first = client.get("/api/vip-parking").json()
    clock[0] += 30 * 60 - 1
    assert client.get("/api/vip-parking").json() == first
    assert len(tautulli.calls) == 1
    clock[0] += 2
    client.get("/api/vip-parking")
    assert len(tautulli.calls) == 2


@pytest.mark.parametrize("inline", [True, False])
def test_config_overrides_and_defaults(client, tautulli, monkeypatch, tmp_path, inline):
    text = json.dumps({"STEVE": {"name": "Big Steve", "vehicle": "pickup", "color": "#b22222"}})
    if not inline:
        path = tmp_path / "vip.json"
        path.write_text(text)
        text = str(path)
    monkeypatch.setenv("VIP_PARKING_CONFIG", text)
    steve, amy = client.get("/api/vip-parking").json()["spots"]
    assert (steve["display_name"], steve["vehicle"], steve["color"]) == ("Big Steve", "pickup", "#b22222")
    assert amy["vehicle"] in main.VEHICLES and amy["color"] in main.CAR_COLORS
    main._vip["expires"] = 0
    assert client.get("/api/vip-parking").json()["spots"][1] == amy  # same defaults next time


@pytest.mark.parametrize("config", [
    "{not json", "/no/such/file.json", "[1]",
    '{"steve": "pickup"}', '{"steve": {"vehicle": "tank", "color": "red", "name": 5}}',
])
def test_bad_config_falls_back(client, tautulli, monkeypatch, config):
    monkeypatch.setenv("VIP_PARKING_CONFIG", config)
    steve = client.get("/api/vip-parking").json()["spots"][0]
    assert steve["display_name"] == "Steve R"
    assert steve["vehicle"] in main.VEHICLES and steve["color"] in main.CAR_COLORS


def test_names_are_sanitized(client, tautulli):
    tautulli.replies = [success([row("bob@example.com", 3), row("x", 2, "A\x00" + "b" * 60)])]
    names = [s["display_name"] for s in client.get("/api/vip-parking").json()["spots"]]
    assert names == ["bob", "A" + "b" * 23]


@pytest.mark.parametrize("failure", [
    requests.Timeout(f"/api/v2?apikey={KEY}"),
    Reply(500),
    Reply(200, {"response": {"result": "error", "message": "broken", "data": {}}}),
])
def test_failure_is_an_empty_lot_then_retried(client, tautulli, clock, caplog, failure):
    good = tautulli.replies[0]
    tautulli.replies = [failure, good]
    response = client.get("/api/vip-parking")
    assert response.status_code == 200
    assert response.json() == {"enabled": True, "spots": []}
    assert_no_key(response, caplog)
    client.get("/api/vip-parking")
    assert len(tautulli.calls) == 1
    clock[0] += 61
    assert client.get("/api/vip-parking").json()["spots"]


def test_failure_keeps_last_good_list(client, tautulli, clock, caplog):
    first = client.get("/api/vip-parking").json()
    tautulli.replies = [requests.ConnectionError(KEY)]
    clock[0] += 31 * 60
    response = client.get("/api/vip-parking")
    assert response.json() == first
    assert_no_key(response, caplog)


@pytest.mark.parametrize("refusal", [
    Reply(401, {"response": {"result": "error", "message": "Parameter apikey is required"}}),
    Reply(400, {"response": {"result": "error", "message": "Parameter apikey is required"}}),
    Reply(401),
])
def test_old_tautulli_gets_query_parameter(client, tautulli, caplog, refusal):
    tautulli.replies = [refusal, tautulli.replies[0]]
    response = client.get("/api/vip-parking")
    assert response.json()["spots"]
    assert tautulli.calls[1][1]["params"]["apikey"] == KEY
    assert_no_key(response, caplog)


def test_wrong_key_tries_both_ways_only(client, tautulli, caplog):
    tautulli.replies = [Reply(401)]
    response = client.get("/api/vip-parking")
    assert response.json() == {"enabled": True, "spots": []}
    assert len(tautulli.calls) == 2
    assert_no_key(response, caplog)


@pytest.mark.parametrize("name", ["urllib3.connection", "urllib3.connectionpool"])
def test_urllib3_messages_with_the_key_are_dropped(caplog, name):
    caplog.set_level(logging.DEBUG)
    logging.getLogger(name).warning("GET %s", f"/api/v2?apikey={KEY}")
    logging.getLogger(name).warning("GET /photo")
    assert KEY not in caplog.text and "GET /photo" in caplog.text
