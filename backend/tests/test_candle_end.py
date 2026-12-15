"""When a candle ends (spec 11, ticket 06): IB aligns its bars to the clock and
not to the 9:30 open, so a session's first one, and at times its last, is
shorter than its interval."""

from datetime import datetime, timedelta
from itertools import pairwise

import pytest

from src.candles import CandleCache, candle_end
from src.contracts import Contracts
from src.models import ET
from src.store import Store

WINTER, SUMMER = "2026-11-25", "2026-07-15"


def et(day: str, hour: str) -> datetime:
    return datetime.fromisoformat(f"{day}T{hour}:00").replace(tzinfo=ET)


@pytest.mark.parametrize(
    ("day", "interval", "starts"),
    [
        # The starts IB gave for SPY, regular hours (ticket 05)
        (WINTER, "20m", ["09:30", "09:40", "10:00"]),
        (WINTER, "1h", ["09:30", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]),
        (WINTER, "2h", ["09:30", "11:00", "13:00", "15:00", "16:00"]),
        (WINTER, "3h", ["09:30", "10:00", "13:00", "16:00"]),
        (WINTER, "4h", ["09:30", "11:00", "15:00", "16:00"]),
        (SUMMER, "20m", ["09:30", "09:40", "10:00"]),
        (SUMMER, "1h", ["09:30", "10:00", "11:00"]),
        (SUMMER, "2h", ["09:30", "10:00", "12:00", "14:00", "16:00"]),
        (SUMMER, "3h", ["09:30", "11:00", "14:00", "16:00"]),
        (SUMMER, "4h", ["09:30", "12:00", "16:00"]),
        # Those that divide the open last their interval, the pre-market's too
        (WINTER, "1m", ["09:30", "09:31"]),
        (WINTER, "15m", ["09:30", "09:45"]),
        (WINTER, "30m", ["09:00", "09:30", "10:00"]),
        # A day's, its session
        (WINTER, "1d", ["09:30", "16:00"]),
    ],
)
def test_a_candle_ends_where_ib_starts_the_next_one_or_at_the_close(day, interval, starts):
    for start, end in pairwise(starts):
        assert candle_end(et(day, start), interval) == et(day, end)


async def test_the_first_candle_closing_moves_the_cover_to_its_end_and_not_an_interval_on(
    ib, clock, tmp_path
):
    ib.connected = True
    store = Store(tmp_path / "tradegamma.sqlite")
    cache = CandleCache(ib, store, Contracts(ib, 3, 2), history_sessions=20, now=clock.now)
    start = et(WINTER, "09:30")
    bar = {"open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0, "volume": 1.0}
    before = {"time": int((start - timedelta(days=1)).timestamp()), **bar}
    await store.save_candles("SPY", "4h", [before], start)

    await cache.save_closed("SPY", "4h", {"time": int(start.timestamp()), **bar})

    assert (await store.cover("SPY", "4h")).through == et(WINTER, "11:00")
