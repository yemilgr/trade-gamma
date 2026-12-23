"""Managed Trails by the Candle ATR, by candles and at each candle's close
(spec 74, ticket 04), through the API."""

from datetime import timedelta

import pytest
from conftest import NOW, bar
from test_trail_engine import (
    CALL,
    SPY,
    api,  # noqa: F401 - the fixture
    last,
    long_spy,
    place,
    settle,
    stop_of,
    trails,
    wait,
)

# NOW is 14:00 in New York, a 5-minute boundary: the candle in progress starts
# then, and the ones before it are closed


def candle_at(minutes: int, high=100.5, low=99.5, close=100.0):
    """The 5-minute bar starting `minutes` after NOW."""
    start = (NOW + timedelta(minutes=minutes)).isoformat()
    return bar(start, close, high, low, close, 1000)


@pytest.fixture
def quiet_candles(ib):
    """Twenty closed candles of a range of 1, so the Candle ATR is 1."""
    ib.session_bars = [candle_at(-5 * n) for n in range(20, 0, -1)]


def stream(ib, size="5 mins", symbol="SPY"):
    def found():
        return [
            b for b in ib.bar_streams if b.contract.symbol == symbol and b.barSizeSetting == size
        ]

    wait(lambda: found())
    return found()[0]


def test_an_atr_trail_keeps_its_multiple_behind_the_price(api, ib, clock, quiet_candles):
    long_spy(ib)

    response = place(api, price=99.0, mode="atr")

    assert response.status_code == 200, response.text
    assert response.json()["distance"] == 2.0
    (trail,) = trails(api)
    assert (trail["mode"], trail["value"], trail["interval"], trail["move"]) == ("atr", 2.0, "5m", "live")
    # The level, 101.50 - 2, is already better than the click
    last(api, clock, ib, "SPY", 101.5, expect=99.5)
    last(api, clock, ib, "SPY", 103.0, expect=101.0)


def test_the_click_stays_until_the_level_is_better(api, ib, clock, quiet_candles):
    long_spy(ib)

    place(api, price=100.0, mode="atr", value=3)
    settle()

    assert stop_of(ib).auxPrice == 100.0
    last(api, clock, ib, "SPY", 103.5, expect=100.5)


def test_the_candle_in_progress_never_counts(api, ib, clock, quiet_candles):
    long_spy(ib)
    ib.session_bars.append(candle_at(0, high=110.0, low=80.0))
    place(api, price=99.0, mode="candles", value=3)

    last(api, clock, ib, "SPY", 101.5)
    settle()

    # A tick under the low of the last three closed ones
    assert stop_of(ib).auxPrice == 99.49


def test_the_candles_trail_moves_as_each_candle_closes(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="candles", value=2)
    (trail,) = trails(api)
    assert (trail["move"], trail["value"], trail["distance"]) == ("close", 2.0, None)
    last(api, clock, ib, "SPY", 101.5, expect=99.49)

    for minutes in (0, 5):
        api.portal.call(ib.update_bar, stream(ib), candle_at(minutes, 101.5, 100.8, 101.2))
    settle()
    # Only the first of the two has closed
    assert stop_of(ib).auxPrice == 99.49

    clock.advance(10 * 60 + 10)
    wait(lambda: stop_of(ib).auxPrice == 100.79)


def test_a_close_trail_moves_with_the_close_and_not_with_the_price(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="$", value=1.0, move="close")
    stream(ib)

    last(api, clock, ib, "SPY", 105.0)
    settle()
    assert stop_of(ib).auxPrice == 99.0

    api.portal.call(ib.update_bar, stream(ib), candle_at(0, 104.0, 100.0, 103.0))
    clock.advance(5 * 60 + 10)
    wait(lambda: stop_of(ib).auxPrice == 102.0)


@pytest.mark.parametrize("mode, value, error", [("atr", None, "15"), ("candles", 30, "30")])
def test_with_too_few_candles_it_isnt_placed(api, ib, mode, value, error):
    long_spy(ib)
    ib.session_bars = [candle_at(-5 * n) for n in range(10, 0, -1)]

    response = place(api, price=99.0, mode=mode, value=value)

    assert response.status_code == 409
    assert f"needs {error} closed 5m candles of SPY; there are 10" in response.json()["error"]
    assert ib.placed == []
    assert trails(api) == []


