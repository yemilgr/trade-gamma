"""An option's Underlying stop that carries a target too (spec 75, ticket 04):
one market sell with two conditions joined by "or"."""

import copy

import pytest
from ib_async import IB, Order, OrderState, PriceCondition
from test_protect import live
from test_trail_engine import api, last, settle, trails, wait  # noqa: F401
from test_underlying_stop import CALL, client, preview_of, rows, underlying_stop  # noqa: F401
from test_underlying_trail import PUT, follow, hold, place, tsla  # noqa: F401
from test_waiting_option import DRAWING, PUT as WAITING_PUT, preview, ready
from test_waiting_option import place as open_waiting

from src import protective
from src.companion_holdings import exits_followed, holdings_of
from src.ib_conn import make_ib
from src.refused import Refused

TSLA_ID = 76792991
TARGET_MARK = "tk:underlying-stop+target"


def both(quantity=4, stop=396.0, target=402.0, right="C", **fields):
    """An Underlying stop with a target, as IB gives it back."""
    above = right == "P"
    return Order(
        action="SELL", orderType="MKT", totalQuantity=quantity, tif="GTC", orderRef=TARGET_MARK,
        conditions=[
            PriceCondition(isMore=above, price=stop, conId=TSLA_ID, exch="SMART", conjunction="o"),
            PriceCondition(isMore=not above, price=target, conId=TSLA_ID, exch="SMART"),
        ],
        **fields,
    )  # fmt: skip


def told(order: Order) -> list[tuple[bool, float, str]]:
    return [(c.isMore, c.price, c.conjunction) for c in order.conditions]


def the_order(ib) -> Order:
    (order,) = [t.order for t in live(ib, "MKT") if t.order.orderRef.startswith("tk:underlying")]
    return order


@pytest.fixture
def held(ib, client):
    """Four 400 calls held, with their stop at 396.00 and target at 402.00."""
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    return ib.rest(CALL, both(permId=1), "PreSubmitted")


# --- The order ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("drawn", "stop", "target"), [(None, (False, 395.5), (True, 402.0)), (WAITING_PUT, (True, 400.5), (False, 394.0))]
)
def test_a_waiting_option_s_stop_carries_its_target(serve, ports, ib, drawn, stop, target):
    with serve(ports.listen(), opt_budget_percent=10.0, daily_loss_percent=5.0) as client:
        ready(ib, client)

        response = open_waiting(client) if drawn is None else open_waiting(client, drawn)

    assert response.status_code == 200, response.text
    (_, buy), (_, sell) = ib.placed
    assert sell.orderRef == TARGET_MARK
    assert told(sell) == [(*stop, "o"), (*target, "a")]
    assert sell.parentId == buy.orderId


@pytest.mark.parametrize("right", ["C", "P"])
def test_stop_and_target_are_told_apart_by_side_and_right_not_by_order(right):
    order = both(stop=396.0 if right == "C" else 402.0, target=402.0 if right == "C" else 396.0, right=right)
    order.conditions.reverse()

    above = right == "P"
    assert protective.underlying_stop_of(order, right) == {
        "price": order.conditions[1].price, "above": above, "target": order.conditions[0].price,
    }  # fmt: skip
    moved = protective.at_underlying_price(order, right, 399.0, target=True)
    assert protective.underlying_stop_of(moved, right)["target"] == 399.0
    assert protective.underlying_price_of(moved, right) == protective.underlying_price_of(order, right)


@pytest.mark.parametrize("lost", [0, 1, 2])
def test_it_is_never_sent_with_a_condition_lost(lost):
    order = both()
    order.conditions = [c for n, c in enumerate(order.conditions) if n != lost and lost != 2]

    with pytest.raises(Refused, match="condition"):
        protective.send(IB(), CALL, order)


def test_two_conditions_on_the_same_side_aren_t_a_stop_and_a_target():
    order = both()
    order.conditions[1].isMore = False

    with pytest.raises(Refused, match="condition"):
        protective.send(IB(), CALL, order)


