"""The pre-market candles of the candles cache (spec 30): a second request
to IB outside regular hours, kept apart from the regular one."""

import asyncio
import logging
from datetime import date, datetime

import pytest
from conftest import bar, until
from test_api import sessions_of, weekday_bars

from src.candles import (
    PREMARKET_INTERVALS,
    CandleCache,
    is_after_hours,
    is_overnight,
    is_premarket,
    premarket_allowed,
)
from src.config import Config
from src.contracts import Contracts
from src.models import ET
from src.store import Store


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradegamma.sqlite")


@pytest.fixture
def cache(ib, store, clock):
    ib.connected = True
    return CandleCache(
        ib, store, Contracts(ib, 3, 2), history_sessions=20, now=clock.now, premarket=True
    )


def with_extended_hours(bars: list) -> list:
    """bars (regular hours', 09:30 and 15:45 ET a day) with, each day, the
    pre-market bars at 04:00 and 09:25 and the after-hours' at 16:00 and
    19:55."""
    days = sorted({b.date.astimezone(ET).date() for b in bars})
    extra = [
        bar(datetime(d.year, d.month, d.day, h, m, tzinfo=ET).isoformat(), 760, 761, 759, 760, 500)
        for d in days
        for h, m in ((4, 0), (9, 25), (16, 0), (19, 55))
    ]
    return sorted(bars + extra, key=lambda b: b.date)


def hours_of(candles: list[dict]) -> list[str]:
    return [datetime.fromtimestamp(c["time"], ET).strftime("%H:%M") for c in candles]


def day_hours(candles: list[dict], day: str) -> list[str]:
    return [
        datetime.fromtimestamp(c["time"], ET).strftime("%H:%M")
        for c in candles
        if datetime.fromtimestamp(c["time"], ET).date().isoformat() == day
    ]


def extended_requests(ib):
    return [r for r in ib.historical_requests if not r.useRTH]


def stocked(ib, sessions: int = 30):
    ib.session_bars = with_extended_hours(weekday_bars(date(2026, 10, 22), sessions))


def test_only_the_intervals_that_divide_the_open_have_premarket():
    assert PREMARKET_INTERVALS == ("1m", "2m", "3m", "5m", "10m", "15m", "30m")
    assert not any(premarket_allowed(i) for i in ("20m", "1h", "2h", "3h", "4h", "1d"))


async def test_with_the_setting_off_there_is_no_second_request_and_the_answer_is_as_before(
    ib, store, clock
):
    cache = CandleCache(ib, store, Contracts(ib, 3, 2), history_sessions=20, now=clock.now)
    stocked(ib)

    candles = await cache.candles("SPY", "5m")

    assert extended_requests(ib) == []
    assert day_hours(candles, "2026-10-22") == ["09:30", "15:45"]
    assert not any("premarket" in c for c in candles)


async def test_with_the_setting_on_a_second_request_outside_regular_hours_brings_the_premarket(
    cache, ib
):
    stocked(ib)

    candles = await cache.candles("SPY", "5m")

    [regular] = [r for r in ib.historical_requests if r.useRTH]
    [extended] = extended_requests(ib)
    assert (regular.durationStr, extended.endDateTime, extended.barSizeSetting) == ("20 D", "", "5 mins")
    assert extended.keepUpToDate is False
    # 20 sessions from 25 Sep, asked as the weekdays since the first
    assert extended.durationStr == "20 D"
    assert day_hours(candles, "2026-10-22") == ["04:00", "09:25", "09:30", "15:45"]
    marked = [c for c in candles if c.get("premarket")]
    assert len(marked) == 40
    assert all(hours_of([c])[0] in ("04:00", "09:25") for c in marked)
    # No after-hours candle is kept
    assert "16:00" not in hours_of(candles) and "19:55" not in hours_of(candles)


async def test_the_premarket_is_saved_so_the_next_load_asks_ib_nothing(cache, ib):
    stocked(ib)
    first = await cache.candles("SPY", "5m")
    requests = len(ib.historical_requests)

    again = await cache.candles("SPY", "5m")

    assert again == first
    assert len(ib.historical_requests) == requests


@pytest.mark.parametrize("interval", ["20m", "1h", "2h", "4h", "1d"])
async def test_an_interval_that_does_not_divide_the_open_has_no_premarket_request(
    cache, ib, interval
):
    stocked(ib)

    candles = await cache.candles("SPY", interval)

    assert extended_requests(ib) == []
    assert not any("premarket" in c for c in candles)


