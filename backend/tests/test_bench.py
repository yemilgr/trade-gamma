"""The test bench's data and results (spec 70): what was recorded, asking IB
nothing, and each run in tables of its own."""

import asyncio
import json
import sqlite3
from datetime import datetime

from src.companion import Window
from src.models import ET
from src.store import Store
from test_companion import (
    BRIEFING,
    FakeEngine,
    app,  # noqa: F401  (fixture)
    sent,
    wake,
)
from test_companion_calls import calls
from test_companion_setups import E2, SETUP, judged, verdict


def candle_at(at: str, close: float = 1, **marks) -> dict:
    time = int(datetime.fromisoformat(at).replace(tzinfo=ET).timestamp())
    return {"time": time, "open": 1, "high": 2, "low": 0.5, "close": close, "volume": 10} | marks


def seed(db_path):
    store = Store(db_path)
    through = datetime(2026, 9, 2, 16, tzinfo=ET)

    async def save():
        await store.save_candles(
            "QQQ", "1m", [candle_at("2026-09-01 09:30"), candle_at("2026-09-02 09:30", 2)], through
        )
        await store.save_candles(
            "QQQ", "1m", [candle_at("2026-09-02 09:00", premarket=True)], through, premarket=True
        )
        await store.save_candles("QQQ", "1d", [candle_at("2026-09-01 09:30", 3)], through)
        await store.save_candles("SPY", "1m", [candle_at("2026-09-01 09:30")], through)
        await store.save_candles("IBM", "5m", [candle_at("2026-09-01 09:30")], through)

    asyncio.run(save())


def test_the_recorded_tickers_and_candles_are_given_asking_ib_nothing(serve, ib, db_path):
    seed(db_path)
    with serve() as client:
        assert client.get("/api/bench/symbols").json() == ["QQQ", "SPY"]
        found = client.get("/api/bench/candles/qqq").json()
    assert [c["close"] for c in found["minutes"]] == [1, 2]
    assert [c["close"] for c in found["daily"]] == [3]
    assert found["history_sessions"] == 20
    assert ib.historical_requests == []


def test_the_premarket_candles_are_in_while_the_setting_is_on(serve, db_path):
    seed(db_path)
    with serve(premarket_candles=True) as client:
        found = client.get("/api/bench/candles/QQQ").json()
    assert [c.get("premarket", False) for c in found["minutes"]] == [False, True, False]


def test_a_run_and_its_setups_are_kept_in_tables_of_their_own(serve, db_path):
    setup = {
        "symbol": "QQQ",
        "session_date": "2026-09-02",
        "rule": "E2",
        "direction": "long",
        "time": 1788355800,
        "level_name": "VWAP",
        "level_price": 100.0,
        "entry": 100.5,
        "stop": 99.5,
        "target": None,
        "regime": "G1",
        "blocked": ["N2: no level in the way to aim at"],
        "repeated": False,
        "result_r": 0.8,
        "mfe_r": 1.2,
        "mae_r": 0.1,
        "first_touch": None,
        "ended": "S4",
        "exit_time": 1788375600,
    }
    run = {
        "playbook": "# Playbook",
        "variants": {"stopMargin": 0.1},
        "engine": None,
        "tickers": ["QQQ"],
        "sessions": ["QQQ 2026-09-02"],
        "missing": {"QQQ 2026-09-02": ["no book: no walls"]},
        "setups": [setup],
    }
    with serve() as client:
        first = client.post("/api/bench/runs", json=run).json()["id"]
        second = client.post("/api/bench/runs", json=run | {"setups": []}).json()["id"]
    assert second == first + 1
    with sqlite3.connect(db_path) as db:
        assert db.execute(
            "SELECT time, playbook, variants, engine, tickers FROM bench_run WHERE id = ?", (first,)
        ).fetchone() == (
            "2026-10-22T18:00:00Z",
            "# Playbook",
            '{"stopMargin": 0.1}',
            None,
            '["QQQ"]',
        )
        assert db.execute(
            "SELECT run_id, rule, blocked, result_r, ended, answer FROM bench_setup"
        ).fetchall() == [(first, "E2", '["N2: no level in the way to aim at"]', 0.8, "S4", None)]
        assert db.execute("SELECT count(*) FROM recommendation").fetchone() == (0,)


