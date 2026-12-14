"""Close and Close Half of a holding (spec 25, ticket 06), through the API."""

import asyncio
from datetime import UTC, datetime

import pytest
from conftest import make_trade
from ib_async import Option, Order, Stock

from src.closing import Closer
from src.refused import Refused
from src.rejections import Rejections

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


def leg(ib, contract, kind: str, quantity: int, action: str = "SELL", perm_id: int = 1, oca: str = "a"):
    """A leg of a Bracket resting from this client."""
    order = Order(
        action=action,
        totalQuantity=quantity,
        orderType=kind,
        permId=perm_id,
        ocaGroup=oca,
    )
    return ib.rest(contract, order)


def close(api, contract, quantity, half=False, percent=None):
    body = {"quantity": quantity, "half": half}
    if percent is not None:
        body["percent"] = percent
    return api.post(f"/api/close/{contract.conId}", json=body)


def sent(ib):
    """The market orders sent: (symbol, action, quantity)."""
    return [(c.symbol, o.action, o.totalQuantity) for c, o in ib.placed if o.orderType == "MKT"]


def test_close_flattens_a_long_after_cancelling_its_bracket(api, ib):
    ib.set_holding(SPY, 10)
    stop = leg(ib, SPY, "STP", 10)
    target = leg(ib, SPY, "LMT", 10)

    response = close(api, SPY, 10)

    assert response.status_code == 200
    assert response.json()["action"] == "SELL"
    assert response.json()["quantity"] == 10
    assert stop.isDone() and target.isDone()
    assert sent(ib) == [("SPY", "SELL", 10)]


def test_close_flattens_a_short_buying_it_back(api, ib):
    ib.set_holding(CALL, -3)

    assert close(api, CALL, -3).status_code == 200
    assert sent(ib) == [("SPY", "BUY", 3)]


def test_close_is_not_sent_if_ib_does_not_confirm_the_cancels(api, ib):
    ib.set_holding(SPY, 10)
    leg(ib, SPY, "STP", 10)
    ib.ignores_cancels = True

    response = close(api, SPY, 10)

    assert response.status_code == 409
    assert "confirm" in response.json()["error"]
    assert sent(ib) == []


def test_a_foreign_order_on_the_holding_refuses_with_its_reason(api, ib):
    ib.set_holding(SPY, 10)
    ib.open_orders = [make_trade(SPY, "SELL", 10, "STP", stop=640.0, perm_id=77)]

    for half in (False, True):
        response = close(api, SPY, 10, half)
        assert response.status_code == 409
        assert "STP [77]" in response.json()["error"]
    assert sent(ib) == []
    assert ib.cancelled == []


def test_an_order_of_the_other_side_does_not_refuse(api, ib):
    ib.set_holding(SPY, 10)
    ib.open_orders = [make_trade(SPY, "BUY", 10, "LMT", limit=600.0, perm_id=78)]

    assert close(api, SPY, 10).status_code == 200


@pytest.mark.parametrize("half", [False, True])
def test_a_holding_that_changed_since_the_dialog_is_refused(api, ib, half):
    ib.set_holding(SPY, 8)

    response = close(api, SPY, 10, half)

    assert response.status_code == 409
    assert "now 8" in response.json()["error"]
    assert sent(ib) == []


@pytest.mark.parametrize("half", [False, True])
def test_a_holding_no_longer_held_is_refused(api, ib, half):
    response = close(api, SPY, 10, half)

    assert response.status_code == 409
    assert "no longer held" in response.json()["error"]


def test_close_half_closes_half_rounded_up_and_shrinks_the_bracket(api, ib):
    ib.set_holding(SPY, 7)
    stop = leg(ib, SPY, "STP", 7)
    target = leg(ib, SPY, "LMT", 7)

    response = close(api, SPY, 7, half=True)

    assert response.status_code == 200
    assert response.json()["quantity"] == 4
    assert sent(ib) == [("SPY", "SELL", 4)]
    assert stop.order.totalQuantity == 3 and target.order.totalQuantity == 3


@pytest.mark.parametrize(
    "held, percent, amount", [(10, 30, 3), (3, 10, 1), (7, 90, 7), (10, 90, 9)]
)
def test_a_percent_close_rounds_up_and_shrinks_the_bracket(api, ib, held, percent, amount):
    ib.set_holding(SPY, held)
    stop = leg(ib, SPY, "STP", held)

    response = close(api, SPY, held, percent=percent)

    assert response.status_code == 200
    assert sent(ib) == [("SPY", "SELL", amount)]
    if amount < held:
        assert stop.order.totalQuantity == held - amount


