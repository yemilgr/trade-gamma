"""A Managed Trail on an option's underlying (spec 74, ticket 05): it follows
the underlying's price by moving the Underlying stop's condition."""

from datetime import timedelta

import pytest
from conftest import NOW, bar
from ib_async import Option, Order, PriceCondition, Stock
from test_protect import live
from test_trail_engine import api, last, settle, trails, wait  # noqa: F401

from src.protective import UNDERLYING_STOP_REF

TSLA = Stock("TSLA", "SMART", "USD", conId=76792991)
CALL = Option(
    "TSLA", "20261106", 400, "C", "SMART", "100", "USD",
    conId=400400, localSymbol="TSLA 261106C400",
)  # fmt: skip
PUT = Option(
    "TSLA", "20261106", 396, "P", "SMART", "100", "USD",
    conId=396396, localSymbol="TSLA 261106P396",
)  # fmt: skip


@pytest.fixture(autouse=True)
def tsla(ib):
    ib.snapshot_data["TSLA"] = {"bid": 399.95, "ask": 400.05, "last": 400.0}


def hold(ib, contract=CALL, quantity=4):
    ib.set_holding(contract, quantity, market_price=3.5, average_cost=300)


def place(api, contract=CALL, price=396.0, quantity=4, mode="$", value=None, **more):
    body = {
        "quantity": quantity, "source": "underlying", "price": price, "mode": mode,
        "value": value, **more,
    }  # fmt: skip
    return api.post(f"/api/trail/{contract.conId}", json=body)


def stops(ib):
    return [t.order for t in live(ib, "MKT")]


def level(ib):
    (order,) = stops(ib)
    return order.conditions[0].price


def follow(api, clock, ib, price, expect=None):
    ib.snapshot_data["TSLA"] = {"last": price}
    last(api, clock, ib, "TSLA", price)
    if expect is not None:
        wait(lambda: level(ib) == expect)


@pytest.mark.parametrize(
    ("contract", "price", "above", "first", "second", "back"),
    [
        (CALL, 396.0, False, 402.004, 398.0, 399.0),
        (PUT, 404.0, True, 398.0, 402.0, 401.0),
    ],
)
def test_a_call_trails_under_the_underlying_and_a_put_over_it(
    api, ib, clock, contract, price, above, first, second, back
):
    hold(ib, contract)

    response = place(api, contract, price=price)

    assert response.status_code == 200, response.text
    (trail,) = trails(api)
    assert (trail["source"], trail["below"], trail["stop"], trail["distance"]) == (
        "underlying", not above, price, 4.0,
    )  # fmt: skip
    follow(api, clock, ib, first, expect=second)
    follow(api, clock, ib, back)
    settle()
    assert level(ib) == second
    (order,) = stops(ib)
    assert order.orderRef == UNDERLYING_STOP_REF
    assert isinstance(order.conditions[0], PriceCondition)
    assert order.conditions[0].isMore is above


def test_every_order_sent_has_its_condition(api, ib, clock):
    hold(ib)
    place(api)
    follow(api, clock, ib, 402.0, expect=398.0)

    assert len(ib.placed) == 2
    assert all(order.conditions for _, order in ib.placed)


def test_the_preview_says_what_it_replaces_and_sends_nothing(api, ib):
    hold(ib)
    shared = {"action": "SELL", "totalQuantity": 4, "tif": "GTC", "ocaGroup": "BE-1", "ocaType": 2}
    ib.rest(CALL, Order(orderType="STP", auxPrice=1.0, permId=11, **shared))
    ib.rest(CALL, Order(orderType="LMT", lmtPrice=5.0, permId=12, **shared))
    query = {"source": "underlying", "price": 396.0, "mode": "%"}

    seen = api.get(f"/api/trail/{CALL.conId}", params=query).json()

    assert (seen["eligible"], seen["action"], seen["cancels"]) == (
        True, "replace", ["stop", "take profit"],
    )  # fmt: skip
    assert (seen["value"], seen["distance"], seen["last"]) == (1.0, 4.0, 400.0)
    assert ib.placed == []

    response = place(api, mode="%")

    assert "replaces the stop and the take profit" in response.json()["notice"]
    assert [t.order.orderRef for t in ib.openTrades() if not t.isDone()] == [UNDERLYING_STOP_REF]


def underlying_stop(quantity, price, **fields):
    return Order(
        action="SELL", orderType="MKT", totalQuantity=quantity, tif="GTC",
        orderRef=UNDERLYING_STOP_REF,
        conditions=[PriceCondition(isMore=False, price=price, conId=TSLA.conId, exch="SMART")],
        **fields,
    )  # fmt: skip


def test_underlying_stops_alone_are_all_moved_each_with_its_quantity(api, ib, clock):
    hold(ib, quantity=7)
    ib.rest(CALL, underlying_stop(4, 394.0, permId=1))
    ib.rest(CALL, underlying_stop(3, 395.0, permId=2))

    assert place(api, quantity=7).status_code == 200

    moved = lambda: [(o.totalQuantity, o.conditions[0].price) for o in stops(ib)]  # noqa: E731
    assert moved() == [(4, 396.0), (3, 396.0)]
    assert ib.cancelled == []
    follow(api, clock, ib, 403.0)
    wait(lambda: moved() == [(4, 399.0), (3, 399.0)])
    assert trails(api)[0]["quantity"] == 7