# --- What it says ----------------------------------------------------------------


def test_the_account_and_the_companion_give_the_target(client, ib, held):
    client.portal.call(ib.orderStatusEvent.emit, held)
    wait(lambda: rows(client))

    account = client.get("/api/account").json()

    assert rows(client) == {1: {"price": 396.0, "above": False, "target": 402.0}}
    (holding,) = holdings_of(account, "TSLA")
    assert holding["stops"] == [{"underlying_at_or_below": 396.0, "quantity": 4, "trailing": False}]
    assert holding["take_profits"] == [{"underlying_at_or_above": 402.0, "quantity": 4}]
    followed = exits_followed([holding], 398.0)
    assert (followed["stop"], followed["target"], followed["premium"]) == (396.0, 402.0, False)


# --- Changing it -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "conditions"),
    [
        ({"price": 397.0}, [(False, 397.0, "o"), (True, 402.0, "a")]),
        ({"price": 404.0, "target": True}, [(False, 396.0, "o"), (True, 404.0, "a")]),
    ],
)
def test_each_price_is_changed_alone(client, ib, held, body, conditions):
    response = client.put("/api/orders/1/price", json=body)

    assert response.status_code == 200, response.text
    assert told(the_order(ib)) == conditions


def test_the_target_stays_on_the_profit_side_of_the_underlying(client, ib, held):
    response = client.put("/api/orders/1/price", json={"price": 397.0, "target": True})

    assert response.status_code == 409
    assert "above" in response.json()["error"]
    assert ib.placed == []


def test_one_with_no_target_has_none_to_change(client, ib):
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    ib.rest(CALL, underlying_stop(permId=1), "PreSubmitted")

    response = client.put("/api/orders/1/price", json={"price": 402.0, "target": True})

    assert response.status_code == 409
    assert "target" in response.json()["error"]


@pytest.mark.parametrize(
    ("body", "words"),
    [
        # The entry, at 396.00 with TSLA at 398, waits for a fall
        ({"price": 397.0}, "below $396.00"),
        ({"price": 397.0, "target": True}, "above $398.00"),
    ],
)
def test_a_waiting_entry_s_stop_and_target_stay_on_their_sides_of_it(serve, ports, ib, body, words):
    with serve(ports.listen(), opt_budget_percent=10.0, daily_loss_percent=5.0) as client:
        ready(ib, client)
        assert open_waiting(client).status_code == 200
        stop = ib.my_trades[1].order

        response = client.put(f"/api/orders/{stop.orderId}/price", json=body)

    assert response.status_code == 409
    assert words in response.json()["error"]


@pytest.mark.parametrize("half", [False, True])
def test_a_close_half_and_a_changed_quantity_keep_both(client, ib, held, half):
    if half:
        response = client.post(f"/api/close/{CALL.conId}", json={"quantity": 4, "half": True})
    else:
        response = client.put("/api/orders/1/quantity", json={"quantity": 3})

    assert response.status_code == 200, response.text
    order = the_order(ib)
    assert order.totalQuantity == (2 if half else 3)
    assert (order.orderRef, told(order)) == (TARGET_MARK, [(False, 396.0, "o"), (True, 402.0, "a")])


def test_a_moved_underlying_stop_keeps_the_target(client, ib, held):
    body = {"kind": "underlying_stop", "price": 397.0}
    seen = client.get(f"/api/protect/{CALL.conId}", params=body).json()
    assert (seen["action"], seen["drops_targets"]) == ("move", [])

    response = client.post(f"/api/protect/{CALL.conId}", json={"quantity": 4, **body})

    assert response.status_code == 200, response.text
    assert told(the_order(ib)) == [(False, 397.0, "o"), (True, 402.0, "a")]


