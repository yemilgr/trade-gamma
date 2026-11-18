"""The market internals (spec 43): the NYSE TICK's history and live value, for any ticker."""

from datetime import date

import pytest
from conftest import bar

from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import Internals, InternalsFeed
from src.refused import Refused
from src.store import Store
from src.subscriptions import Subscriptions

# 2026-10-22 (Thursday) in UTC: 09:30 ET is 13:30
DAY = "2026-10-22"


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


@pytest.fixture
def internals(ib, contracts):
    return Internals(ib, contracts)


@pytest.fixture
def subscriptions(ib, contracts, tmp_path):
    cache = CandleCache(ib, Store(tmp_path / "tradekit.sqlite"), contracts, history_sessions=20)
    return Subscriptions(ib, contracts, cache)


@pytest.fixture
def feed(subscriptions, clock):
    return InternalsFeed(subscriptions, now=clock.now)


def tick_bars(*hours_values: tuple[str, float]):
    """TICK bars at UTC times of DAY, their close the value."""
    return [bar(f"{DAY}T{at}+00:00", value, value, value, value) for at, value in hours_values]


async def test_history_is_the_closes_of_the_bars_timed_by_their_start(ib, internals):
    ib.index_bars["TICK-NYSE"] = tick_bars(("13:30:00", 120.0), ("13:35:00", -80.0))

    points = await internals.history("SPY", "tick", "5m")

    assert points == [
        {"time": 1792675800, "value": 120.0, "open": 120.0, "high": 120.0, "low": 120.0},
        {"time": 1792676100, "value": -80.0, "open": -80.0, "high": -80.0, "low": -80.0},
    ]
    [request] = ib.historical_requests
    assert request.contract.symbol == "TICK-NYSE"
    assert (request.whatToShow, request.barSizeSetting) == ("TRADES", "5 mins")


async def test_history_is_asked_at_the_charts_interval_through_one_contract(ib, internals):
    ib.index_bars["TICK-NYSE"] = tick_bars(("13:30:00", 1.0))

    await internals.history("QQQ", "tick", "1m")
    await internals.history("SPY", "tick", "15m")

    assert [r.barSizeSetting for r in ib.historical_requests] == ["1 min", "15 mins"]
    # The index is resolved once, as the NYSE's, not as a ticker the user can load
    assert ib.qualify_requests == ["TICK-NYSE"]


async def test_values_outside_the_regular_session_are_dropped(ib, internals):
    # 13:23 UTC is the pre-market's 09:23 ET: IB's -2 there would otherwise draw
    ib.index_bars["TICK-NYSE"] = tick_bars(
        ("13:23:00", -2.0), ("13:30:00", 50.0), ("19:55:00", 10.0), ("20:00:00", 7.0)
    )

    points = await internals.history("SPY", "tick", "5m")

    assert [p["value"] for p in points] == [50.0, 10.0]


async def test_history_asks_for_the_sessions_up_to_a_past_one(ib, internals):
    ib.index_bars["TICK-NYSE"] = tick_bars(("13:30:00", 1.0))

    await internals.history("SPY", "tick", "5m", session=date(2026, 10, 21), sessions=3)

    [request] = ib.historical_requests
    assert request.endDateTime == "20261021 16:00:00 US/Eastern"
    assert request.durationStr == "3 D"


@pytest.mark.parametrize("symbol", ["AAPL", "SPX", "SPY"])
async def test_history_is_served_for_any_ticker(ib, internals, symbol):
    ib.index_bars["TICK-NYSE"] = tick_bars(("13:30:00", 120.0))

    points = await internals.history(symbol, "tick", "5m")

    assert [p["value"] for p in points] == [120.0]


async def test_history_carries_the_bars_open_high_and_low(ib, internals):
    ib.index_bars["TICK-NYSE"] = [bar(f"{DAY}T13:30:00+00:00", 100.0, 450.0, -200.0, 120.0)]

    points = await internals.history("AAPL", "tick", "5m")

    assert points == [
        {"time": 1792675800, "value": 120.0, "open": 100.0, "high": 450.0, "low": -200.0}
    ]