async def test_the_premarket_cover_is_independent_of_the_regular_one(ib, store, clock, cache):
    stocked(ib)
    cache.premarket = False
    await cache.candles("SPY", "5m")
    assert await store.premarket_cover("SPY", "5m") is None
    before = len(ib.historical_requests)

    cache.apply(Config(premarket_candles=True, candle_history_sessions=20))
    candles = await cache.candles("SPY", "5m")

    # The regular history is up to date: only the pre-market is asked
    assert [r.useRTH for r in ib.historical_requests[before:]] == [False]
    assert day_hours(candles, "2026-10-22") == ["04:00", "09:25", "09:30", "15:45"]


async def test_turning_the_setting_off_serves_the_regular_candles_alone_again(cache, ib):
    stocked(ib)
    await cache.candles("SPY", "5m")

    cache.apply(Config(premarket_candles=False, candle_history_sessions=20))
    candles = await cache.candles("SPY", "5m")

    assert day_hours(candles, "2026-10-22") == ["09:30", "15:45"]


async def test_a_past_session_brings_the_premarket_up_to_it_only(cache, ib):
    stocked(ib)
    await cache.candles("SPY", "5m", date(2026, 10, 20))

    [extended] = extended_requests(ib)
    assert extended.endDateTime == "20261020 16:00:00 US/Eastern"


async def test_a_premarket_that_fails_still_gives_the_regular_candles_and_the_reason(
    cache, ib, caplog
):
    stocked(ib)
    ib.extended_hours_error = ConnectionError("no pre-market data")

    with caplog.at_level(logging.WARNING):
        candles = await cache.candles("SPY", "5m")

    assert day_hours(candles, "2026-10-22") == ["09:30", "15:45"]
    assert candles.premarket_error == "no pre-market data"
    assert any("no pre-market data" in r.getMessage() for r in caplog.records)


async def test_a_premarket_that_fails_is_asked_again_the_next_time(cache, ib):
    stocked(ib)
    ib.extended_hours_error = ConnectionError("no pre-market data")
    await cache.candles("SPY", "5m")

    ib.extended_hours_error = None
    candles = await cache.candles("SPY", "5m")

    assert candles.premarket_error is None
    assert day_hours(candles, "2026-10-22") == ["04:00", "09:25", "09:30", "15:45"]


async def test_an_empty_answer_for_the_premarket_is_an_error_not_no_premarket(cache, ib):
    stocked(ib)
    await cache.candles("SPY", "5m")
    await cache.store.drop_covers()
    ib.extended_hours_error = None
    # IB answers an error with no bars
    original = ib._bars_within
    ib._bars_within = lambda end, duration, rth=True: [] if not rth else original(end, duration, rth)

    candles = await cache.candles("SPY", "5m")

    assert candles.premarket_error is not None


async def test_with_ib_down_the_cache_serves_the_premarket_it_has(cache, ib):
    stocked(ib)
    await cache.candles("SPY", "5m")
    ib.connected = False

    candles = await cache.candles("SPY", "5m")

    assert day_hours(candles, "2026-10-22") == ["04:00", "09:25", "09:30", "15:45"]


async def test_callers_at_the_same_time_share_one_premarket_request(cache, ib):
    stocked(ib)
    ib.history_answer = asyncio.Event()

    first = asyncio.create_task(cache.candles("SPY", "5m"))
    second = asyncio.create_task(cache.candles("SPY", "5m"))
    await until(lambda: ib.historical_requests)
    ib.history_answer.set()
    await asyncio.gather(first, second)

    assert len(extended_requests(ib)) == 1


async def test_the_earlier_stretch_brings_the_premarket_of_its_sessions(cache, ib):
    stocked(ib, 60)
    loaded = await cache.candles("SPY", "5m")
    start = int(datetime(2026, 9, 25, 9, 30, tzinfo=ET).timestamp())
    assert datetime.fromtimestamp(loaded[0]["time"], ET).date() == date(2026, 9, 25)

    earlier, _ = await cache.earlier("SPY", "5m", start)

    sessions = sessions_of(earlier)
    assert len(sessions) == 20
    assert day_hours(earlier, sessions[0]) == ["04:00", "09:25", "09:30", "15:45"]
    assert sum(1 for c in earlier if c.get("premarket")) == 40
    # The next stretch needs no IB
    requests = len(ib.historical_requests)
    assert await cache.earlier("SPY", "5m", start) == (earlier, False)
    assert len(ib.historical_requests) == requests