def test_a_trail_on_the_underlying_keeps_the_target(api, ib, clock):
    hold(ib)
    ib.rest(CALL, both(permId=1, stop=394.0, target=410.0), "PreSubmitted")

    assert place(api, price=396.0).status_code == 200
    follow(api, clock, ib, 402.0)
    wait(lambda: the_order(ib).conditions[0].price == 398.0)

    assert told(the_order(ib)) == [(False, 398.0, "o"), (True, 410.0, "a")]


# --- Dropping it -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("break-even-stop", {}),
        ("break-even-trail", {}),
        ("protect", {"kind": "stop", "price": 2.0}),
        ("protect", {"kind": "trail", "price": 2.0}),
    ],
)
def test_a_stop_on_the_contract_drops_the_target_and_says_so_first(client, ib, held, path, body):
    seen = preview_of(client, path, body)
    assert seen["drops_targets"] == [402.0]

    response = client.post(f"/api/{path}/{CALL.conId}", json={"quantity": 4, **body})

    assert response.status_code == 200, response.text
    assert "and its target at 402.00" in response.json()["notice"]
    assert held.isDone()


def test_an_underlying_stop_over_other_orders_drops_the_target_too(client, ib, held):
    ib.rest(CALL, Order(action="SELL", orderType="STP", totalQuantity=4, auxPrice=1.0, tif="GTC", permId=2))
    body = {"kind": "underlying_stop", "price": 397.0}

    seen = client.get(f"/api/protect/{CALL.conId}", params=body).json()

    assert seen["drops_targets"] == [402.0]
    response = client.post(f"/api/protect/{CALL.conId}", json={"quantity": 4, **body})
    assert response.status_code == 200, response.text
    assert "and its target at 402.00" in response.json()["notice"]


def test_a_preview_with_no_target_drops_none(client, ib):
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)

    assert preview_of(client, "protect", {"kind": "stop", "price": 2.0})["drops_targets"] == []
    assert preview_of(client, "break-even-stop", {})["drops_targets"] == []


# --- A take profit put on a holding (spec 76) -----------------------------------

PROFIT_MARK = "tk:underlying-target"
TARGET = {"kind": "underlying_target", "price": 402.0}


def put(client, body, quantity=4):
    return client.post(f"/api/protect/{CALL.conId}", json={"quantity": quantity, **body})


def premium(order_type, permId, **prices):
    return Order(action="SELL", orderType=order_type, totalQuantity=4, tif="GTC", permId=permId, **prices)


@pytest.fixture
def bare(ib, client):
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)


def test_with_no_stop_it_sells_at_market_at_the_target(client, ib, bare):
    seen = client.get(f"/api/protect/{CALL.conId}", params=TARGET).json()
    assert (seen["eligible"], seen["action"], seen["cancels"]) == (True, "create", [])

    response = put(client, TARGET)

    assert response.status_code == 200, response.text
    assert response.json()["notice"].startswith("Take profit at TSLA ≥ 402.00")
    order = the_order(ib)
    assert (order.orderRef, told(order)) == (PROFIT_MARK, [(True, 402.0, "a")])
    assert (order.action, order.totalQuantity, order.tif, order.ocaGroup) == ("SELL", 4, "GTC", "")
    client.portal.call(ib.orderStatusEvent.emit, ib.my_trades[0])
    wait(lambda: rows(client))
    assert list(rows(client).values()) == [{"price": None, "above": False, "target": 402.0}]
    (holding,) = holdings_of(client.get("/api/account").json(), "TSLA")
    assert holding["stops"] == []
    assert holding["take_profits"] == [{"underlying_at_or_above": 402.0, "quantity": 4}]


@pytest.mark.parametrize("target", [398.0, 397.0])
def test_a_target_that_would_fire_at_once_is_refused(client, ib, bare, target):
    response = put(client, {**TARGET, "price": target})

    assert response.status_code == 409
    assert "above" in response.json()["error"]
    assert ib.placed == []


