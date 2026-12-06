"""Changing the price of a live order from the contract chart (spec 32,
ticket 02, ADR 0007), through the API: the same order is resent with only its
price changed."""

import asyncio

import pytest
from conftest import until
from ib_async import Option, Order, Stock

CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)


@pytest.fixture
def live(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


@pytest.fixture
def master(live, ib):
    """The same client, once settings have made it the master (client ID 0)."""
    assert live.put("/api/settings", json={"ib_client_id": 0}).status_code == 204
    live.portal.call(until, lambda: len(ib.connections) == 2)
    return live


@pytest.fixture
def held(ib):
    """A long of 2 calls bought at 3.00 (IB's average cost is per contract)."""
    ib.accounts = ["DU815011"]
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)


def rest(ib, kind: str, price: float, action: str = "SELL", perm_id: int = 1, **fields):
    """An order of this client on the call, priced as its type says."""
    prices = {"lmtPrice": price} if kind == "LMT" else {"auxPrice": price}
    return ib.rest(
        CALL,
        Order(
            action=action, totalQuantity=2, orderType=kind, permId=perm_id, tif="GTC", **prices, **fields
        ),
    )


def change(client, trade, price):
    order = trade.order
    return client.put(f"/api/orders/{order.permId or order.orderId}/price", json={"price": price})


def test_a_take_profit_is_resent_with_only_its_price_changed(live, ib, held):
    target = rest(ib, "LMT", 4.0, parentId=77)

    response = change(live, target, 4.2)

    assert response.status_code == 200
    assert response.json() == {"order_id": target.order.orderId, "price": 4.2}
    [(contract, sent)] = ib.placed
    assert contract.conId == CALL.conId
    assert (sent.orderId, sent.action, sent.totalQuantity, sent.orderType, sent.parentId, sent.tif) == (
        target.order.orderId,
        "SELL",
        2,
        "LMT",
        77,
        "GTC",
    )
    assert sent.lmtPrice == 4.2
    assert sent.transmit is True


def test_a_stop_loss_changes_its_trigger(live, ib, held):
    stop = rest(ib, "STP", 2.0)

    assert change(live, stop, 2.5).status_code == 200
    assert ib.placed[0][1].auxPrice == 2.5
    assert stop.order.auxPrice == 2.5


def test_the_price_is_snapped_to_the_options_tick(live, ib, held):
    target = rest(ib, "LMT", 4.0)

    response = change(live, target, 4.204)

    assert response.json()["price"] == 4.2
    assert ib.placed[0][1].lmtPrice == 4.2


def test_only_the_dragged_order_is_sent_not_its_other_leg(live, ib, held):
    target = rest(ib, "LMT", 4.0, perm_id=1)
    stop = rest(ib, "STP", 2.0, perm_id=2)

    change(live, target, 4.5)

    assert [o.orderId for _, o in ib.placed] == [target.order.orderId]
    assert stop.order.auxPrice == 2.0


@pytest.mark.parametrize(("kind", "original", "price"), [("LMT", 4.0, 2.9), ("STP", 2.0, 3.1)])
def test_a_price_on_the_wrong_side_of_a_long_is_refused(live, ib, held, kind, original, price):
    order = rest(ib, kind, original)

    response = change(live, order, price)

    assert response.status_code == 409
    assert "take profit" in response.json()["error"] or "stop loss" in response.json()["error"]
    assert ib.placed == []


def test_the_sides_are_the_other_way_round_for_a_short(live, ib):
    ib.set_holding(CALL, -2, market_price=3.5, average_cost=300)
    target = rest(ib, "LMT", 2.0, "BUY")
    stop = rest(ib, "STP", 4.0, "BUY", perm_id=2)

    assert change(live, target, 3.1).status_code == 409
    assert change(live, stop, 2.9).status_code == 409
    assert change(live, target, 1.5).status_code == 200
    assert change(live, stop, 4.5).status_code == 200


def test_the_legs_of_a_bracket_not_yet_filled_are_judged_against_its_entry(live, ib):
    parent = ib.rest(CALL, Order(action="BUY", totalQuantity=2, orderType="LMT", lmtPrice=3.0, permId=1))
    target = rest(ib, "LMT", 4.0, perm_id=2, parentId=parent.order.orderId)

    assert change(live, target, 2.9).status_code == 409
    assert change(live, target, 3.5).status_code == 200