def test_a_percent_close_of_a_short_buys(api, ib):
    ib.set_holding(SPY, -10)

    response = close(api, SPY, -10, percent=20)

    assert response.status_code == 200
    assert sent(ib) == [("SPY", "BUY", 2)]


def test_half_and_percent_together_are_refused(api, ib):
    ib.set_holding(SPY, 10)

    assert close(api, SPY, 10, half=True, percent=30).status_code == 422
    assert sent(ib) == []


def test_close_half_takes_the_excess_from_the_newest_bracket_first(api, ib):
    ib.set_holding(SPY, 10)
    old = [leg(ib, SPY, "STP", 6, perm_id=1, oca="a"), leg(ib, SPY, "LMT", 6, perm_id=1, oca="a")]
    new = [leg(ib, SPY, "STP", 4, perm_id=2, oca="b"), leg(ib, SPY, "LMT", 4, perm_id=2, oca="b")]

    assert close(api, SPY, 10, half=True).status_code == 200

    # 5 closed, 5 remain: the newest (4) is cancelled whole, the older shrinks by the 1 left over, to 5
    assert all(t.isDone() for t in new)
    assert [t.order.totalQuantity for t in old] == [5, 5]
    assert sent(ib) == [("SPY", "SELL", 5)]


def test_close_half_of_a_single_unit_is_a_close(api, ib):
    ib.set_holding(CALL, 1)
    stop = leg(ib, CALL, "STP", 1)

    response = close(api, CALL, 1, half=True)

    assert response.status_code == 200
    assert stop.isDone()
    assert sent(ib) == [("SPY", "SELL", 1)]


def test_close_half_of_a_short(api, ib):
    ib.set_holding(SPY, -5)

    assert close(api, SPY, -5, half=True).status_code == 200
    assert sent(ib) == [("SPY", "BUY", 3)]


def test_close_half_is_not_sent_if_the_bracket_does_not_shrink(api, ib):
    ib.set_holding(SPY, 10)
    stop = leg(ib, SPY, "STP", 10)
    ib.ignores_modifications = True

    response = close(api, SPY, 10, half=True)

    assert response.status_code == 409
    assert "shrinking" in response.json()["error"]
    assert sent(ib) == []
    assert stop.order.totalQuantity == 10


def test_close_half_refuses_a_partly_filled_open(api, ib):
    ib.set_holding(SPY, 10)
    stop = leg(ib, SPY, "STP", 10, action="BUY")
    stop.orderStatus.filled = 2

    response = close(api, SPY, 10, half=True)

    assert response.status_code == 409
    assert "partly filled" in response.json()["error"]
    assert sent(ib) == []


def test_neither_is_refused_for_risk(api, ib):
    # A daily loss far past any limit: nothing of the kind is looked at
    ib.set_daily_pnl(-100000)
    ib.set_holding(SPY, 2)

    assert close(api, SPY, 2).status_code == 200


def test_closing_needs_ib(api, ib):
    ib.set_holding(SPY, 2)
    ib.connected = False

    assert close(api, SPY, 2).status_code == 503


async def test_a_second_close_of_the_same_holding_while_one_runs_is_refused(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10)
    leg(ib, SPY, "STP", 10)
    ib.ignores_cancels = True
    gate = asyncio.Event()

    async def sleep(_):
        await gate.wait()

    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep)
    first = asyncio.create_task(closer.close(SPY.conId, 10, False))
    await asyncio.sleep(0.01)

    with pytest.raises(Refused, match="already being closed"):
        await closer.close(SPY.conId, 10, False)
    first.cancel()
    assert sent(ib) == []


async def test_the_guard_is_let_go_when_the_close_ends(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10)
    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=asyncio.sleep)

    await closer.close(SPY.conId, 10, False)
    ib.set_holding(SPY, 10)  # bought again
    await closer.close(SPY.conId, 10, False)

    assert len(sent(ib)) == 2


def test_a_fractional_holding_is_refused_not_truncated(api, ib):
    ib.set_holding(SPY, 2.5)

    response = close(api, SPY, 2.5)

    assert response.status_code == 409
    assert "whole" in response.json()["error"]
    assert sent(ib) == []


def test_close_routes_a_portfolio_contract_with_no_exchange(api, ib):
    """IB's portfolio sends no exchange; the order needs one (error 321)."""
    bare = Stock("RIOT", "", "USD", conId=4815)
    ib.set_holding(bare, 10)

    assert close(api, bare, 10, half=True).status_code == 200

    (contract, _), = [(c, o) for c, o in ib.placed if o.orderType == "MKT"]
    assert contract.exchange == "SMART"
    assert bare.exchange == ""