def test_the_preview_says_so_too(api, ib):
    long_spy(ib)
    ib.session_bars = [candle_at(-5 * n) for n in range(10, 0, -1)]

    body = api.get(
        f"/api/trail/{SPY.conId}", params={"source": "share", "price": 99.0, "mode": "atr"}
    ).json()

    assert body["eligible"] is False
    assert "closed 5m candles" in body["reason"]


def test_a_number_of_candles_is_whole(api, ib, quiet_candles):
    long_spy(ib)

    response = place(api, price=99.0, mode="candles", value=1.5)

    assert response.status_code == 409
    assert "whole number of candles" in response.json()["error"]


@pytest.mark.parametrize("asked, kept", [("1d", "5m"), ("15m", "15m")])
def test_the_interval_is_the_charts_and_5m_on_a_daily_one(api, ib, asked, kept):
    ib.session_bars = [candle_at(-15 * n) for n in range(20, 0, -1)]
    long_spy(ib)

    response = place(api, price=99.0, mode="atr", interval=asked)

    assert response.status_code == 200, response.text
    assert trails(api)[0]["interval"] == kept


def test_dragging_an_atr_trail_moves_the_stop_and_it_stays_there(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="atr")
    last(api, clock, ib, "SPY", 101.5, expect=99.5)

    response = api.put(f"/api/trail/{SPY.conId}", json={"quantity": 10, "stop": 98.0})

    assert response.status_code == 200, response.text
    assert response.json()["value"] == 2.0
    last(api, clock, ib, "SPY", 101.4)
    settle()
    assert stop_of(ib).auxPrice == 98.0
    # It goes on once the level passes where the stop was
    last(api, clock, ib, "SPY", 101.6, expect=99.6)


def test_dragging_a_candles_trail_leaves_it_until_the_candles_improve(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="candles", value=1)
    last(api, clock, ib, "SPY", 101.5, expect=99.49)

    api.put(f"/api/trail/{SPY.conId}", json={"quantity": 10, "stop": 98.0})
    clock.advance(2)
    settle()
    assert stop_of(ib).auxPrice == 98.0

    api.portal.call(ib.update_bar, stream(ib), candle_at(0, 101.5, 100.2, 101.2))
    clock.advance(5 * 60 + 10)
    wait(lambda: stop_of(ib).auxPrice == 100.19)


def test_editing_turns_it_into_a_candles_trail(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=98.0)

    response = api.put(
        f"/api/trail/{SPY.conId}", json={"quantity": 10, "mode": "candles", "value": 3}
    )

    assert response.status_code == 200, response.text
    assert (trails(api)[0]["mode"], trails(api)[0]["move"]) == ("candles", "close")
    last(api, clock, ib, "SPY", 101.5, expect=99.49)


def test_an_option_trails_by_its_own_candles(api, ib, clock):
    ib.session_bars = [candle_at(-5 * n, high=4.5, low=4.0, close=4.2) for n in range(20, 0, -1)]
    ib.known_contracts[CALL.conId] = CALL
    ib.set_holding(CALL, 2, market_price=5.0, average_cost=400.0)

    response = place(api, CALL, price=3.0, quantity=2, mode="candles", value=3)

    assert response.status_code == 200, response.text
    last(api, clock, ib, CALL.localSymbol, 5.0, expect=3.99)
    # The candle that closes is asked for again
    ib.session_bars.append(candle_at(0, high=5.0, low=4.8, close=4.9))
    ib.session_bars.append(candle_at(5, high=5.0, low=4.8, close=4.9))
    ib.session_bars.append(candle_at(10, high=5.0, low=4.8, close=4.9))
    clock.advance(15 * 60 + 10)
    last(api, clock, ib, CALL.localSymbol, 5.0, expect=4.79)


def test_a_restart_reads_the_candles_again(serve, ports, ib, clock, quiet_candles):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as first:
        place(first, price=99.0, mode="atr")
        last(first, clock, ib, "SPY", 101.5, expect=99.5)

    with serve(port) as second:
        wait(lambda: trails(second)[0]["distance"] == 2.0)
        last(second, clock, ib, "SPY", 103.0, expect=101.0)


def test_a_waiting_atr_trail_starts_by_its_candles(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="atr", start_price=103.0)

    last(api, clock, ib, "SPY", 102.0)
    settle()
    assert stop_of(ib).auxPrice == 99.0
    last(api, clock, ib, "SPY", 103.0, expect=101.0)