async def test_the_earlier_stretch_with_the_setting_off_has_no_premarket(ib, store, clock):
    cache = CandleCache(ib, store, Contracts(ib, 3, 2), history_sessions=20, now=clock.now)
    stocked(ib, 60)
    await cache.candles("SPY", "5m")
    start = int(datetime(2026, 9, 25, 9, 30, tzinfo=ET).timestamp())

    earlier, _ = await cache.earlier("SPY", "5m", start)

    assert extended_requests(ib) == []
    assert not any("premarket" in c for c in earlier)


def at(day: str, hour: int, minute: int = 0) -> dict:
    moment = datetime.fromisoformat(day).replace(hour=hour, minute=minute, tzinfo=ET)
    return {"time": int(moment.timestamp())}


@pytest.mark.parametrize(
    "day",
    [
        "2026-10-22",  # daylight time
        "2026-11-02",  # the day after the clocks went back: standard time
        "2026-03-09",  # the day after they went forward
        "2026-11-27",  # a half day: closes at 13:00, opens at 09:30 as ever
    ],
)
def test_the_premarket_is_04_00_to_09_30_et_whatever_the_utc_offset_or_the_close(day):
    assert not is_premarket(at(day, 3, 55)) and is_overnight(at(day, 3, 55))
    assert is_premarket(at(day, 4)) and not is_overnight(at(day, 4))
    assert is_premarket(at(day, 9, 25))
    assert not is_premarket(at(day, 9, 30))
    assert not is_overnight(at(day, 9, 30)) and not is_after_hours(at(day, 9, 30))
    assert is_after_hours(at(day, 16))


async def test_overnight_bars_before_04_00_are_not_premarket(cache, ib):
    stocked(ib)
    overnight = [
        bar(datetime(2026, 10, 22, h, m, tzinfo=ET).isoformat(), 760, 761, 759, 760, 500)
        for h, m in ((0, 0), (2, 30), (3, 55))
    ]
    ib.session_bars = sorted(ib.session_bars + overnight, key=lambda b: b.date)

    candles = await cache.candles("SPY", "5m")

    assert day_hours(candles, "2026-10-22") == ["04:00", "09:25", "09:30", "15:45"]


async def test_a_half_day_has_the_same_premarket_cutoffs(cache, ib):
    # 27 Nov 2026 closes at 13:00 ET; the pre-market is the same hours
    day = datetime(2026, 11, 27, tzinfo=ET)
    bars = [
        bar(day.replace(hour=h, minute=m).isoformat(), 760, 761, 759, 760, 500)
        for h, m in ((3, 55), (4, 0), (9, 25), (9, 30), (12, 55), (19, 55))
    ]
    ib.session_bars = bars

    candles = await cache.candles("SPY", "5m", date(2026, 11, 27))

    assert day_hours(candles, "2026-11-27") == ["04:00", "09:25", "09:30", "12:55"]


async def test_over_a_weekend_the_premarket_is_covered_and_asks_ib_nothing(cache, ib, clock):
    stocked(ib)
    clock.at = datetime(2026, 10, 24, 11, 0, tzinfo=ET)  # a Saturday
    await cache.candles("SPY", "5m")
    requests = len(ib.historical_requests)

    await cache.candles("SPY", "5m")

    assert len(ib.historical_requests) == requests


async def test_the_earlier_stretch_loads_the_loaded_windows_premarket_first_if_it_has_no_cover(
    cache, ib
):
    stocked(ib, 60)
    # The premarket of the first load failed: no cover
    ib.extended_hours_error = ConnectionError("no pre-market data")
    loaded = await cache.candles("SPY", "5m")
    assert loaded.premarket_error and await cache.store.premarket_cover("SPY", "5m") is None
    ib.extended_hours_error = None
    start = int(datetime(2026, 9, 25, 9, 30, tzinfo=ET).timestamp())

    earlier, _ = await cache.earlier("SPY", "5m", start)

    assert earlier.premarket_error is None
    assert sum(1 for c in earlier if c.get("premarket")) == 40
    cover = await cache.store.premarket_cover("SPY", "5m")
    assert cover is not None and cover.first == datetime.fromtimestamp(earlier[0]["time"], ET).date()
