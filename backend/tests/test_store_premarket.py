"""The pre-market candles in the candles cache (spec 30): their own flag and
cover, never seen by the regular reads."""

import sqlite3
from contextlib import closing
from datetime import UTC, date, datetime

import pytest
from test_store import cache, candle_at

from src.store import Cover, Store

PRE = "13:00:00"  # 09:00 ET on the 22nd, before the open
REGULAR = "13:30:00"
THROUGH = datetime(2026, 10, 22, 13, 30, tzinfo=UTC)


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradegamma.sqlite")


async def save_premarket(store, **kwargs):
    await store.save_candles(
        "SPY", "5m", [candle_at(f"2026-10-22T{PRE}Z")], THROUGH, premarket=True, **kwargs
    )


async def test_regular_reads_do_not_see_the_premarket(store):
    await cache(store, [candle_at(f"2026-10-22T{REGULAR}Z")])
    await save_premarket(store)

    found = await store.candles("SPY", "5m", 20)

    assert [c["time"] for c in found] == [candle_at(f"2026-10-22T{REGULAR}Z")["time"]]
    assert "premarket" not in found[0]
    assert await store.cached_sessions("SPY", "5m") == 1


async def test_a_premarket_read_adds_them_marked_in_time_order(store):
    await cache(store, [candle_at(f"2026-10-22T{REGULAR}Z")])
    await save_premarket(store)

    found = await store.candles("SPY", "5m", 20, premarket=True)

    assert [c.get("premarket") for c in found] == [True, None]
    assert found[0]["time"] < found[1]["time"]


async def test_the_premarket_alone_defines_no_session_and_no_cover(store):
    await save_premarket(store)

    assert await store.cover("SPY", "5m") is None
    assert await store.cached_sessions("SPY", "5m") == 0
    assert await store.candles("SPY", "5m", 20) == []


async def test_a_premarket_read_includes_the_premarket_of_a_session_with_no_regular_candles_yet(
    store,
):
    # Yesterday's regular candles, and today's pre-market before the open
    await cache(store, [candle_at("2026-10-21T13:30:00Z")])
    await save_premarket(store)

    found = await store.candles("SPY", "5m", 20, premarket=True)

    assert [c.get("premarket") for c in found] == [None, True]


async def test_the_premarket_cover_is_apart_from_the_regular_one(store):
    await cache(store, [candle_at(f"2026-10-22T{REGULAR}Z")])
    assert await store.premarket_cover("SPY", "5m") is None

    await save_premarket(store, first=date(2026, 10, 20))

    assert await store.premarket_cover("SPY", "5m") == Cover(date(2026, 10, 20), THROUGH)
    assert (await store.cover("SPY", "5m")).through == datetime(2026, 10, 22, 20, tzinfo=UTC)


async def test_the_premarket_cover_never_goes_back_and_its_start_only_earlier(store):
    await save_premarket(store, first=date(2026, 10, 20))
    earlier = datetime(2026, 10, 22, 12, tzinfo=UTC)

    await store.save_candles(
        "SPY", "5m", [candle_at("2026-10-19T13:00:00Z")], earlier, premarket=True,
        first=date(2026, 10, 19),
    )

    assert await store.premarket_cover("SPY", "5m") == Cover(date(2026, 10, 19), THROUGH)


async def test_dropping_the_covers_drops_the_premarket_ones_too(store):
    await save_premarket(store, first=date(2026, 10, 22))

    await store.drop_covers()

    assert await store.premarket_cover("SPY", "5m") is None


async def test_a_database_from_before_the_premarket_is_migrated_keeping_its_candles(tmp_path):
    path = tmp_path / "old.sqlite"
    candle = candle_at(f"2026-10-22T{REGULAR}Z")
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(
            "CREATE TABLE candle (symbol TEXT NOT NULL, interval TEXT NOT NULL,"
            " time INTEGER NOT NULL, session_date TEXT NOT NULL, open REAL NOT NULL,"
            " high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL,"
            " PRIMARY KEY (symbol, interval, time))"
        )
        db.execute(
            "INSERT INTO candle VALUES ('SPY', '5m', ?, '2026-10-22', 759, 761, 758, 760, 1000)",
            (candle["time"],),
        )
    store = Store(path)

    assert [c["time"] for c in await store.candles("SPY", "5m", 20)] == [candle["time"]]
    await save_premarket(store)
    assert len(await store.candles("SPY", "5m", 20, premarket=True)) == 2