def kept_run(client) -> int:
    """A run with one confirmed setup: the setup's id."""
    setup = {
        "symbol": "SPY",
        "session_date": "2026-09-02",
        "time": E2["time"],
        "level_name": "VWAP",
        "level_price": 598.2,
        "blocked": [],
        "repeated": False,
        "result_r": 1.0,
        "mfe_r": 1.0,
        "mae_r": 0.2,
        "first_touch": None,
        "ended": "S4",
        "exit_time": E2["time"] + 600,
    } | {name: E2[name] for name in ("rule", "direction", "entry", "stop", "target", "regime")}
    run = {
        "playbook": "# Playbook",
        "variants": {},
        "engine": None,
        "tickers": ["SPY"],
        "sessions": ["SPY 2026-09-02"],
        "missing": {},
        "setups": [setup],
    }
    [setup_id] = client.post("/api/bench/runs", json=run).json()["setups"]
    return setup_id


def judge(client, setup_id: int, briefing=BRIEFING):
    body = {"briefing": briefing, "text": SETUP["text"], "setup": E2}
    return client.post(f"/api/bench/setups/{setup_id}/judge", json=body)


def kept(db_path) -> tuple:
    with sqlite3.connect(db_path) as db:
        engine, answer = db.execute(
            "SELECT engine, answer FROM bench_run JOIN bench_setup ON run_id = bench_run.id"
        ).fetchone()
    return engine, answer and json.loads(answer)


def test_a_setup_is_asked_about_as_live_and_its_answer_kept(app, db_path):  # noqa: F811
    client, engine = app(FakeEngine(judged(verdict()), judged(verdict())))
    setup_id = kept_run(client)
    response = judge(client, setup_id)

    answer = {
        "accept": True,
        "confidence": "high",
        "why": "Bounce off a rising VWAP with volume.",
        "reason": "a clean bounce",
    }
    assert response.json() == {"answer": answer, "paused": None}
    assert kept(db_path) == ("fake-model", answer)
    briefing = sent(engine)
    assert briefing["setups"] == [{**E2, "setup": 1, "time": "11:06 ET"}]
    assert (briefing["woken_by"], briefing["holdings"], briefing["executions"]) == (SETUP["text"], [], [])
    # The same instructions as a live wake's
    wake(client, SETUP)
    assert engine.calls[0][0] == engine.calls[1][0]


def rows(db_path) -> list[tuple]:
    with sqlite3.connect(db_path) as db:
        return db.execute("SELECT asked, bench, reason, error FROM companion_call").fetchall()


def test_the_bench_leaves_a_row_marked_as_asked_that_the_day_does_not_show(app, db_path):  # noqa: F811
    client, _ = app(FakeEngine(judged(verdict()), "no JSON"))
    setup_id = kept_run(client)
    judge(client, setup_id)
    judge(client, setup_id)
    assert sorted(rows(db_path), key=str) == sorted(
        [(1, 1, "a clean bounce", None), (1, 1, "", "The companion's answer couldn't be read")], key=str
    )
    assert client.get("/api/companion/status").json()["automatic_calls"] == 0
    assert calls(client) == []
    assert client.get("/api/companion/journal").json() == []


def test_past_the_five_hour_windows_limit_nothing_is_asked(app, db_path):  # noqa: F811
    client, engine = app(FakeEngine())
    setup_id = kept_run(client)
    engine.usage = {"five_hour": Window(0.8, None)}
    assert judge(client, setup_id).json() == {
        "answer": None,
        "paused": "80% of the 5-hour window used",
    }
    assert engine.calls == []
    assert kept(db_path) == (None, None)


def test_an_answer_that_cant_be_read_is_kept_as_such(app, db_path):  # noqa: F811
    client, _ = app(FakeEngine("no JSON"))
    response = judge(client, kept_run(client))
    assert response.json()["answer"] == {"accept": None, "reason": "The companion's answer couldn't be read"}
    assert kept(db_path)[1] == response.json()["answer"]


def test_a_setup_the_answer_leaves_out_is_neither_accepted_nor_rejected(app):  # noqa: F811
    client, _ = app(FakeEngine(judged()))
    assert judge(client, kept_run(client)).json()["answer"] == {"accept": None, "reason": "a clean bounce"}


def test_a_setup_that_is_not_there_spends_nothing(app):  # noqa: F811
    client, engine = app(FakeEngine())
    assert judge(client, 99).status_code == 404
    assert engine.calls == []