def test_a_price_of_zero_or_less_is_refused(live, ib, held):
    stop = rest(ib, "STP", 2.0)

    assert change(live, stop, 0).status_code == 409
    assert change(live, stop, -1).status_code == 409
    assert ib.placed == []


def test_a_market_order_has_no_price_to_change(live, ib, held):
    market = ib.rest(CALL, Order(action="SELL", totalQuantity=2, orderType="MKT", permId=5))

    response = change(live, market, 3.0)

    assert response.status_code == 409
    assert ib.placed == []


def test_an_order_of_another_application_is_refused_to_a_client_that_is_not_the_master(live, ib, held):
    other = rest(ib, "LMT", 4.0)
    other.order.clientId = 99
    ib.open_orders = [other]

    response = change(live, other, 4.2)

    assert response.status_code == 409
    assert "client ID 0" in response.json()["error"]
    assert ib.placed == []


def test_the_master_client_changes_the_orders_of_others(master, ib, held):
    other = rest(ib, "LMT", 4.0)
    other.order.clientId = 99
    ib.open_orders = [other]

    response = change(master, other, 4.2)

    assert response.status_code == 200
    assert other.order.lmtPrice == 4.2


def test_a_tws_order_with_no_id_cannot_be_changed_even_by_the_master(master, ib, held):
    tws = rest(ib, "LMT", 4.0)
    tws.order.clientId = 0
    tws.order.orderId = 0
    ib.open_orders = [tws]

    response = change(master, tws, 4.2)

    assert response.status_code == 409
    assert ib.placed == []


def test_an_order_that_is_gone_is_refused(live, ib, held):
    gone = rest(ib, "LMT", 4.0)
    gone.orderStatus.status = "Cancelled"

    response = change(live, gone, 4.2)

    assert response.status_code == 409
    assert "no longer open" in response.json()["error"]


def test_it_is_refused_when_ib_does_not_apply_it(live, ib, held, monkeypatch):
    monkeypatch.setattr("src.closing.CANCEL_ORDER_TIMEOUT_SECONDS", 0.2)
    ib.ignores_modifications = True
    target = rest(ib, "LMT", 4.0)

    response = change(live, target, 4.2)

    assert response.status_code == 409
    assert "did not confirm" in response.json()["error"]


def test_it_is_refused_when_ib_rejects_the_change(live, ib, held):
    target = rest(ib, "LMT", 4.0)
    ib.rejects_modifications = True

    response = change(live, target, 4.2)

    assert response.status_code == 409
    assert "rejected" in response.json()["error"]


def test_it_is_a_503_while_ib_is_down(live, ib, held):
    target = rest(ib, "LMT", 4.0)
    ib.connected = False

    assert change(live, target, 4.2).status_code == 503


def test_a_price_already_there_is_answered_without_asking_ib(live, ib, held):
    target = rest(ib, "LMT", 4.0)

    response = change(live, target, 4.004)  # snaps to what it already is

    assert response.status_code == 200
    assert response.json() == {"order_id": target.order.orderId, "price": 4.0}
    assert ib.placed == []


def test_it_is_confirmed_by_the_order_ib_hands_back_not_the_one_placeorder_returned(live, ib, held):
    ib.modifies_by_event = True
    target = rest(ib, "LMT", 4.0)

    response = change(live, target, 4.5)

    assert response.status_code == 200
    assert response.json()["price"] == 4.5


def test_an_ib_error_for_the_order_ends_the_wait_with_its_reason(live, ib, held):
    ib.ignores_modifications = True
    ib.modification_error = (110, "The price does not conform to the minimum price variation")
    target = rest(ib, "LMT", 4.0)

    response = change(live, target, 4.5)

    assert response.status_code == 409
    assert "minimum price variation" in response.json()["error"]


def test_a_warning_for_the_order_does_not_end_the_wait(live, ib, held):
    ib.modification_error = (399, "Order Message: price far from the market")
    target = rest(ib, "LMT", 4.0)

    assert change(live, target, 4.5).status_code == 200


def bracket(ib):
    """A long entry resting at 3.00 with its take profit at 4.00 and stop at 2.00."""
    parent = ib.rest(
        CALL, Order(action="BUY", totalQuantity=2, orderType="LMT", lmtPrice=3.0, permId=1, tif="GTC")
    )
    take = rest(ib, "LMT", 4.0, perm_id=2, parentId=parent.order.orderId)
    stop = rest(ib, "STP", 2.0, perm_id=3, parentId=parent.order.orderId)
    return parent, take, stop


