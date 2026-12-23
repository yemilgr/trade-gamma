"""What a Managed Trail must never do with real orders (spec 74): follow a print
the quote contradicts, send a stop at or past the market, replace a working
stop with one that doesn't work, or be left half done."""

import asyncio

from ib_async import Option, Order
from test_protect import live, new_orders
from test_trail_engine import (  # noqa: F401
    CALL,
    SPY,
    api,
    long_spy,
    place,
    settle,
    stop_of,
    trails,
    wait,
)


def quote(api, clock, ib, key, **prices):
    """New prices on a line, a second after the last change."""
    wait(lambda: key in ib.market_data)
    clock.advance(1)
    api.portal.call(lambda: ib.tick(key, **prices))


def stop_at(ib, price):
    wait(lambda: stop_of(ib).auxPrice == price)


# --- A last the quote contradicts, and the market's own side ------------------


def long_call(ib):
    ib.set_holding(CALL, 2, market_price=5.0, average_cost=400.0)


def test_a_stale_last_is_not_followed_past_the_quote(api, ib, clock):
    long_call(ib)
    place(api, CALL, price=4.0, quantity=2)

    quote(api, clock, ib, CALL.localSymbol, last=8.0, bid=4.9, ask=5.1)
    settle()
    assert stop_of(ib).auxPrice == 4.0

    # The market itself moves: its middle is followed
    quote(api, clock, ib, CALL.localSymbol, bid=5.9, ask=6.1)
    stop_at(ib, 5.0)


def test_a_sell_stop_is_never_sent_at_or_past_the_bid(api, ib, clock):
    long_call(ib)
    place(api, CALL, price=4.0, quantity=2, value=0.1)

    quote(api, clock, ib, CALL.localSymbol, last=5.5, bid=4.9, ask=5.5)
    settle()
    assert stop_of(ib).auxPrice == 4.0

    quote(api, clock, ib, CALL.localSymbol, bid=5.45)
    stop_at(ib, 5.4)


def test_a_buy_stop_is_never_sent_at_or_past_the_ask(api, ib, clock):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)
    place(api, price=101.0, quantity=-10, value=0.1)

    quote(api, clock, ib, "SPY", last=97.0, bid=97.0, ask=97.6)
    settle()
    assert stop_of(ib).auxPrice == 101.0

    quote(api, clock, ib, "SPY", ask=97.02)
    stop_at(ib, 97.1)


def test_a_waiting_trail_does_not_start_on_a_stale_last(api, ib, clock):
    long_call(ib)
    place(api, CALL, price=4.0, quantity=2, start_price=6.0)

    quote(api, clock, ib, CALL.localSymbol, last=8.0, bid=4.9, ask=5.1)
    settle()

    (trail,) = trails(api)
    assert (trail["state"], trail["start_price"]) == ("waiting", 6.0)
    assert stop_of(ib).auxPrice == 4.0


def test_a_stop_past_the_bid_is_neither_placed_nor_dragged_there(api, ib):
    long_call(ib)
    ib.snapshot_data["SPY"] = {"bid": 4.0, "ask": 4.4}

    response = place(api, CALL, price=4.2, quantity=2)

    assert response.status_code == 409, response.text
    assert "bid" in response.json()["error"]
    assert ib.placed == []

    assert place(api, CALL, price=3.5, quantity=2).status_code == 200
    dragged = api.put(f"/api/trail/{CALL.conId}", json={"quantity": 2, "stop": 4.0})
    assert dragged.status_code == 409, dragged.text
    assert stop_of(ib).auxPrice == 3.5


# --- Hand to IB outside regular hours -----------------------------------------


def test_hand_to_ib_is_refused_for_shares_outside_regular_hours(api, ib, clock):
    long_spy(ib)
    place(api)
    working = stop_of(ib)
    clock.advance(3 * 3600)

    response = api.post(f"/api/trail/{SPY.conId}/hand-to-ib", json={"quantity": 10})

    assert response.status_code == 409, response.text
    assert "regular hours" in response.json()["error"]
    assert stop_of(ib) is working and ib.cancelled == []
    assert new_orders(ib, "TRAIL") == []
    assert len(trails(api)) == 1


