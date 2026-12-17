"""Changing what a live order has left to fill (ADR 0019), through the API: the
order and the rest of its Bracket or OCA group are resent with only their
quantity changed."""

import pytest
from conftest import until
from ib_async import Option, Order

CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)


@pytest.fixture
def live(serve, ports, ib):
    ib.accounts = ["DU815011"]
    ib.set_account_value("NetLiquidationByCurrency", "10000")
    with serve(ports.listen()) as client:
        yield client


@pytest.fixture
def master(live, ib):
    assert live.put("/api/settings", json={"ib_client_id": 0}).status_code == 204
    live.portal.call(until, lambda: len(ib.connections) == 2)
    return live


@pytest.fixture
def held(ib):
    """A long of 5 calls bought at 3.00."""
    ib.accounts = ["DU815011"]
    ib.set_holding(CALL, 5, market_price=3.5, average_cost=300)


def rest(ib, kind="LMT", quantity=2, action="SELL", perm_id=1, **fields):
    prices = {"LMT": {"lmtPrice": 4.0}, "STP": {"auxPrice": 2.0}, "TRAIL": {"auxPrice": 0.5}}
    return ib.rest(
        CALL,
        Order(
            action=action, totalQuantity=quantity, orderType=kind, permId=perm_id, tif="GTC",
            **prices.get(kind, {}), **fields,
        ),
    )


def resize(client, trade, quantity):
    order = trade.order
    return client.put(
        f"/api/orders/{order.permId or order.orderId}/quantity", json={"quantity": quantity}
    )


def bracket(ib, quantity=2):
    """A Bracket whose entry still rests: a buy at 4.00 and its two legs."""
    entry = rest(ib, "LMT", quantity, "BUY", perm_id=1)
    parent = entry.order.orderId
    target = rest(ib, "LMT", quantity, perm_id=2, parentId=parent)
    stop = rest(ib, "STP", quantity, perm_id=3, parentId=parent)
    return entry, target, stop


def test_a_lone_exit_is_resent_with_only_its_quantity_changed(live, ib, held):
    target = rest(ib)

    response = resize(live, target, 4)

    assert response.status_code == 200
    assert response.json() == {"order_id": 1, "quantity": 4, "changed": [1]}
    [(_, sent)] = ib.placed
    assert (sent.orderId, sent.totalQuantity, sent.lmtPrice, sent.tif, sent.transmit) == (
        target.order.orderId, 4, 4.0, "GTC", True,
    )  # fmt: skip


def test_the_stop_and_take_profit_of_an_oca_group_change_together_stop_first(live, ib, held):
    target = rest(ib, "LMT", 5, perm_id=1, ocaGroup="BE-1", ocaType=1)
    stop = rest(ib, "STP", 5, perm_id=2, ocaGroup="BE-1", ocaType=1)

    assert resize(live, target, 2).status_code == 200

    assert [sent.orderType for _, sent in ib.placed] == ["STP", "LMT"]
    assert (target.order.totalQuantity, stop.order.totalQuantity) == (2, 2)


@pytest.mark.parametrize("quantity, order", [(3, [1, 3, 2]), (1, [3, 2, 1])])
def test_a_resting_bracket_changes_whole_whichever_order_is_edited(live, ib, quantity, order):
    assert live.put("/api/settings", json={"daily_loss_percent": 2}).status_code == 204
    entry, target, stop = bracket(ib)

    assert resize(live, target, quantity).status_code == 200

    assert [sent.permId for _, sent in ib.placed] == order
    assert {t.order.totalQuantity for t in (entry, target, stop)} == {quantity}


def test_an_entry_grows_only_while_the_daily_loss_limit_allows(live, ib):
    # None is set yet: nothing may be opened
    entry = rest(ib, "LMT", 2, "BUY")

    refused = resize(live, entry, 3)

    assert refused.status_code == 409
    assert "Daily Loss Limit" in refused.json()["error"]
    assert ib.placed == []
    # Shrinking is never refused
    assert resize(live, entry, 1).status_code == 200


def test_an_option_is_not_sold_to_open_in_a_larger_quantity(live, ib):
    sell = rest(ib)

    response = resize(live, sell, 3)

    assert response.status_code == 409
    assert "never sold to open" in response.json()["error"]


def test_an_exit_does_not_grow_past_the_holding(live, ib, held):
    target = rest(ib)

    response = resize(live, target, 6)

    assert response.status_code == 409
    assert "At most 5" in response.json()["error"]
    assert ib.placed == []


