"""The earlier stretch of candles: the history's sessions before the one an instant
is in, from the candles cache or else from IB, saved without moving the
cover (spec 28)."""

import asyncio
from datetime import date, datetime

import pytest
from conftest import until
from test_api import sessions_of, weekday_bars

from src.candles import CandleCache, candle
from src.contracts import Contracts
from src.models import ET
from src.store import Store


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradegamma.sqlite")


@pytest.fixture
def cache(ib, store, clock):
    ib.connected = True
    return CandleCache(ib, store, Contracts(ib, 3, 2), history_sessions=20, now=clock.now)


def at(day: str) -> int:
    """09:30 ET on day, in Unix seconds."""
    return int(datetime.fromisoformat(f"{day}T09:30:00").replace(tzinfo=ET).timestamp())


async def test_a_stretch_the_cache_holds_is_served_without_asking_ib(cache, ib, store):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")
    # The cache holds as many sessions more, from an earlier load
    older = [candle(b) for b in weekday_bars(date(2026, 9, 24), 20)]
    await store.save_candles("SPY", "5m", older, datetime(2026, 9, 1, tzinfo=ET))
    requests = len(ib.historical_requests)

    candles, end = await cache.earlier("SPY", "5m", at("2026-09-25"))

    sessions = sessions_of(candles)
    assert (len(sessions), sessions[0], sessions[-1], end) == (20, "2026-08-28", "2026-09-24", False)
    assert len(ib.historical_requests) == requests


async def test_a_stretch_missing_is_asked_of_ib_ending_before_the_cache_starts_and_saved(
    cache, ib, store
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")
    before = await store.cover("SPY", "5m")

    candles, end = await cache.earlier("SPY", "5m", at("2026-09-25"))

    sessions = sessions_of(candles)
    assert (len(sessions), sessions[0], sessions[-1], end) == (20, "2026-08-28", "2026-09-24", False)
    request = ib.historical_requests[-1]
    assert (request.endDateTime, request.durationStr, request.useRTH) == (
        "20260924 16:00:00 US/Eastern",
        "20 D",
        True,
    )
    # Saved, the cover reaching as far as before
    after = await store.cover("SPY", "5m")
    assert (after.first, after.through) == (date(2026, 8, 28), before.through)
    # So the next one needs no IB
    requests = len(ib.historical_requests)
    assert await cache.earlier("SPY", "5m", at("2026-09-25")) == (candles, False)
    assert len(ib.historical_requests) == requests


async def test_the_stretch_before_a_monday_ends_on_the_friday_before(cache, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")

    # The cache starts on Friday 25 Sep; ask for the sessions before it
    await cache.earlier("SPY", "5m", at("2026-09-28"))

    assert ib.historical_requests[-1].endDateTime == "20260924 16:00:00 US/Eastern"


async def test_ib_with_fewer_sessions_than_asked_is_the_end(cache, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 25)
    await cache.candles("SPY", "5m")

    candles, end = await cache.earlier("SPY", "5m", at("2026-10-01"))

    assert (len(sessions_of(candles)), end) == (9, True)


async def test_ib_with_no_candles_is_a_connection_error_not_the_end(cache, ib, store):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 20)
    await cache.candles("SPY", "5m")

    with pytest.raises(ConnectionError):
        await cache.earlier("SPY", "5m", at("2026-09-25"))

    assert (await store.cover("SPY", "5m")).first == date(2026, 9, 25)


async def test_ib_failing_is_a_connection_error_and_nothing_is_saved(cache, ib, store):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")
    ib.history_error = ConnectionError("lost")

    with pytest.raises(ConnectionError):
        await cache.earlier("SPY", "5m", at("2026-09-25"))

    assert (await store.cover("SPY", "5m")).first == date(2026, 9, 25)


async def test_with_ib_down_the_cache_is_served_with_no_end(cache, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")
    ib.connected = False
    requests = len(ib.historical_requests)

    candles, end = await cache.earlier("SPY", "5m", at("2026-10-02"))

    assert (len(sessions_of(candles)), end) == (5, False)
    assert len(ib.historical_requests) == requests


async def test_two_stretches_at_once_ask_ib_once(cache, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")
    ib.history_answer = asyncio.Event()
    requests = len(ib.historical_requests)

    both = asyncio.gather(
        cache.earlier("SPY", "5m", at("2026-09-25")),
        cache.earlier("SPY", "5m", at("2026-09-25")),
    )
    await until(lambda: len(ib.historical_requests) > requests)
    await asyncio.sleep(0.05)
    ib.history_answer.set()
    first, second = await both

    assert len(ib.historical_requests) == requests + 1
    assert first == second and len(sessions_of(first[0])) == 20


async def test_the_stretch_is_as_many_sessions_as_the_history_setting(cache, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    await cache.candles("SPY", "5m")
    # A setting changed (CandleCache.apply) applies to the next stretch
    cache.history_sessions = 5

    candles, end = await cache.earlier("SPY", "5m", at("2026-09-25"))

    sessions = sessions_of(candles)
    assert (len(sessions), sessions[0], sessions[-1], end) == (5, "2026-09-18", "2026-09-24", False)
    assert ib.historical_requests[-1].durationStr == "5 D"