# --- BE Trail -----------------------------------------------------------------


def test_be_trail_never_trails_by_no_distance(api, ib):
    """The price turns a profit between BE Trail's two looks at it."""
    ib.set_holding(SPY, 10, market_price=99.0, average_cost=100.0)
    asked = ib.reqAllOpenOrdersAsync

    async def into_profit():
        ib.set_pnl_single(SPY.conId, 15.0, 0.0)  # 101.5 a share
        return await asked()

    ib.reqAllOpenOrdersAsync = into_profit

    response = api.post(f"/api/break-even-trail/{SPY.conId}", json={"quantity": 10})

    assert response.status_code == 200, response.text
    assert response.json()["distance"] == 1.5
    (trail,) = trails(api)
    assert (trail["value"], trail["distance"]) == (1.5, 1.5)


# --- Open orders not heard yet ------------------------------------------------


def test_no_trail_ends_before_the_open_orders_are_in(
    serve, ports, ib, clock, quick_answers  # noqa: F811
):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        place(api)
    ib.market_data.clear()
    ib.lines_at_ib.clear()
    ib._tickers.clear()
    mine, ib.my_trades = ib.my_trades, []
    ib.open_orders_unanswered = True

    with serve(port) as api:
        settle()
        assert len(trails(api)) == 1

        ib.my_trades, ib.open_orders_unanswered = mine, False
        clock.advance(10)
        settle()
        assert len(trails(api)) == 1
        assert stop_of(ib).auxPrice == 99.0


# --- A cancel during the replacement ------------------------------------------


def test_a_cancel_during_the_replacement_sends_no_new_stop(api, ib, clock):
    long_spy(ib)
    place(api)
    (stop,) = live(ib, "STP")
    stop.order.permId = 555
    ib.open_orders = [stop]
    clock.advance(3 * 3600)
    closer = api.app.state.closer
    send_cancel = ib.cancelOrder
    theirs = []

    def as_the_user_cancels_too(order):
        # IB has not answered the replacement's cancel when the user asks theirs
        if not theirs:
            ib.cancelled.append(order)
            theirs.append(asyncio.get_running_loop().create_task(closer.cancel(555)))
            return None
        return send_cancel(order)

    ib.cancelOrder = as_the_user_cancels_too

    dragged = api.put(f"/api/trail/{SPY.conId}", json={"quantity": 10, "stop": 98.0})

    assert dragged.status_code == 409, dragged.text
    assert "cancelled meanwhile" in dragged.json()["error"]
    assert theirs[0].result() == {"cancelled": [555]}
    assert new_orders(ib, "STP LMT") == []
    assert live(ib, "STP") + live(ib, "STP LMT") == []


# --- Everything checked before the stop is sent -------------------------------


def test_a_price_lost_after_the_stop_is_not_needed(api, ib):
    """An underlying's trail with no typed value reads the underlying's price:
    if that can be had only until the stop is sent, it is read before."""
    tsla_call = Option(
        "TSLA", "20261106", 400, "C", "SMART", "100", "USD",
        conId=400400, localSymbol="TSLA 261106C400",
    )  # fmt: skip
    ib.set_holding(tsla_call, 4, market_price=3.5, average_cost=300)
    ib.snapshot_data["TSLA"] = {"bid": 399.95, "ask": 400.05, "last": 400.0}
    send = ib.placeOrder

    def and_lose_the_price(contract, order: Order):
        del ib.snapshot_data["TSLA"]
        return send(contract, order)

    ib.placeOrder = and_lose_the_price

    response = api.post(
        f"/api/trail/{tsla_call.conId}",
        json={"quantity": 4, "source": "underlying", "price": 396.0, "mode": "$", "value": None},
    )

    assert response.status_code == 200, response.text
    (trail,) = trails(api)
    assert (trail["stop"], trail["value"]) == (396.0, 4.0)