async def test_trin_history_is_the_closes_of_trin_nyse(ib, internals):
    ib.index_bars["TRIN-NYSE"] = tick_bars(("13:30:00", 0.82), ("13:35:00", 1.4))

    points = await internals.history("QQQ", "trin", "5m")

    assert points == [
        {"time": 1792675800, "value": 0.82, "open": 0.82, "high": 0.82, "low": 0.82},
        {"time": 1792676100, "value": 1.4, "open": 1.4, "high": 1.4, "low": 1.4},
    ]
    [request] = ib.historical_requests
    assert request.contract.symbol == "TRIN-NYSE"


async def test_watching_trin_and_tick_holds_one_line_each_and_sends_each_ones_id(feed, ib):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick", "trin"])

    ib.tick("TRIN-NYSE", last=0.82)

    assert ib.market_data_log == ["+TICK-NYSE", "+TRIN-NYSE"]
    assert [(m["id"], m["value"]) for m in heard] == [("trin", 0.82)]
    heard.clear()
    await feed.watch(heard.append, "SPY", ["trin"])
    assert ib.market_data_log == ["+TICK-NYSE", "+TRIN-NYSE", "-TICK-NYSE"]


async def test_trin_is_streamed_for_any_symbol(feed, ib):
    await feed.watch([].append, "AAPL", ["trin"])

    assert ib.market_data_log == ["+TRIN-NYSE"]


async def test_an_unknown_internal_is_refused(internals):
    with pytest.raises(Refused):
        await internals.history("SPY", "vix", "5m")


async def test_watching_sends_the_value_of_each_tick_during_the_session(feed, ib, clock):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick"])

    ib.tick("TICK-NYSE", last=412.0)

    assert heard == [{"type": "internal", "id": "tick", "value": 412.0, "time": int(clock.now().timestamp())}]


async def test_a_negative_or_zero_value_is_a_value(feed, ib):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick"])

    ib.tick("TICK-NYSE", last=-35.0)
    ib.tick("TICK-NYSE", last=0.0)

    assert [m["value"] for m in heard] == [-35.0, 0.0]


async def test_a_value_outside_the_regular_session_is_not_sent(feed, ib, clock):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick"])
    # Clock starts at 14:00 ET: this is 16:01
    clock.advance(2 * 3600 + 60)

    ib.tick("TICK-NYSE", last=-2.0)

    assert heard == []


async def test_the_line_is_opened_once_for_several_clients_and_cancelled_with_the_last(feed, ib):
    one, other = [], []
    await feed.watch(one.append, "SPY", ["tick"])
    await feed.watch(other.append, "QQQ", ["tick"])

    assert ib.market_data_log == ["+TICK-NYSE"]

    feed.unwatch(one.append)
    assert ib.market_data_log == ["+TICK-NYSE"]
    feed.unwatch(other.append)
    assert ib.market_data_log == ["+TICK-NYSE", "-TICK-NYSE"]


async def test_a_new_watch_replaces_the_clients_old_one(feed, ib):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick"])
    await feed.watch(heard.append, "SPY", ["tick"])

    assert ib.market_data_log == ["+TICK-NYSE"]
    feed.unwatch(heard.append)
    assert ib.market_data_log == ["+TICK-NYSE", "-TICK-NYSE"]


async def test_other_symbols_open_the_line_too(feed, ib):
    heard = []
    await feed.watch(heard.append, "AAPL", ["tick"])
    ib.tick("TICK-NYSE", last=50.0)

    assert ib.market_data_log == ["+TICK-NYSE"]
    assert [m["value"] for m in heard] == [50.0]


async def test_an_unknown_internal_in_a_watch_is_ignored(feed, ib):
    await feed.watch([].append, "SPY", ["vix"])

    assert ib.market_data_log == []


def test_the_api_serves_the_history_for_any_ticker(serve, ports, ib):
    ib.index_bars["TICK-NYSE"] = tick_bars(("13:30:00", 120.0))
    with serve(ports.listen()) as client:
        ok = client.get("/api/internals/spy/tick", params={"interval": "5m"})
        other = client.get("/api/internals/AAPL/tick", params={"interval": "5m"})

    assert ok.status_code == 200
    assert ok.json() == [
        {"time": 1792675800, "value": 120.0, "open": 120.0, "high": 120.0, "low": 120.0}
    ]
    assert other.status_code == 200
    assert other.json() == ok.json()


def test_the_api_does_not_serve_the_daily_interval(serve, ports, ib):
    with serve(ports.listen()) as client:
        response = client.get("/api/internals/SPY/tick", params={"interval": "1d"})

    assert response.status_code == 409
