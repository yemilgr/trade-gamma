"""An option's Underlying stop that carries a target too (spec 75, ticket 04):
one market sell with two conditions joined by "or"."""

import pytest
from ib_async import IB, Order, PriceCondition
from test_protect import live
from test_trail_engine import api, last, settle, trails, wait  # noqa: F401
from test_underlying_stop import CALL, client, preview_of, rows, underlying_stop  # noqa: F401
from test_underlying_trail import PUT, follow, hold, place, tsla  # noqa: F401
from test_waiting_option import DRAWING, PUT as WAITING_PUT, preview, ready
from test_waiting_option import place as open_waiting

from src import protective
from src.companion_holdings import exits_followed, holdings_of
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
