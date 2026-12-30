"""The kept state (ADR 0013, spec 40): the page's own memory, kept in the
backend's SQLite by key, whole, and read back with no IB."""

import asyncio
import json
import sqlite3
import time

from conftest import warnings

from src import kept_state
from src.kept_state import BACKEND_KEYS, KEPT_STATE_KEYS, MAX_KEPT_STATE_BYTES
from src.store import Store


def put(client, key, value, **rest):
    return client.put(f"/api/kept-state/{key}", json={"value": value, **rest})


def test_a_value_kept_is_read_back_and_kept_again_it_is_replaced_whole(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/kept-state").json() == {}
        assert put(client, "layout", {"version": 1, "charts": [1, 2]}).status_code == 204
        assert client.get("/api/kept-state").json() == {"layout": {"version": 1, "charts": [1, 2]}}
        put(client, "layout", {"version": 2})
        assert client.get("/api/kept-state").json() == {"layout": {"version": 2}}


def test_values_of_any_json_type_are_kept_as_they_are(serve, ports):
    with serve(ports.free()) as client:
        put(client, "theme", "dark")
        put(client, "recents", ["SPY", "QQQ"])
        put(client, "interval", None)
        assert client.get("/api/kept-state").json() == {
            "theme": "dark",
            "recents": ["SPY", "QQQ"],
            "interval": None,
        }


def test_a_key_is_forgotten_and_one_that_isnt_kept_too(serve, ports):
    with serve(ports.free()) as client:
        put(client, "theme", "dark")
        put(client, "layout", {})
        assert client.delete("/api/kept-state/theme").status_code == 204
        assert client.get("/api/kept-state").json() == {"layout": {}}
        assert client.delete("/api/kept-state/theme").status_code == 204


def test_an_unknown_key_is_a_404_and_nothing_is_kept(serve, ports):
    with serve(ports.free()) as client:
        assert put(client, "nonsense", 1).status_code == 404
        assert client.delete("/api/kept-state/nonsense").status_code == 404
        assert client.get("/api/kept-state").json() == {}


def test_every_key_of_the_spec_is_accepted(serve, ports):
    assert len(KEPT_STATE_KEYS) == 24
    pages = KEPT_STATE_KEYS - BACKEND_KEYS
    with serve(ports.free()) as client:
        for key in pages:
            value = {"version": 1, "overrides": {}} if key == "settings" else 1
            assert put(client, key, value).status_code == 204
        assert set(client.get("/api/kept-state").json()) == pages
        # The brake's rules in force are the backend's own (spec 80)
        assert put(client, "brake", {}).status_code == 404
        assert client.delete("/api/kept-state/brake").status_code == 404


def test_a_value_over_the_cap_is_a_413_and_the_old_one_stays(serve, ports):
    with serve(ports.free()) as client:
        put(client, "recents", ["SPY"])
        big = put(client, "recents", "x" * MAX_KEPT_STATE_BYTES)
        assert big.status_code == 413
        assert client.get("/api/kept-state").json() == {"recents": ["SPY"]}


def test_a_body_without_a_value_is_refused(serve, ports):
    with serve(ports.free()) as client:
        assert client.put("/api/kept-state/theme", json={}).status_code == 422


def test_it_works_with_ib_down_and_survives_a_restart(serve, ports, db_path):
    with serve(ports.free()) as client:  # no port answers: IB is down
        assert put(client, "theme", "dark", client_id="a").status_code == 204
    with serve(ports.free()) as client:
        assert client.get("/api/kept-state").json() == {"theme": "dark"}


def test_the_table_is_added_to_an_existing_database(tmp_path):
    path = tmp_path / "tradegamma.sqlite"
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE watchlist (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL)")
        db.execute("INSERT INTO watchlist VALUES ('SPY', 0)")
    store = Store(path)

    asyncio.run(store.save_kept_state("theme", "dark"))

    assert asyncio.run(store.kept_state()) == {"theme": "dark"}
    assert asyncio.run(store.watchlist()) == ["SPY"]


def kept_messages(ws, count):
    """The next count kept_state messages heard, whatever else comes between,
    without the frontend's version each one carries."""
    found = []
    for _ in range(50):
        message = ws.receive_json()
        if message["type"] == "kept_state":
            assert message.pop("frontend")
            found.append(message)
            if len(found) == count:
                return found
    raise AssertionError(f"only {found} heard")


def test_a_write_reaches_every_client_but_the_one_that_made_it(serve, ports):
    with (
        serve(ports.free()) as client,
        client.websocket_connect("/ws?client_id=a") as a,
        client.websocket_connect("/ws?client_id=b") as b,
    ):
        put(client, "theme", "dark", client_id="a")
        put(client, "interval", "5m", client_id="other")

        # b hears both; a only the second, its own never came back
        assert kept_messages(b, 2) == [
            {"type": "kept_state", "key": "theme", "value": "dark"},
            {"type": "kept_state", "key": "interval", "value": "5m"},
        ]
        assert kept_messages(a, 1) == [{"type": "kept_state", "key": "interval", "value": "5m"}]


def test_a_message_carries_the_frontends_version_the_page_asks_for(serve, ports):
    with serve(ports.free()) as client, client.websocket_connect("/ws") as ws:
        version = client.get("/api/frontend-version").json()["version"]
        put(client, "theme", "dark")

        message = ws.receive_json()
        while message["type"] != "kept_state":
            message = ws.receive_json()
        assert message["frontend"] == version


def test_a_write_with_no_client_id_reaches_every_client(serve, ports):
    with (
        serve(ports.free()) as client,
        client.websocket_connect("/ws?client_id=a") as a,
        client.websocket_connect("/ws") as anonymous,
    ):
        put(client, "layout", {"version": 1})

        expected = [{"type": "kept_state", "key": "layout", "value": {"version": 1}}]
        assert kept_messages(a, 1) == expected
        assert kept_messages(anonymous, 1) == expected


def test_forgetting_a_key_tells_the_others_it_is_gone(serve, ports):
    with (
        serve(ports.free()) as client,
        client.websocket_connect("/ws?client_id=a") as a,
        client.websocket_connect("/ws?client_id=b") as b,
    ):
        put(client, "theme", "dark", client_id="a")
        client.delete("/api/kept-state/theme", params={"client_id": "a"})
        put(client, "interval", "5m", client_id="other")

        assert [m["value"] for m in kept_messages(b, 3)] == ["dark", None, "5m"]
        assert [m["value"] for m in kept_messages(a, 1)] == ["5m"]


def test_a_refused_write_tells_no_one(serve, ports):
    with serve(ports.free()) as client, client.websocket_connect("/ws?client_id=a") as a:
        put(client, "nonsense", 1, client_id="x")
        put(client, "theme", "dark", client_id="x")

        assert [m["key"] for m in kept_messages(a, 1)] == ["theme"]


def backup_of(db_path):
    return db_path.with_name("kept-state.json")


def test_the_state_is_written_to_a_json_file_next_to_the_database(serve, ports, db_path):
    with serve(ports.free()) as client:
        put(client, "theme", "dark")
        put(client, "layout", {"version": 1})
    # Written at the clean shutdown, if the writes hadn't paused yet

    assert json.loads(backup_of(db_path).read_text()) == {
        "layout": {"version": 1},
        "theme": "dark",
    }


def test_the_file_is_written_once_the_writes_pause(serve, ports, db_path, monkeypatch):
    monkeypatch.setattr(kept_state, "BACKUP_DELAY_SECONDS", 0.05)
    with serve(ports.free()) as client:
        put(client, "theme", "dark")
        for _ in range(100):
            if backup_of(db_path).exists():
                break
            time.sleep(0.02)
        assert json.loads(backup_of(db_path).read_text()) == {"theme": "dark"}


def test_forgetting_the_last_key_empties_the_file_too(serve, ports, db_path):
    with serve(ports.free()) as client:
        put(client, "theme", "dark")
        client.delete("/api/kept-state/theme")

    assert json.loads(backup_of(db_path).read_text()) == {}


def test_the_state_comes_back_after_the_database_is_deleted(serve, ports, db_path):
    with serve(ports.free()) as client:
        put(client, "theme", "dark")
        put(client, "recents", ["SPY"])
    for suffix in ("", "-wal", "-shm"):
        db_path.with_name(db_path.name + suffix).unlink(missing_ok=True)

    with serve(ports.free()) as client:
        assert client.get("/api/kept-state").json() == {"theme": "dark", "recents": ["SPY"]}


def test_a_table_with_state_is_not_overwritten_by_the_file(serve, ports, db_path):
    backup_of(db_path).parent.mkdir(parents=True, exist_ok=True)
    backup_of(db_path).write_text('{"theme": "light", "layout": {}}')
    with serve(ports.free()) as client:
        # restored, as the table was empty
        assert client.get("/api/kept-state").json() == {"theme": "light", "layout": {}}
        put(client, "theme", "dark")
    backup_of(db_path).write_text('{"theme": "light"}')

    with serve(ports.free()) as client:
        assert client.get("/api/kept-state").json()["theme"] == "dark"


def test_a_corrupt_file_is_ignored_with_a_warning_and_the_backend_starts(
    serve, ports, db_path, caplog
):
    backup_of(db_path).parent.mkdir(parents=True, exist_ok=True)
    backup_of(db_path).write_text("{not json")
    with serve(ports.free()) as client:
        assert client.get("/api/kept-state").json() == {}
        assert client.get("/api/health").status_code == 200

    assert any("unreadable" in w for w in warnings(caplog))


def test_only_known_keys_are_restored(serve, ports, db_path):
    backup_of(db_path).parent.mkdir(parents=True, exist_ok=True)
    backup_of(db_path).write_text('{"theme": "dark", "nonsense": 1}')
    with serve(ports.free()) as client:
        assert client.get("/api/kept-state").json() == {"theme": "dark"}
