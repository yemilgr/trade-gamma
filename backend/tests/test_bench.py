"""The test bench's data and results (spec 70): what was recorded, asking IB
nothing, and each run in tables of its own."""

import asyncio
import sqlite3
from datetime import datetime

from src.models import ET
from src.store import Store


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