def test_it_goes_into_the_stop_there_is(client, ib, bare):
    stop = ib.rest(CALL, underlying_stop(permId=1), "PreSubmitted")
    assert client.get(f"/api/protect/{CALL.conId}", params=TARGET).json()["action"] == "add"

    response = put(client, TARGET)

    assert response.status_code == 200, response.text
    order = the_order(ib)
    assert (order.orderRef, told(order)) == (TARGET_MARK, [(False, 396.0, "o"), (True, 402.0, "a")])
    # IB takes no condition more in a live order: another one takes its place
    assert stop.isDone() and order.orderId != stop.order.orderId
    assert (order.totalQuantity, order.tif, order.ocaGroup) == (4, "GTC", "")
    assert "cancelled and sent again" in response.json()["notice"]


def test_placed_again_it_moves(client, ib, held):
    response = put(client, {**TARGET, "price": 404.0})

    assert response.status_code == 200, response.text
    assert told(the_order(ib)) == [(False, 396.0, "o"), (True, 404.0, "a")]


def test_a_stop_goes_into_a_target_alone(client, ib, bare):
    assert put(client, TARGET).status_code == 200

    response = put(client, {"kind": "underlying_stop", "price": 396.0})

    assert response.status_code == 200, response.text
    assert response.json()["action"] == "add"
    order = the_order(ib)
    assert (order.orderRef, told(order)) == (TARGET_MARK, [(False, 396.0, "o"), (True, 402.0, "a")])


def test_it_replaces_a_take_profit_on_the_premium(client, ib, bare):
    old = ib.rest(CALL, premium("LMT", 2, lmtPrice=6.0))
    seen = client.get(f"/api/protect/{CALL.conId}", params=TARGET).json()
    assert (seen["action"], seen["cancels"]) == ("replace", ["take profit"])

    assert put(client, TARGET).status_code == 200

    assert old.isDone()
    assert told(the_order(ib)) == [(True, 402.0, "a")]


@pytest.mark.parametrize(
    ("order_type", "prices"), [("STP", {"auxPrice": 1.0}), ("TRAIL", {"auxPrice": 0.5, "trailStopPrice": 3.0})]
)
def test_a_stop_on_the_premium_refuses_it(client, ib, bare, order_type, prices):
    old = ib.rest(CALL, premium(order_type, 2, **prices))

    response = put(client, TARGET)

    assert response.status_code == 409
    assert "Alt+S" in response.json()["error"]
    assert not old.isDone() and ib.placed == []


def answer_two_conditions(ib, monkeypatch, answer):
    """What the fake IB does with a new order of two conditions."""
    place_order = ib.placeOrder

    def placing(contract, order):
        trade = place_order(contract, order)
        if len(order.conditions) == 2:
            answer(trade)
        return trade

    monkeypatch.setattr(ib, "placeOrder", placing)


@pytest.mark.parametrize(
    "answer",
    [
        lambda trade: setattr(trade.orderStatus, "status", "Inactive"),
        # It takes the order, with one condition less
        lambda trade: setattr(trade.order, "conditions", trade.order.conditions[:1]),
    ],
)
def test_if_ib_doesn_t_take_both_conditions_the_stop_is_put_back(client, ib, bare, monkeypatch, answer):
    stop = ib.rest(CALL, underlying_stop(permId=1), "PreSubmitted")
    answer_two_conditions(ib, monkeypatch, answer)

    response = put(client, TARGET)

    assert response.status_code == 409
    assert "take profit" in response.json()["error"] and "put back" in response.json()["error"]
    back = the_order(ib)
    assert stop.isDone() and back.orderId != stop.order.orderId
    assert (back.orderRef, told(back)) == ("tk:underlying-stop", [(False, 396.0, "a")])