def test_it_does_not_move_outside_regular_hours_and_goes_on_at_the_open(api, ib, clock):
    hold(ib)
    place(api)
    clock.advance(3 * 3600)  # 17:00 in New York

    follow(api, clock, ib, 410.0)
    settle()
    assert level(ib) == 396.0

    clock.advance(17 * 3600)  # 10:00 the next day
    # What traded after hours is not what the stop goes on from
    settle()
    assert level(ib) == 396.0
    follow(api, clock, ib, 402.0, expect=398.0)


def test_it_waits_for_the_underlying_to_get_to_its_start(api, ib, clock):
    hold(ib)
    assert place(api, start_price=405.0).json()["notice"].startswith(
        "Stop at TSLA ≤ 396.00; trails 4.00 behind once the price reaches 405.00"
    )

    follow(api, clock, ib, 403.0)
    settle()
    assert (level(ib), trails(api)[0]["state"]) == (396.0, "waiting")

    follow(api, clock, ib, 406.0, expect=402.0)


@pytest.mark.parametrize("how", ["edit", "line"])
def test_dragging_it_changes_the_distance_judged_by_the_underlying(api, ib, clock, how):
    hold(ib)
    place(api)

    def drag(price):
        if how == "edit":
            return api.put(f"/api/trail/{CALL.conId}", json={"quantity": 4, "stop": price})
        (trade,) = live(ib, "MKT")
        order = trade.order
        return api.put(f"/api/orders/{order.permId or order.orderId}/price", json={"price": price})

    assert "must be below" in drag(401.0).json()["error"]
    response = drag(390.0)

    assert response.status_code == 200, response.text
    assert level(ib) == 390.0
    assert trails(api)[0]["value"] == 10.0
    follow(api, clock, ib, 405.0, expect=395.0)


def test_a_stop_moved_elsewhere_pauses_it_until_resumed(api, ib, clock):
    hold(ib)
    place(api)
    (trade,) = live(ib, "MKT")

    def move():
        trade.order.conditions[0].price = 380.0
        ib.openOrderEvent.emit(trade)

    api.portal.call(move)
    wait(lambda: trails(api)[0]["state"] == "paused")
    assert (trails(api)[0]["pause_reason"], trails(api)[0]["stop"]) == ("moved", 380.0)
    assert api.post(f"/api/trail/{CALL.conId}/resume").status_code == 200
    follow(api, clock, ib, 402.0, expect=398.0)


def test_three_changes_turned_down_in_a_row_pause_it(api, ib, clock):
    hold(ib)
    place(api)
    ib.modification_error = (201, "Order rejected")

    follow(api, clock, ib, 402.0)
    for _ in range(2):
        settle()
        clock.advance(1)
    wait(lambda: trails(api)[0]["state"] == "paused")

    assert (trails(api)[0]["pause_reason"], level(ib)) == ("rejected", 396.0)


def test_a_new_stop_on_the_premium_ends_it(api, ib):
    hold(ib)
    place(api)

    response = api.post(
        f"/api/protect/{CALL.conId}", json={"kind": "stop", "price": 1.0, "quantity": 4}
    )

    assert response.status_code == 200, response.text
    assert trails(api) == []


def test_shares_have_no_underlying_trail(api, ib):
    spy = Stock("SPY", "SMART", "USD", conId=756733)
    ib.set_holding(spy, 10, market_price=101.5, average_cost=100.0)

    response = place(api, spy, price=99.0, quantity=10)

    assert response.status_code == 409
    assert "follows its share price" in response.json()["error"]
    assert ib.placed == []


def test_an_atr_trail_works_from_the_underlying_s_candles(api, ib, clock):
    # Twenty closed 5m candles of a range of 1 before NOW
    ib.session_bars = [
        bar((NOW - timedelta(minutes=5 * n)).isoformat(), 400.0, 400.5, 399.5, 400.0, 1000)
        for n in range(20, 0, -1)
    ]
    hold(ib)

    response = place(api, mode="atr")

    assert response.status_code == 200, response.text
    assert response.json()["distance"] == 2.0
    follow(api, clock, ib, 400.0, expect=398.0)
    assert {b.contract.symbol for b in ib.bar_streams} == {"TSLA"}


def test_a_trail_on_the_premium_over_it_follows_the_premium_from_then(api, ib, clock):
    hold(ib)
    place(api)
    body = {"quantity": 4, "source": "premium", "price": 2.0, "mode": "$"}

    response = api.post(f"/api/trail/{CALL.conId}", json=body)

    assert response.status_code == 200, response.text
    (trail,) = trails(api)
    assert (trail["source"], trail["stop"], trail["below"]) == ("premium", 2.0, True)
    # The underlying's line is let go of: the premium's is the one followed
    wait(lambda: "TSLA" not in ib.market_data)
    last(api, clock, ib, CALL.localSymbol, 5.0)
    wait(lambda: live(ib, "STP")[0].order.auxPrice == 3.5)


def test_it_is_not_handed_to_ib(api, ib):
    hold(ib)
    place(api)
    sent = len(ib.placed)

    response = api.post(f"/api/trail/{CALL.conId}/hand-to-ib", json={"quantity": 4})

    assert response.status_code == 409
    assert "Underlying stop" in response.json()["error"]
    assert len(ib.placed) == sent