@pytest.mark.parametrize("price", [4.5, 4.0, 2.0, 1.5])
def test_the_entry_of_a_bracket_is_not_moved_past_its_legs(live, ib, price):
    parent, take, stop = bracket(ib)

    response = change(live, parent, price)

    assert response.status_code == 409
    assert "take profit" in response.json()["error"] or "stop loss" in response.json()["error"]
    assert ib.placed == []


def test_the_entry_of_a_bracket_moves_between_its_legs(live, ib):
    parent, take, stop = bracket(ib)

    assert change(live, parent, 3.5).status_code == 200
    assert parent.order.lmtPrice == 3.5


def test_the_entry_of_a_short_bracket_is_judged_the_other_way_round(live, ib):
    parent = ib.rest(CALL, Order(action="SELL", totalQuantity=2, orderType="LMT", lmtPrice=3.0, permId=1))
    rest(ib, "LMT", 2.0, "BUY", perm_id=2, parentId=parent.order.orderId)
    rest(ib, "STP", 4.0, "BUY", perm_id=3, parentId=parent.order.orderId)

    assert change(live, parent, 1.5).status_code == 409
    assert change(live, parent, 4.5).status_code == 409
    assert change(live, parent, 3.4).status_code == 200


# Pinned by the same table in the frontend's orderLines.test.ts: the two snap alike
SNAPS = [(4.204, False, 4.2), (4.206, False, 4.21), (3.02, True, 3.0), (3.03, True, 3.05), (2.994, True, 2.99)]


@pytest.mark.parametrize(("raw", "index", "snapped"), SNAPS)
def test_the_snap_the_frontend_mirrors(raw, index, snapped):
    from src.options import on_tick, option_tick

    assert on_tick(raw, option_tick(raw, index)) == snapped


# Stock orders on the ticker chart (spec 34): the same path, a tick of 0.01
SHARES = Stock("SPY", "SMART", "USD", conId=756733)


@pytest.fixture
def shares(ib):
    """A long of 100 shares bought at 150.00 (a stock's average cost is per share)."""
    ib.accounts = ["DU815011"]
    ib.set_holding(SHARES, 100, market_price=151.0, average_cost=150.0)


def rest_shares(ib, kind: str, price: float, action: str = "SELL", perm_id: int = 1, **fields):
    prices = {"lmtPrice": price} if kind == "LMT" else {"auxPrice": price}
    return ib.rest(
        SHARES,
        Order(action=action, totalQuantity=100, orderType=kind, permId=perm_id, tif="GTC", **prices, **fields),
    )


def test_a_stock_take_profit_is_resent_with_its_price_snapped_to_a_cent(live, ib, shares):
    target = rest_shares(ib, "LMT", 150.2)

    response = change(live, target, 150.504)

    assert response.status_code == 200
    assert response.json() == {"order_id": target.order.orderId, "price": 150.5}
    [(contract, sent)] = ib.placed
    assert contract.conId == SHARES.conId
    assert (sent.action, sent.totalQuantity, sent.orderType, sent.lmtPrice) == ("SELL", 100, "LMT", 150.5)


def test_a_stock_stop_loss_changes_its_trigger(live, ib, shares):
    stop = rest_shares(ib, "STP", 148.0)

    assert change(live, stop, 148.55).status_code == 200
    assert ib.placed[0][1].auxPrice == 148.55


@pytest.mark.parametrize(("kind", "original", "price"), [("LMT", 152.0, 149.5), ("STP", 148.0, 150.5)])
def test_a_stock_price_on_the_wrong_side_of_a_long_is_refused(live, ib, shares, kind, original, price):
    order = rest_shares(ib, kind, original)

    response = change(live, order, price)

    assert response.status_code == 409
    assert "take profit" in response.json()["error"] or "stop loss" in response.json()["error"]
    assert ib.placed == []


def test_the_answer_does_not_wait_for_the_orders_to_be_refreshed(live, ib, held):
    target = rest(ib, "LMT", 4.0, parentId=77)
    answer = ib.reqAllOpenOrdersAsync
    asked = []

    async def once_then_never():
        """IB answers the change's own request, then leaves the refresh's hanging."""
        asked.append(1)
        if len(asked) > 1:
            await asyncio.Future()
        return await answer()

    ib.reqAllOpenOrdersAsync = once_then_never

    response = change(live, target, 4.2)

    assert response.status_code == 200
    assert len(asked) == 2  # the refresh did start, in the background