def test_close_order_says_its_tif(api, ib):
    """With no TIF TWS's order preset cancels the order (error 10349)."""
    ib.set_holding(SPY, 10)

    assert close(api, SPY, 10).status_code == 200

    (order,) = [o for _, o in ib.placed if o.orderType == "MKT"]
    assert order.tif == "DAY"


def test_an_unanswered_open_orders_request_does_not_leave_the_holding_locked(api, ib, quick_answers):
    """The first Close waited for ever on IB, and every one after it was
    refused as already closing."""
    ib.set_holding(SPY, 10)
    ib.open_orders_unanswered = True

    assert close(api, SPY, 10, half=True).status_code == 503

    ib.open_orders_unanswered = False
    assert close(api, SPY, 10, half=True).status_code == 200
    assert sent(ib) == [("SPY", "SELL", 5)]


@pytest.fixture
def live(serve, ports, ib):
    """A client of the app connected to IB, which cancelling needs."""
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


def cancel(client, trade):
    """Cancel from the orders list, which names an order by its permanent id."""
    order = trade.order
    return client.delete(f"/api/orders/{order.permId or order.orderId}")


def bracket(ib, contract):
    parent = ib.rest(contract, Order(action="BUY", totalQuantity=10, orderType="LMT", permId=1))
    stop = ib.rest(
        contract,
        Order(action="SELL", totalQuantity=10, orderType="STP", permId=2, parentId=parent.order.orderId),
    )
    target = ib.rest(
        contract,
        Order(action="SELL", totalQuantity=10, orderType="LMT", permId=3, parentId=parent.order.orderId),
    )
    return parent, stop, target


def test_cancelling_a_standalone_order_cancels_only_it(live, ib):
    one = leg(ib, SPY, "LMT", 5, perm_id=1, oca="")
    other = leg(ib, SPY, "LMT", 5, perm_id=2, oca="")

    response = cancel(live, one)

    assert response.status_code == 200
    assert one.isDone() and not other.isDone()


def test_cancelling_a_leg_cancels_its_whole_bracket(live, ib):
    parent, stop, target = bracket(ib, SPY)
    parent.orderStatus.status = "Filled"  # filled: only its two legs rest

    response = cancel(live, target)

    assert response.status_code == 200
    assert stop.isDone() and target.isDone()


def test_cancelling_one_of_two_orders_in_an_oca_group_takes_the_other(live, ib):
    # A Bracket put on a holding (spec 45): a stop and a take profit with no parent
    stop = leg(ib, SPY, "STP", 5, perm_id=1, oca="BE-756733-1")
    target = leg(ib, SPY, "LMT", 5, perm_id=2, oca="BE-756733-1")
    other = leg(ib, SPY, "LMT", 5, perm_id=3, oca="")

    assert cancel(live, target).status_code == 200
    assert stop.isDone() and target.isDone() and not other.isDone()


def test_cancelling_a_resting_parent_takes_its_legs(live, ib):
    parent, stop, target = bracket(ib, SPY)

    assert cancel(live, parent).status_code == 200
    assert parent.isDone() and stop.isDone() and target.isDone()


def test_an_order_of_another_application_is_cancelled_too(live, ib):
    other = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="LMT", permId=9))
    other.order.clientId = 99
    ib.open_orders = [other]

    assert cancel(live, other).status_code == 200
    assert other.isDone()


def test_a_tws_order_needs_the_master_client_to_be_cancelled(live, ib):
    tws = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="LMT", permId=9))
    tws.order.clientId = 0
    tws.order.orderId = 0
    ib.open_orders = [tws]

    response = cancel(live, tws)

    assert response.status_code == 409
    assert "client ID 0" in response.json()["error"]
    assert ib.cancelled == []


def test_an_order_that_is_gone_is_refused(live, ib):
    gone = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="LMT", permId=9))
    gone.orderStatus.status = "Cancelled"

    assert cancel(live, gone).status_code == 409


def test_cancel_is_refused_when_ib_does_not_confirm(live, ib, monkeypatch):
    monkeypatch.setattr("src.closing.CANCEL_ORDER_TIMEOUT_SECONDS", 0.2)
    ib.ignores_cancels = True
    resting = leg(ib, SPY, "LMT", 5)

    response = cancel(live, resting)

    assert response.status_code == 409
    assert "did not confirm" in response.json()["error"]


