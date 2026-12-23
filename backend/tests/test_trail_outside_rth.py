"""Managed Trails of shares in the pre-market and the post-market (spec 74,
ticket 06; ADR 0026), through the API."""

from test_protect import leg, live, new_orders
from test_trail_candles import quiet_candles  # noqa: F401 - the fixture
from test_trail_engine import (
    SPY,
    api,  # noqa: F401 - the fixture
    edit,
    last,
    long_spy,
    place,
    settle,
    trails,
    wait,
)

# NOW is 14:00 in New York, in regular hours; three hours later is the post-market
TO_POST = 3 * 3600


def stops(ib):
    return [t.order for t in live(ib, "STP") + live(ib, "STP LMT")]


def stop_at(ib, price):
    wait(lambda: [o.auxPrice for o in stops(ib)] == [price])
    return stops(ib)[0]


def test_a_plain_stop_is_replaced_once_at_its_first_change_outside_regular_hours(api, ib, clock):
    long_spy(ib)
    place(api)
    (plain,) = stops(ib)
    clock.advance(TO_POST)
    settle()

    # Nothing to change: the plain stop is left as it is
    assert stops(ib) == [plain]

    last(api, clock, ib, "SPY", 103.0)
    order = stop_at(ib, 100.5)
    assert (order.orderType, order.lmtPrice, order.outsideRth) == ("STP LMT", 100.0, True)
    assert (order.tif, order.totalQuantity, order.action) == ("GTC", 10, "SELL")
    assert plain in ib.cancelled

    # The next changes are the same order's, the limit as far from the trigger
    cancelled = len(ib.cancelled)
    last(api, clock, ib, "SPY", 104.0)
    moved = stop_at(ib, 101.5)
    assert (moved.orderId, moved.lmtPrice) == (order.orderId, 101.0)
    assert len(ib.cancelled) == cancelled
    (trail,) = trails(api)
    assert (trail["state"], trail["stop"], trail["quantity"]) == ("trailing", 101.5, 10)


def test_the_take_profit_beside_it_is_sent_again_with_it(api, ib, clock):
    long_spy(ib)
    leg(ib, SPY, "LMT", 10, price=110.0, oca="")
    place(api)
    clock.advance(TO_POST)

    last(api, clock, ib, "SPY", 103.0)

    order = stop_at(ib, 100.5)
    (target,) = live(ib, "LMT")
    assert target.order.lmtPrice == 110.0 and target.order.outsideRth
    assert order.orderType == "STP LMT"
    assert order.ocaGroup == target.order.ocaGroup != ""


def test_a_drag_outside_regular_hours_replaces_a_plain_stop_too(api, ib, clock):
    long_spy(ib)
    place(api)
    clock.advance(TO_POST)

    response = edit(api, stop=98.0)

    assert response.status_code == 200, response.text
    order = stop_at(ib, 98.0)
    assert (order.orderType, order.lmtPrice, order.outsideRth) == ("STP LMT", 97.51, True)


def test_a_replacement_turned_down_puts_the_stop_back_and_pauses_at_the_third(api, ib, clock):
    long_spy(ib)
    place(api)
    clock.advance(TO_POST)
    ib.placement_errors["STP LMT"] = (201, "Order rejected")

    for price in (103.0, 103.5, 104.0):
        sent = len(new_orders(ib, "STP LMT"))
        last(api, clock, ib, "SPY", price)
        wait(lambda: len(new_orders(ib, "STP LMT")) > sent and len(stops(ib)) == 1)
        settle()

    wait(lambda: trails(api)[0]["state"] == "paused")
    assert trails(api)[0]["pause_reason"] == "rejected"
    (order,) = stops(ib)
    assert (order.orderType, order.auxPrice) == ("STP", 99.0)


def test_an_atr_trail_goes_on_with_the_last_candle_atr(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="atr")
    last(api, clock, ib, "SPY", 101.5)
    stop_at(ib, 99.5)
    clock.advance(TO_POST)

    last(api, clock, ib, "SPY", 106.0)

    assert stop_at(ib, 104.0).orderType == "STP LMT"


def test_with_no_new_candles_a_candles_trail_leaves_the_stop(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=99.0, mode="candles", value=3)
    last(api, clock, ib, "SPY", 101.5)
    stop_at(ib, 99.49)
    clock.advance(TO_POST)
    sent = len(ib.placed)

    last(api, clock, ib, "SPY", 106.0)
    settle()

    assert len(ib.placed) == sent


def test_with_no_new_candles_a_candle_close_trail_leaves_the_stop(api, ib, clock, quiet_candles):
    long_spy(ib)
    place(api, price=98.0, mode="$", value=1.0, move="close")
    clock.advance(TO_POST)
    sent = len(ib.placed)

    last(api, clock, ib, "SPY", 106.0)
    settle()

    assert len(ib.placed) == sent


def test_the_preview_says_a_jump_past_the_limit_leaves_it_unfilled(api, ib, clock):
    long_spy(ib)
    clock.advance(TO_POST)

    params = {"source": "share", "price": 99.0, "mode": "$"}
    preview = api.get(f"/api/trail/{SPY.conId}", params=params).json()

    assert preview["eligible"], preview
    assert "Post-market: the stop is a stop limit" in preview["note"]
    assert "a jump past its limit leaves it unfilled" in preview["note"]