def test_other_exits_count_against_the_holding_a_group_once(live, ib, held):
    rest(ib, "LMT", 2, perm_id=7, ocaGroup="BE-1", ocaType=1)
    rest(ib, "STP", 2, perm_id=8, ocaGroup="BE-1", ocaType=1)
    target = rest(ib, "LMT", 1)

    response = resize(live, target, 4)

    assert response.status_code == 409
    assert "At most 3" in response.json()["error"]
    assert resize(live, target, 3).status_code == 200


def test_the_quantity_is_what_is_left_after_a_partial_fill(live, ib, held):
    target = rest(ib, "LMT", 4)
    target.orderStatus.filled = 1

    assert resize(live, target, 2).status_code == 200
    assert target.order.totalQuantity == 3


def test_a_partly_filled_open_is_refused(live, ib):
    entry, target, _ = bracket(ib)
    entry.orderStatus.filled = 1

    response = resize(live, target, 1)

    assert response.status_code == 409
    assert "partly filled" in response.json()["error"]
    assert ib.placed == []


@pytest.mark.parametrize("kind", ["LMT", "STP", "TRAIL"])
def test_an_exit_does_not_grow_beside_a_partly_filled_open(live, ib, held, kind):
    """Its legs protect what has filled already: both could fill."""
    target = rest(ib, kind, 2, perm_id=9)
    entry, *_ = bracket(ib, 5)
    entry.orderStatus.filled = 2

    response = resize(live, target, 3)

    assert (response.status_code, ib.placed) == (409, [])
    assert "has a partly filled Open" in response.json()["error"]
    # Shrinking is never refused
    assert resize(live, target, 1).status_code == 200


def test_nor_beside_one_of_another_application(live, ib, held):
    target = rest(ib, "STP", 2, perm_id=9)
    entry, *legs = bracket(ib, 5)
    entry.orderStatus.filled = 2
    for trade in (entry, *legs):
        trade.order.clientId = 99
    ib.open_orders = [target, entry, *legs]

    response = resize(live, target, 3)

    assert (response.status_code, ib.placed) == (409, [])
    assert "has a partly filled Open" in response.json()["error"]


def test_an_open_that_has_filled_nothing_or_has_no_legs_keeps_no_exit_from_growing(live, ib, held):
    target = rest(ib, "STP", 2, perm_id=9)
    bracket(ib, 5)
    rest(ib, "LMT", 5, "BUY", perm_id=10).orderStatus.filled = 2

    assert resize(live, target, 5).status_code == 200
    assert target.order.totalQuantity == 5


@pytest.mark.parametrize("quantity", [0, -1, 1.5])
def test_only_a_whole_quantity_of_at_least_one(live, ib, held, quantity):
    assert resize(live, rest(ib), quantity).status_code == 422
    assert ib.placed == []


def test_nothing_is_sent_if_one_of_the_group_is_another_applications(live, ib, held):
    target = rest(ib, "LMT", 5, perm_id=1, ocaGroup="g", ocaType=1)
    other = rest(ib, "STP", 5, perm_id=2, ocaGroup="g", ocaType=1)
    target.order.clientId = other.order.clientId = 99
    ib.open_orders = [target, other]

    response = resize(live, target, 2)

    assert response.status_code == 409
    assert "client ID 0" in response.json()["error"]
    assert ib.placed == []


def test_a_tws_order_with_no_id_cannot_be_resized(master, ib, held):
    tws = rest(ib)
    tws.order.clientId = tws.order.orderId = 0
    ib.open_orders = [tws]

    assert resize(master, tws, 1).status_code == 409
    assert ib.placed == []


def test_those_already_changed_are_put_back_when_ib_turns_one_down(live, ib, held):
    target = rest(ib, "LMT", 5, perm_id=1, ocaGroup="BE-1", ocaType=1)
    stop = rest(ib, "STP", 5, perm_id=2, ocaGroup="BE-1", ocaType=1)
    ib.modification_errors_for[target.order.orderId] = (201, "No")

    response = resize(live, target, 2)

    assert response.status_code == 409
    assert "No" in response.json()["error"]
    assert "put back" in response.json()["error"]
    assert (target.order.totalQuantity, stop.order.totalQuantity) == (5, 5)


def test_a_quantity_already_there_is_answered_without_asking_ib(live, ib, held):
    response = resize(live, rest(ib), 2)

    assert response.json()["changed"] == []
    assert ib.placed == []


def test_an_order_that_is_gone_is_refused(live, ib, held):
    gone = rest(ib)
    gone.orderStatus.status = "Cancelled"

    assert "no longer open" in resize(live, gone, 1).json()["error"]
