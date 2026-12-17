"""An order the app sends again (adopted beside a new one, shrunk, resized,
moved or put back) is the same order: its conditions and its reference go with
it (spec 69, ticket 01, ADR 0028), through the API. Without its condition a
conditional sell would sell at once."""

import pytest
from ib_async import Option, Order, PriceCondition

CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)
CONDITION = {"isMore": False, "price": 640.0, "conId": 756733, "exch": "SMART"}


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    with serve(ports.listen()) as client:
        yield client


def rest(ib, kind="STP", quantity=4, action="SELL", perm_id=1, **fields):
    price = {"lmtPrice": 5.0} if kind == "LMT" else {"auxPrice": 2.0}
    return ib.rest(
        CALL,
        Order(
            action=action, totalQuantity=quantity, orderType=kind, permId=perm_id, tif="GTC",
            **price, **fields,
        ),
    )


@pytest.fixture
def conditional(ib):
    """A stop on the holding that also waits for SPY to be at 640 or below."""
    return rest(
        ib,
        orderRef="mine",
        conditions=[PriceCondition(**CONDITION)],
        conditionsIgnoreRth=True,
        conditionsCancelOrder=True,
    )


def sent_again(ib, kind="STP"):
    return [order for _, order in ib.placed if order.orderType == kind]


def assert_same_order(sent, resting):
    assert sent.conditions == [PriceCondition(**CONDITION)]
    assert (sent.conditionsIgnoreRth, sent.conditionsCancelOrder) == (True, True)
    assert sent.orderRef == "mine"
    # What is changed on the one sent leaves the resting one as it was
    sent.conditions[0].price = 1.0
    sent.conditions.append(PriceCondition())
    assert resting.order.conditions == [PriceCondition(**CONDITION)]


def protect(api, kind, price):
    return api.post(
        f"/api/protect/{CALL.conId}", json={"kind": kind, "price": price, "quantity": 4}
    )


def test_adopted_beside_a_new_take_profit(api, ib, conditional):
    assert protect(api, "take_profit", 5.0).status_code == 200

    [stop] = sent_again(ib)
    assert stop.orderId != conditional.order.orderId
    assert_same_order(stop, conditional)


def test_put_back_when_what_replaces_it_is_turned_down(api, ib, conditional):
    ib.placement_errors["TRAIL"] = (201, "no margin")

    response = protect(api, "trail", 3.0)

    assert response.status_code == 409 and "put back" in response.json()["error"]
    [stop] = sent_again(ib)
    assert_same_order(stop, conditional)


def test_shrunk_by_close_half(api, ib, conditional):
    response = api.post(f"/api/close/{CALL.conId}", json={"quantity": 4, "half": True})

    assert response.status_code == 200
    [stop] = sent_again(ib)
    assert (stop.orderId, stop.totalQuantity) == (conditional.order.orderId, 2)
    assert_same_order(stop, conditional)


def test_resized(api, ib, conditional):
    assert api.put("/api/orders/1/quantity", json={"quantity": 3}).status_code == 200

    [stop] = sent_again(ib)
    assert stop.totalQuantity == 3
    assert_same_order(stop, conditional)


def test_moved_by_its_line(api, ib, conditional):
    assert api.put("/api/orders/1/price", json={"price": 2.5}).status_code == 200

    [stop] = sent_again(ib)
    assert stop.auxPrice == 2.5
    assert_same_order(stop, conditional)


def test_moved_by_placing_the_stop_again(api, ib, conditional):
    assert protect(api, "stop", 2.5).status_code == 200

    [stop] = sent_again(ib)
    assert stop.auxPrice == 2.5
    assert_same_order(stop, conditional)


def test_moved_back_when_another_stop_is_turned_down(api, ib, conditional):
    other = rest(ib, perm_id=2)
    ib.modification_errors_for[other.order.orderId] = (201, "no")

    assert protect(api, "stop", 2.5).status_code == 409

    moved, back = [o for o in sent_again(ib) if o.orderId == conditional.order.orderId]
    assert (moved.auxPrice, back.auxPrice) == (2.5, 2.0)
    assert_same_order(back, conditional)


def test_a_bracket_leg_sent_again_does_not_take_the_open_s_reference(api, ib):
    """The fill marks tell an Open by it."""
    rest(ib, parentId=7)

    assert protect(api, "take_profit", 5.0).status_code == 200

    [stop] = sent_again(ib)
    assert stop.orderRef == ""


def test_an_open_s_entry_resized_is_still_the_open(api, ib):
    rest(ib, "LMT", action="BUY", orderRef="tk:open")

    assert api.put("/api/orders/1/quantity", json={"quantity": 3}).status_code == 200

    [entry] = sent_again(ib, "LMT")
    assert (entry.totalQuantity, entry.orderRef) == (3, "tk:open")