SHORT_SALE = "YOUR ORDER IS NOT ACCEPTED. MINIMUM OF 2000 EUR IS REQUIRED IN ORDER TO SELL SHORT"


def reject_markets_with_201(ib, times: int):
    """IB turns the next `times` market orders down with 201, a moment after
    they are sent, as it does while its risk check has the old legs."""
    place = ib.placeOrder

    def placeOrder(contract, order):
        trade = place(contract, order)
        nonlocal times
        if order.orderType == "MKT" and times > 0:
            times -= 1
            trade.orderStatus.status = "Inactive"
            asyncio.get_running_loop().call_soon(
                ib.errorEvent.emit, order.orderId, 201, SHORT_SALE, contract
            )
        return trade

    ib.placeOrder = placeOrder


async def half(ib, rejections):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10)
    leg(ib, SPY, "STP", 10)
    notices = []
    rejector = Rejections(
        ib, lambda: 11, notices.append, holds=lambda *a: closer.holds_rejection(*a)
    )
    rejector.start()

    async def sleep(_):
        await asyncio.sleep(0)

    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep, reject=rejector.report)
    await closer.close(SPY.conId, 10, True)
    await asyncio.gather(*closer._watchers)
    return notices


async def test_close_half_waits_after_shrinking_before_sending(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10)
    leg(ib, SPY, "STP", 10)
    pauses = []

    async def sleep(seconds):
        pauses.append(len(sent(ib)))
        await asyncio.sleep(0)

    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep)
    await closer.close(SPY.conId, 10, True)

    assert 0 in pauses  # slept with the market not yet sent


async def test_a_short_sale_rejection_of_a_close_half_is_resent_quietly(ib):
    reject_markets_with_201(ib, 1)

    notices = await half(ib, None)

    assert sent(ib) == [("SPY", "SELL", 5), ("SPY", "SELL", 5)]
    assert notices == []


async def test_a_close_half_is_resent_twice_at_most_and_then_reported(ib):
    reject_markets_with_201(ib, 5)

    notices = await half(ib, None)

    assert len(sent(ib)) == 3
    assert [n["code"] for n in notices] == [201]


async def test_a_close_half_with_no_shrink_is_not_resent(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10)
    reject_markets_with_201(ib, 1)
    notices = []
    rejector = Rejections(ib, lambda: 11, notices.append)
    rejector.start()
    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=asyncio.sleep)

    await closer.close(SPY.conId, 10, True)
    await asyncio.sleep(0.05)

    assert len(sent(ib)) == 1
    assert [n["code"] for n in notices] == [201]


def fills(trade, quantity: int):
    """IB reports that much of the order filled, all of it if it is its size."""
    trade.orderStatus.filled = quantity
    if quantity == trade.order.totalQuantity:
        trade.orderStatus.status = "Filled"


@pytest.mark.parametrize("filled", [10, 4])
def test_close_is_not_sent_if_the_stop_fills_while_it_is_cancelled(api, ib, monkeypatch, filled):
    ib.set_holding(SPY, 10)
    stop = leg(ib, SPY, "STP", 10)
    cancel = ib.cancelOrder

    def filled_first(order):
        cancel(order)
        stop.orderStatus.status = "Cancelled"
        fills(stop, filled)

    monkeypatch.setattr(ib, "cancelOrder", filled_first)

    response = close(api, SPY, 10)

    assert response.status_code == 409
    assert "filled" in response.json()["error"]
    assert sent(ib) == []


@pytest.mark.parametrize("half", [False, True])
def test_close_is_not_sent_if_the_stop_fills_while_the_orders_are_asked(api, ib, monkeypatch, half):
    ib.set_holding(SPY, 10)
    stop = leg(ib, SPY, "STP", 10)
    ask = ib.reqAllOpenOrdersAsync

    async def fills_meanwhile():
        fills(stop, 10)
        return await ask()

    monkeypatch.setattr(ib, "reqAllOpenOrdersAsync", fills_meanwhile)

    response = close(api, SPY, 10, half)

    assert response.status_code == 409
    assert "filled" in response.json()["error"]
    assert sent(ib) == []


def test_an_order_filled_before_the_close_does_not_refuse_it(api, ib):
    ib.set_holding(SPY, 10)
    entry = leg(ib, SPY, "LMT", 10, action="BUY")
    fills(entry, 10)

    assert close(api, SPY, 10).status_code == 200
    assert sent(ib) == [("SPY", "SELL", 10)]