@pytest.mark.parametrize(
    ("conditions", "right", "mark"),
    [
        ([(False, 396.0)], "C", "tk:underlying-stop"),
        ([(True, 402.0)], "C", PROFIT_MARK),
        ([(True, 400.0)], "P", "tk:underlying-stop"),
        ([(False, 394.0)], "P", PROFIT_MARK),
        ([(False, 396.0), (True, 402.0)], "C", TARGET_MARK),
        # Every condition lost: the mark stays, and so it is never sent
        ([], "C", TARGET_MARK),
    ],
)
def test_an_order_ib_marked_apart_from_its_conditions_is_read_by_them(conditions, right, mark):
    # What IB was seen to do: it takes the new mark and not the added condition
    wrapper = make_ib().wrapper
    contract = CALL if right == "C" else PUT
    order = Order(orderId=5, clientId=1, permId=9, action="SELL", orderType="MKT", orderRef="tk:underlying-stop")
    wrapper.openOrder(5, contract, order, OrderState(status="PreSubmitted"))
    echoed = copy.copy(order)
    echoed.orderRef = TARGET_MARK
    echoed.conditions = [
        PriceCondition(isMore=more, price=price, conId=TSLA_ID, exch="SMART") for more, price in conditions
    ]

    wrapper.openOrder(5, contract, echoed, OrderState(status="PreSubmitted"))

    (trade,) = wrapper.trades.values()
    assert trade.order.orderRef == mark


@pytest.mark.parametrize("target_only", [False, True])
def test_cancelling_a_target_alone_cancels_the_order(client, ib, bare, target_only):
    order = ib.rest(CALL, underlying_stop(ref=PROFIT_MARK, price=402.0, permId=1), "PreSubmitted")
    order.order.conditions[0].isMore = True

    response = client.delete("/api/orders/1", params={"target": target_only})

    assert response.status_code == 200, response.text
    assert order.isDone()


def test_its_price_is_the_target_s_and_it_has_no_stop_to_move(client, ib, bare):
    assert put(client, TARGET).status_code == 200
    order_id = the_order(ib).orderId

    moved = client.put(f"/api/orders/{order_id}/price", json={"price": 405.0, "target": True})
    stop = client.put(f"/api/orders/{order_id}/price", json={"price": 396.0})

    assert moved.status_code == 200, moved.text
    assert stop.status_code == 409
    assert told(the_order(ib)) == [(True, 405.0, "a")]


def test_a_stop_on_the_contract_replaces_a_target_alone_and_says_so(client, ib, bare):
    assert put(client, TARGET).status_code == 200
    seen = preview_of(client, "protect", {"kind": "stop", "price": 2.0})
    assert (seen["replaces_underlying"], seen["drops_targets"]) == ([], [402.0])

    response = put(client, {"kind": "stop", "price": 2.0})

    assert response.status_code == 200, response.text
    assert "replaces the underlying take profit at 402.00" in response.json()["notice"]


def test_a_take_profit_on_the_premium_is_refused_beside_a_target_alone(client, ib, bare):
    assert put(client, TARGET).status_code == 200

    response = put(client, {"kind": "take_profit", "price": 6.0})

    assert response.status_code == 409
    assert "take profit on the underlying" in response.json()["error"]


def test_a_trail_placed_over_a_target_alone_gives_it_a_stop_and_keeps_it(api, ib, clock):
    hold(ib)
    ib.rest(
        CALL,
        Order(
            action="SELL", orderType="MKT", totalQuantity=4, tif="GTC", orderRef=PROFIT_MARK, permId=1,
            conditions=[PriceCondition(isMore=True, price=410.0, conId=TSLA_ID, exch="SMART")],
        ),
        "PreSubmitted",
    )  # fmt: skip

    response = place(api, price=396.0)

    assert response.status_code == 200, response.text
    follow(api, clock, ib, 402.0)
    wait(lambda: the_order(ib).conditions[0].price == 398.0)
    assert told(the_order(ib)) == [(False, 398.0, "o"), (True, 410.0, "a")]
