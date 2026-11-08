from datetime import UTC, date, datetime

from ib_async import BarData

from src.candles import INTERVALS, _duration, candle


def test_daily_bar_is_timed_at_the_open():
    bar = BarData(date=date(2026, 11, 6), open=1, high=2, low=0.5, close=1.5, volume=10)
    # 09:30 ET on 6 Nov 2026 (EST, UTC-5)
    assert candle(bar)["time"] == int(datetime(2026, 11, 6, 14, 30, tzinfo=UTC).timestamp())


def test_intraday_bar_keeps_its_time():
    at = datetime(2026, 11, 6, 15, 0, tzinfo=UTC)
    bar = BarData(date=at, open=1, high=2, low=0.5, close=1.5, volume=10)
    assert candle(bar)["time"] == int(at.timestamp())


def test_daily_interval_asks_ib_for_day_bars_in_calendar_days():
    assert INTERVALS["1d"].size == "1 day"
    assert _duration("5m", 20) == "20 D"
    assert _duration("1d", 3) == "7 D"
    assert _duration("1d", 252) == "355 D"
    assert _duration("1d", 400) == "2 Y"
