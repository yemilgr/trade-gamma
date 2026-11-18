"""Market internals (spec 43), the review's fixes: the history's alignment, the
recorded samples' storage and serving, the recorder's resilience."""

import asyncio
import sqlite3
from datetime import date

import pytest
from conftest import bar

from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import Internals, InternalsRecorder
from src.models import ET
from src.store import Store
from src.subscriptions import Subscriptions

DAY = "2026-10-22"
NOT_SUBSCRIBED = "Requested market data is not subscribed."


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradekit.sqlite")


@pytest.fixture
def internals(ib, contracts):
    return Internals(ib, contracts)


@pytest.fixture
def subscriptions(ib, contracts, store):
    cache = CandleCache(ib, store, contracts, history_sessions=20)
    subscriptions = Subscriptions(ib, contracts, cache)
    subscriptions.market_open = True
    return subscriptions


def session_of(clock):
    return clock.now().astimezone(ET).date()


async def settle():
    for _ in range(5):
        await asyncio.sleep(0)


async def test_clock_aligned_bars_land_on_the_candles_grid(ib, internals):
    # 1h bars of an index asked with the pre-market: 09:00 ET (13:00 UTC) is
    # before the open, the 15:00 bar closes at the close; the candles start at 09:30
    ib.index_bars["TICK-NYSE"] = [
        bar(f"{DAY}T13:00:00+00:00", 0, 0, 0, 1.0),
        bar(f"{DAY}T14:00:00+00:00", 0, 0, 0, 2.0),
        bar(f"{DAY}T19:00:00+00:00", 0, 0, 0, 3.0),
    ]

    points = await internals.history("SPY", "tick", "1h")

    # 09:30, 10:30 and 15:30 ET
    assert points == [
        {"time": 1792675800, "value": 1.0, "open": 0.0, "high": 0.0, "low": 0.0},
        {"time": 1792679400, "value": 2.0, "open": 0.0, "high": 0.0, "low": 0.0},
        {"time": 1792697400, "value": 3.0, "open": 0.0, "high": 0.0, "low": 0.0},
    ]


async def test_a_bar_that_closes_after_the_session_is_dropped(ib, internals):
    # a 4h bar from 13:00 ET closes at 17:00
    ib.index_bars["TICK-NYSE"] = [bar(f"{DAY}T17:00:00+00:00", 0, 0, 0, 1.0)]

    assert await internals.history("SPY", "tick", "4h") == []


async def test_a_permission_error_with_no_contract_is_not_taken_for_this_request(ib, internals):
    ib.index_bars["TICK-NYSE"] = []
    ib.history_answer = asyncio.Event()
    request = asyncio.create_task(internals.history("SPY", "tick", "5m"))
    await settle()
    ib.errorEvent.emit(7, 354, NOT_SUBSCRIBED)
    ib.history_answer.set()

    assert await request == []


async def test_add_history_of_a_weekend_is_the_last_sessions_samples(ib, contracts, store, clock):
    await store.save_internal_sample("add", session_of(clock), 1792675800, 800.0)
    clock.advance(2 * 86400)
    internals = Internals(ib, contracts, store, now=clock.now)

    assert await internals.history("SPY", "add", "5m") == [{"time": 1792675800, "value": 800.0}]


async def test_old_samples_are_not_served_in_an_open_session_with_none_yet(
    ib, contracts, store, clock
):
    await store.save_internal_sample("add", session_of(clock), 1792675800, 800.0)
    clock.advance(86400)
    internals = Internals(ib, contracts, store, now=clock.now)

    assert await internals.history("SPY", "add", "5m") == []


async def test_a_sample_of_the_same_time_is_replaced(store, clock):
    await store.save_internal_sample("add", session_of(clock), 1792675800, 800.0)
    await store.save_internal_sample("add", session_of(clock), 1792675800, 5.0)

    assert await store.internal_samples("add", session_of(clock)) == [
        {"time": 1792675800, "value": 5.0}
    ]


async def test_a_table_from_before_the_key_is_migrated(tmp_path):
    path = tmp_path / "old.sqlite"
    with sqlite3.connect(path) as db:
        db.execute(
            "CREATE TABLE internal_sample (internal TEXT NOT NULL, session_date TEXT NOT NULL,"
            " time INTEGER NOT NULL, value REAL NOT NULL)"
        )
        db.executemany(
            "INSERT INTO internal_sample VALUES ('add', '2026-10-22', ?, ?)",
            [(1, 1.0), (1, 2.0), (2, 3.0)],
        )
    store = Store(path)

    assert await store.internal_samples("add", date(2026, 10, 22)) == [
        {"time": 1, "value": 2.0},
        {"time": 2, "value": 3.0},
    ]


async def test_a_failure_in_a_pass_does_not_stop_the_recorder(
    ib, subscriptions, store, clock, monkeypatch
):
    calls = []
    second = asyncio.Event()
    recorder = InternalsRecorder(ib, subscriptions, store, now=clock.now, sleep=clock.sleep)

    async def record():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("boom")
        second.set()

    monkeypatch.setattr(recorder, "record", record)
    recorder.start()
    await asyncio.wait_for(second.wait(), 2)
    await recorder.stop()

    assert len(calls) >= 2
