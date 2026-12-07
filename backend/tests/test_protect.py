"""Protective orders from the chart (spec 37, ticket 01, ADR 0010), through the API."""

import asyncio
from datetime import UTC, datetime

import pytest
from conftest import make_trade
from ib_async import Option, Order, Stock

from src.closing import Closer
from src.refused import Refused

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


@pytest.fixture
def events(ib):
    """What was sent to IB, in order: ('place', type, id), ('cancel', type, id)."""
    log = []
    place, cancel = ib.placeOrder, ib.cancelOrder

    def placing(contract, order):
        log.append(("place", order.orderType, order.orderId))
        return place(contract, order)

    def cancelling(order):
        log.append(("cancel", order.orderType, order.orderId))
        return cancel(order)

    ib.placeOrder, ib.cancelOrder = placing, cancelling
    return log


def leg(ib, contract, kind, quantity, action="SELL", perm_id=1, price=0.0, oca="a"):
    order = Order(
        action=action,
        totalQuantity=quantity,
        orderType=kind,
        permId=perm_id,
        ocaGroup=oca,
        lmtPrice=price if kind == "LMT" else 0.0,
        auxPrice=price if kind in ("STP", "TRAIL") else 0.0,
    )
    if kind == "TRAIL":
        order.trailStopPrice = price + 1
    return ib.rest(contract, order)


def protect(api, contract, kind, price, quantity):
    return api.post(
        f"/api/protect/{contract.conId}", json={"kind": kind, "price": price, "quantity": quantity}
    )


def preview(api, contract, kind, price):
    return api.get(f"/api/protect/{contract.conId}", params={"kind": kind, "price": price})


def new_orders(ib, kind):
    return [o for _, o in ib.placed if o.orderType == kind and o.orderId >= 100]


def exposure(ib, action="SELL"):
    """What the live closing orders could close at most: an OCA group counts
    once (its largest), an order outside any group on its own."""
    groups: dict[str, int] = {}
    alone = 0
    for trade in ib.openTrades():
        order = trade.order
        if order.action != action:
            continue
        if order.ocaGroup:
            groups[order.ocaGroup] = max(groups.get(order.ocaGroup, 0), order.totalQuantity)
        else:
            alone += order.totalQuantity
    return alone + sum(groups.values())


def live(ib, kind):
    return [t for t in ib.openTrades() if t.order.orderType == kind]


def revised(ib, *trades):
    """Whether any of these resting orders was sent again with its own id."""
    ids = {t.order.orderId for t in trades}
    return any(o.orderId in ids for _, o in ib.placed)


def ours(group):
    return group.startswith(f"BE-{SPY.conId}-")


def long_spy(ib, last=101.5):
    ib.set_holding(SPY, 10, market_price=last, average_cost=100.0)


# --- Stop ---------------------------------------------------------------------


def test_with_no_stop_a_gtc_stop_covers_the_whole_holding_at_the_clicked_price(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "stop", 99.0, 10)

    assert response.status_code == 200
    (stop,) = new_orders(ib, "STP")
    assert (stop.action, stop.totalQuantity, stop.auxPrice) == ("SELL", 10, 99.0)
    assert stop.tif == "GTC"
    assert stop.outsideRth is False
    assert stop.transmit is True
    body = response.json()
    assert (body["action"], body["kind"], body["price"]) == ("create", "stop", 99.0)
    assert "99.00" in body["notice"]


def test_a_click_off_the_tick_is_snapped(api, ib):
    long_spy(ib)

    assert protect(api, SPY, "stop", 99.004, 10).json()["price"] == 99.0


def test_a_short_gets_its_stop_above_the_market_with_a_buy(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)

    response = protect(api, SPY, "stop", 101.0, -10)

    assert response.status_code == 200
    (stop,) = new_orders(ib, "STP")
    assert (stop.action, stop.auxPrice) == ("BUY", 101.0)


def test_a_stop_above_the_average_but_below_the_market_is_valid(api, ib):
    long_spy(ib, last=105.0)

    assert protect(api, SPY, "stop", 103.0, 10).status_code == 200


def test_a_stop_on_the_wrong_side_of_the_market_is_refused_and_nothing_is_sent(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "stop", 102.0, 10)

    assert response.status_code == 409
    assert "below the market" in response.json()["error"]
    assert ib.placed == []


def test_a_stop_less_than_a_tick_from_the_market_is_refused(api, ib):
    long_spy(ib)

    assert protect(api, SPY, "stop", 101.5, 10).status_code == 409
    assert protect(api, SPY, "stop", 101.49, 10).status_code == 200


def test_a_short_stop_below_the_market_is_refused(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)

    response = protect(api, SPY, "stop", 98.0, -10)

    assert response.status_code == 409
    assert "above the market" in response.json()["error"]


def test_existing_stop_legs_are_moved_and_the_take_profit_is_left_alone(api, ib, events):
    long_spy(ib)
    first = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    second = leg(ib, SPY, "STP", 4, price=94.0, perm_id=2, oca="b")
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=3)

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 200
    assert (first.order.auxPrice, second.order.auxPrice) == (98.0, 98.0)
    assert (first.order.ocaGroup, second.order.ocaGroup) == ("a", "b")
    assert (target.order.lmtPrice, target.order.ocaGroup) == (110.0, "a")
    assert len(ib.my_trades) == 3  # nothing new rests
    assert [(w, k) for w, k, _ in events] == [("place", "STP"), ("place", "STP")]
    body = response.json()
    assert (body["action"], body["order_ids"], body["uncovered"]) == ("move", [1, 2], 0)


def test_a_stop_can_be_moved_towards_the_loss_side(api, ib):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=99.0)

    assert protect(api, SPY, "stop", 95.0, 10).status_code == 200
    assert stop.order.auxPrice == 95.0


def test_legs_covering_less_than_the_holding_say_how_much_is_uncovered(api, ib):
    long_spy(ib)
    leg(ib, SPY, "STP", 6, price=95.0)

    body = protect(api, SPY, "stop", 98.0, 10).json()

    assert body["uncovered"] == 4
    assert "4 of 10" in body["notice"]


def test_a_stop_created_alone_is_born_in_a_group_of_its_own(api, ib):
    long_spy(ib)

    assert protect(api, SPY, "stop", 99.0, 10).status_code == 200
    (stop,) = live(ib, "STP")
    assert ours(stop.order.ocaGroup)
    assert stop.order.ocaType == 1


def test_a_created_stop_adopts_an_ungrouped_take_profit(api, ib, events):
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0, oca="")

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 200
    assert target.isDone()
    (stop,) = live(ib, "STP")
    (limit,) = live(ib, "LMT")
    assert limit.order.lmtPrice == 110.0
    assert (limit.order.tif, limit.order.parentId) == ("GTC", 0)
    assert stop.order.ocaGroup == limit.order.ocaGroup
    assert ours(stop.order.ocaGroup)
    assert (stop.order.ocaType, limit.order.ocaType) == (1, 1)
    # Cancelled first, then the stop side before the take profit
    assert [(w, k) for w, k, _ in events] == [("cancel", "LMT"), ("place", "STP"), ("place", "LMT")]
    assert not revised(ib, target)
    assert exposure(ib) == 10


def test_a_created_stop_adopts_a_take_profit_in_a_foreign_group(api, ib):
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0, oca="a")

    assert protect(api, SPY, "stop", 98.0, 10).status_code == 200
    assert target.isDone()
    (limit,) = live(ib, "LMT")
    assert ours(limit.order.ocaGroup)
    assert not revised(ib, target)


def test_a_second_order_resends_the_first_and_both_are_born_in_a_new_group(api, ib, events):
    long_spy(ib)
    assert protect(api, SPY, "stop", 98.0, 10).status_code == 200
    (stop,) = live(ib, "STP")
    events.clear()

    assert protect(api, SPY, "take_profit", 106.0, 10).status_code == 200

    (limit,) = live(ib, "LMT")
    (resent,) = live(ib, "STP")
    assert stop.isDone()
    assert limit.order.ocaGroup == resent.order.ocaGroup
    assert [(w, k) for w, k, _ in events] == [("cancel", "STP"), ("place", "STP"), ("place", "LMT")]
    assert exposure(ib) == 10


@pytest.mark.parametrize(
    "first, first_price, second, second_price",
    [("STP", 98.0, "take_profit", 106.0), ("LMT", 106.0, "stop", 98.0)],
)
def test_the_pair_takes_the_quantity_of_the_order_already_there(
    api, ib, first, first_price, second, second_price
):
    long_spy(ib)
    leg(ib, SPY, first, 6, price=first_price)

    assert preview(api, SPY, second, second_price).json()["size"] == 6
    body = protect(api, SPY, second, second_price, 10).json()

    (stop,), (limit,) = live(ib, "STP"), live(ib, "LMT")
    assert stop.order.totalQuantity == limit.order.totalQuantity == 6
    assert stop.order.ocaGroup == limit.order.ocaGroup
    assert body["uncovered"] == 4
    assert "4 of 10 SPY are not covered by it" in body["notice"]


def test_a_bracket_take_profit_whose_parent_filled_is_resent_without_its_parent(api, ib):
    long_spy(ib)
    parent = ib.rest(SPY, Order(action="BUY", totalQuantity=10, orderType="LMT", lmtPrice=100.0))
    parent.orderStatus.status = "Filled"
    child = Order(
        action="SELL", totalQuantity=10, orderType="LMT", lmtPrice=110.0, tif="GTC",
        parentId=parent.order.orderId, transmit=False,
    )
    target = ib.rest(SPY, child)

    assert protect(api, SPY, "stop", 98.0, 10).status_code == 200
    assert target.isDone()
    (limit,) = live(ib, "LMT")
    assert limit.order.parentId == 0
    assert limit.order.ocaGroup == live(ib, "STP")[0].order.ocaGroup


def test_a_created_stop_ib_rejects_puts_the_take_profit_back_in_its_group(api, ib):
    long_spy(ib)
    leg(ib, SPY, "LMT", 10, price=110.0)
    ib.rejects_types = {"STP"}

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    assert "put back" in response.json()["error"]
    (restored,) = live(ib, "LMT")
    assert (restored.order.lmtPrice, restored.order.ocaGroup) == (110.0, "a")
    assert live(ib, "STP") == []


def test_an_adopted_take_profit_ib_rejects_keeps_the_new_stop_and_does_not_put_it_back(api, ib):
    """A take profit put back outside the stop's group could fill beside it:
    the stop stays, the holding is left without a take profit."""
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0)
    ib.placement_errors["LMT"] = (201, "Order rejected - no")

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    error = response.json()["error"]
    assert "Order rejected - no" in error
    assert "the new stop stays in place; the holding has no take profit now" in error
    assert target.isDone()
    (stop,) = live(ib, "STP")
    assert (stop.order.auxPrice, ours(stop.order.ocaGroup)) == (98.0, True)
    assert live(ib, "LMT") == []
    assert exposure(ib) == 10


def test_a_failed_stop_side_whose_sent_copies_ib_does_not_cancel_puts_nothing_back(
    api, ib, monkeypatch
):
    """A new take profit over two stops outside a group: both are resent, the
    second is rejected, and IB never confirms cancelling the first copy. It
    may still be live, so the old stops are not put back beside it."""
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    long_spy(ib)
    first = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    second = leg(ib, SPY, "STP", 4, price=96.0, perm_id=2, oca="b")
    place, cancel = ib.placeOrder, ib.cancelOrder
    copies: list[int] = []

    def placing(contract, order):
        copy = order.orderType == "STP" and ours(order.ocaGroup)
        if copy and order.auxPrice == 96.0:
            ib.placement_errors["STP"] = (201, "Order rejected - second")
        trade = place(contract, order)
        ib.placement_errors.pop("STP", None)
        if copy:
            copies.append(trade.order.orderId)
        return trade

    def cancelling(order):
        if order.orderId in copies:
            ib.cancelled.append(order)  # IB never confirms it
        else:
            cancel(order)

    ib.placeOrder, ib.cancelOrder = placing, cancelling

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 409
    error = response.json()["error"]
    assert "Order rejected - second" in error
    assert "may still be live, so nothing was put back" in error
    assert first.isDone() and second.isDone()
    (copy,) = live(ib, "STP")
    assert copy.order.auxPrice == 95.0  # the first copy, still live
    assert live(ib, "LMT") == []


def test_a_partly_filled_take_profit_is_resent_for_what_is_left(api, ib):
    ib.set_holding(SPY, 6, market_price=101.5, average_cost=100.0)
    target = leg(ib, SPY, "LMT", 10, price=110.0)
    target.orderStatus.filled = 4

    assert protect(api, SPY, "stop", 98.0, 6).status_code == 200
    (limit,) = live(ib, "LMT")
    assert limit.order.totalQuantity == 6
    assert exposure(ib) == 6


def test_an_adopted_trail_that_has_trailed_keeps_its_stop(api, ib):
    long_spy(ib)
    old = leg(ib, SPY, "TRAIL", 10, price=2.0)
    old.order.trailStopPrice = 100.25  # above last 101.5 - 2.0

    assert protect(api, SPY, "take_profit", 106.0, 10).status_code == 200
    (trail,) = live(ib, "TRAIL")
    assert (trail.order.auxPrice, trail.order.trailStopPrice) == (2.0, 100.25)


def test_a_partner_that_fills_while_it_is_cancelled_stops_everything(api, ib):
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0)
    cancel = ib.cancelOrder

    def filling(order):
        if order.orderId == target.order.orderId:
            target.orderStatus.status = "Filled"
            target.orderStatus.filled = 10
            return
        cancel(order)

    ib.cancelOrder = filling

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    assert "take profit on SPY filled while it was being cancelled" in response.json()["error"]
    assert ib.placed == []
    assert live(ib, "STP") == live(ib, "LMT") == []


def test_restored_bracket_legs_share_a_new_group_so_only_one_fills(api, ib):
    long_spy(ib)
    parent = ib.rest(SPY, Order(action="BUY", totalQuantity=10, orderType="LMT", lmtPrice=100.0))
    parent.orderStatus.status = "Filled"
    for kind, price in (("STP", 95.0), ("LMT", 110.0)):
        ib.rest(SPY, Order(
            action="SELL", totalQuantity=10, orderType=kind, tif="GTC",
            auxPrice=price if kind == "STP" else 0.0, lmtPrice=price if kind == "LMT" else 0.0,
            parentId=parent.order.orderId, transmit=False,
        ))
    ib.placement_errors["TRAIL"] = (201, "Order rejected - no trail")

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 409
    assert "the stop and the take profit were put back" in response.json()["error"]
    (stop,) = live(ib, "STP")
    (limit,) = live(ib, "LMT")
    assert stop.order.parentId == limit.order.parentId == 0
    assert ours(stop.order.ocaGroup)
    assert stop.order.ocaGroup == limit.order.ocaGroup
    assert exposure(ib) == 10


def test_a_second_take_profit_not_resent_is_named(api, ib):
    long_spy(ib)
    leg(ib, SPY, "LMT", 5, price=110.0, perm_id=1, oca="")
    leg(ib, SPY, "LMT", 5, price=112.0, perm_id=2, oca="")
    place = ib.placeOrder

    def placing(contract, order):
        if order.orderType == "LMT" and order.lmtPrice == 112.0:
            ib.placement_errors["LMT"] = (201, "Order rejected - second")
        trade = place(contract, order)
        ib.placement_errors.pop("LMT", None)
        return trade

    ib.placeOrder = placing

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    error = response.json()["error"]
    assert "the new stop and the take profit stay in place; 1 take profit was not resent" in error


def test_an_adopted_trail_wider_than_the_price_keeps_its_stop_price(api, ib):
    ib.set_holding(CALL, 3, market_price=0.30, average_cost=20.0)
    old = leg(ib, CALL, "TRAIL", 3, price=0.50)
    old.order.trailStopPrice = 0.05

    assert protect(api, CALL, "take_profit", 0.60, 3).status_code == 200
    (trail,) = live(ib, "TRAIL")
    assert trail.order.trailStopPrice == 0.05


def test_a_cancel_of_the_partner_ib_does_not_confirm_sends_nothing(api, ib, monkeypatch):
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0)
    ib.ignores_cancels = True

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    error = response.json()["error"]
    assert "did not confirm cancelling the take profit" in error
    assert "nothing else was sent" in error
    assert new_orders(ib, "STP") == []
    assert not target.isDone()


def test_when_a_later_stop_is_rejected_the_ones_already_moved_go_back(api, ib):
    long_spy(ib)
    first = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    second = leg(ib, SPY, "STP", 4, price=96.0, perm_id=2, oca="b")
    place = ib.placeOrder

    def placing(contract, order):
        if order.orderId == second.order.orderId and order.auxPrice == 98.0:
            ib.errorEvent.emit(order.orderId, 201, "Order rejected", contract)
            return second
        return place(contract, order)

    ib.placeOrder = placing

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    assert "Order rejected" in response.json()["error"]
    assert "put back" in response.json()["error"]
    assert (first.order.auxPrice, second.order.auxPrice) == (95.0, 96.0)


def test_a_long_option_stop_snaps_to_the_tick_of_its_price(api, ib):
    ib.set_holding(CALL, 2, market_price=4.0, average_cost=250.0)

    body = protect(api, CALL, "stop", 3.52, 2).json()

    assert body["price"] == 3.52  # SPY options are a cent wide


def test_an_index_option_over_three_dollars_snaps_to_a_nickel(api, ib):
    spx = Option("SPX", "20261106", 6000, "C", "SMART", "100", "USD", conId=800700)
    ib.set_holding(spx, 1, market_price=10.0, average_cost=500.0)

    body = protect(api, spx, "stop", 7.52, 1).json()

    assert body["price"] == 7.5


def test_a_short_option_is_refused(api, ib):
    ib.set_holding(CALL, -1, market_price=4.0, average_cost=250.0)

    response = protect(api, CALL, "stop", 5.0, -1)

    assert response.status_code == 409
    assert "short option" in response.json()["error"]


# --- Take profit ----------------------------------------------------------------


def test_with_no_take_profit_a_gtc_limit_covers_the_whole_holding(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "take_profit", 105.0, 10)

    assert response.status_code == 200
    (limit,) = new_orders(ib, "LMT")
    assert (limit.action, limit.totalQuantity, limit.lmtPrice) == ("SELL", 10, 105.0)
    assert (limit.tif, limit.outsideRth, limit.transmit) == ("GTC", False, True)
    assert response.json()["action"] == "create"


def test_a_take_profit_below_the_market_is_refused(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "take_profit", 101.0, 10)

    assert response.status_code == 409
    assert "above the market" in response.json()["error"]
    assert ib.placed == []


def test_a_short_take_profit_goes_below_the_market_with_a_buy(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)

    assert protect(api, SPY, "take_profit", 97.0, -10).status_code == 200
    (limit,) = new_orders(ib, "LMT")
    assert (limit.action, limit.lmtPrice) == ("BUY", 97.0)
    assert protect(api, SPY, "take_profit", 99.5, -10).status_code == 409


def test_an_existing_take_profit_is_moved_and_the_stop_is_left_alone(api, ib):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 200
    assert target.order.lmtPrice == 106.0
    assert stop.order.auxPrice == 95.0
    assert len(ib.my_trades) == 2  # nothing new rests
    assert (response.json()["action"], response.json()["order_ids"]) == ("move", [2])


def test_a_created_take_profit_adopts_an_ungrouped_stop(api, ib, events):
    long_spy(ib)
    old = leg(ib, SPY, "STP", 10, price=95.0, oca="")

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 200
    assert old.isDone()
    (stop,) = live(ib, "STP")
    (limit,) = live(ib, "LMT")
    assert stop.order.auxPrice == 95.0
    assert limit.order.ocaGroup == stop.order.ocaGroup
    assert ours(limit.order.ocaGroup)
    assert (limit.order.ocaType, stop.order.ocaType) == (1, 1)
    # The resent stop goes before the new take profit
    assert [(w, k) for w, k, _ in events] == [("cancel", "STP"), ("place", "STP"), ("place", "LMT")]
    assert not revised(ib, old)
    assert exposure(ib) == 10


def test_a_created_take_profit_adopts_a_trail_restarted_where_it_trails_to(api, ib):
    long_spy(ib)
    old = leg(ib, SPY, "TRAIL", 10, price=1.5)

    assert protect(api, SPY, "take_profit", 106.0, 10).status_code == 200
    assert old.isDone()
    (trail,) = live(ib, "TRAIL")
    (limit,) = live(ib, "LMT")
    # The stop price it started at (2.5) is below last 101.5 - 1.5
    assert (trail.order.auxPrice, trail.order.trailStopPrice) == (1.5, 100.0)
    assert limit.order.ocaGroup == trail.order.ocaGroup
    assert ours(limit.order.ocaGroup)
    assert exposure(ib) == 10


def test_a_created_take_profit_ib_rejects_keeps_the_resent_stop(api, ib):
    long_spy(ib)
    old = leg(ib, SPY, "STP", 10, price=95.0)
    ib.rejects_types = {"LMT"}

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 409
    assert "the new stop stays in place" in response.json()["error"]
    # The stop resent in the new group protects as the old one did
    assert old.isDone()
    (stop,) = live(ib, "STP")
    assert stop.order.auxPrice == 95.0
    assert ours(stop.order.ocaGroup)
    assert live(ib, "LMT") == []


def test_a_take_profit_modification_ib_rejects_says_why(api, ib):
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0)
    ib.modification_error = (201, "Order rejected")

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 409
    assert "Order rejected" in response.json()["error"]
    assert "take profit" in response.json()["error"]
    assert target.order.lmtPrice == 110.0


# --- Trail ----------------------------------------------------------------------


def test_a_trail_starts_at_the_clicked_price_and_trails_by_the_distance_to_the_market(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 200
    (trail,) = new_orders(ib, "TRAIL")
    assert (trail.action, trail.totalQuantity) == ("SELL", 10)
    assert trail.auxPrice == 2.0  # last 101.5 - 99.5
    assert trail.trailStopPrice == 99.5
    assert (trail.tif, trail.outsideRth, trail.transmit) == ("GTC", False, True)
    assert ours(trail.ocaGroup)
    assert trail.ocaType == 1
    body = response.json()
    assert (body["action"], body["distance"]) == ("create", 2.0)
    assert "99.50" in body["notice"] and "2.00" in body["notice"]


def test_a_trail_replaces_the_stop_legs_and_shares_a_group_with_the_take_profit(api, ib, events):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 200
    assert stop.isDone() and target.isDone()
    assert [(w, k) for w, k, _ in events] == [
        ("cancel", "STP"), ("cancel", "LMT"), ("place", "TRAIL"), ("place", "LMT"),
    ]
    (trail,) = live(ib, "TRAIL")
    (limit,) = live(ib, "LMT")
    assert ours(trail.order.ocaGroup)
    assert limit.order.ocaGroup == trail.order.ocaGroup
    assert limit.order.lmtPrice == 110.0
    assert not revised(ib, stop, target)
    assert response.json()["action"] == "replace"
    assert exposure(ib) == 10


def test_stops_covering_less_than_the_holding_are_all_replaced_by_a_whole_trail(api, ib):
    long_spy(ib)
    first = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    second = leg(ib, SPY, "STP", 4, price=94.0, perm_id=2, oca="b")

    assert protect(api, SPY, "trail", 99.5, 10).status_code == 200
    assert first.isDone() and second.isDone()
    (trail,) = new_orders(ib, "TRAIL")
    assert trail.totalQuantity == 10


def test_a_new_trail_replaces_the_one_the_holding_has(api, ib):
    long_spy(ib)
    old = leg(ib, SPY, "TRAIL", 10, price=2.0)

    assert protect(api, SPY, "trail", 99.5, 10).status_code == 200
    assert old.isDone()
    assert len(new_orders(ib, "TRAIL")) == 1


def test_a_short_trails_with_a_buy_above_the_market(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)

    assert protect(api, SPY, "trail", 100.5, -10).status_code == 200
    (trail,) = new_orders(ib, "TRAIL")
    assert (trail.action, trail.auxPrice, trail.trailStopPrice) == ("BUY", 1.5, 100.5)


def test_a_trail_on_the_wrong_side_of_the_market_is_refused(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "trail", 102.0, 10)

    assert response.status_code == 409
    assert "trailing stop must be below the market" in response.json()["error"]
    assert ib.placed == []


def test_a_long_option_trails_per_contract(api, ib):
    ib.set_holding(CALL, 2, market_price=4.0, average_cost=250.0)

    assert protect(api, CALL, "trail", 3.5, 2).status_code == 200
    (trail,) = new_orders(ib, "TRAIL")
    assert (trail.totalQuantity, trail.auxPrice, trail.trailStopPrice) == (2, 0.5, 3.5)


def test_a_trail_ib_rejects_restores_the_stop_in_its_group_and_reaches_the_page(api, ib):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)
    ib.placement_errors["TRAIL"] = (201, "Order rejected - TRAIL not allowed")

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 409
    assert "Order rejected - TRAIL not allowed" in response.json()["error"]
    assert "the stop and the take profit were put back" in response.json()["error"]
    assert target.isDone()
    (restored,) = live(ib, "STP")
    (limit,) = live(ib, "LMT")
    assert restored.order.auxPrice == 95.0
    assert (restored.order.ocaGroup, limit.order.ocaGroup) == ("a", "a")
    assert limit.order.lmtPrice == 110.0
    assert exposure(ib) == 10


def test_a_cancel_ib_does_not_confirm_sends_nothing_and_the_stop_stays(api, ib, monkeypatch):
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0)
    ib.ignores_cancels = True

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 409
    assert "did not confirm cancelling" in response.json()["error"]
    assert new_orders(ib, "TRAIL") == []
    assert not stop.isDone()


# --- Stop over a trail ---------------------------------------------------------


def test_a_stop_replaces_a_trailing_stop(api, ib, events):
    long_spy(ib)
    trail = leg(ib, SPY, "TRAIL", 10, price=2.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)

    response = protect(api, SPY, "stop", 99.0, 10)

    assert response.status_code == 200
    assert trail.isDone() and target.isDone()
    (stop,) = live(ib, "STP")
    (limit,) = live(ib, "LMT")
    assert (stop.order.auxPrice, stop.order.ocaGroup) == (99.0, limit.order.ocaGroup)
    assert ours(stop.order.ocaGroup)
    assert [(w, k) for w, k, _ in events] == [
        ("cancel", "TRAIL"), ("cancel", "LMT"), ("place", "STP"), ("place", "LMT"),
    ]
    assert response.json()["action"] == "replace"
    assert exposure(ib) == 10


def test_a_stop_ib_rejects_over_a_trail_puts_the_trail_back(api, ib):
    long_spy(ib)
    leg(ib, SPY, "TRAIL", 10, price=2.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)
    ib.rejects_types = {"STP"}

    response = protect(api, SPY, "stop", 99.0, 10)

    assert response.status_code == 409
    (restored,) = [t for t in ib.openTrades() if t.order.orderType == "TRAIL"]
    # Restarted where it trails to: last 101.5 - 2.0, above its start (3.0)
    assert (restored.order.auxPrice, restored.order.trailStopPrice) == (2.0, 99.5)
    assert restored.order.ocaGroup == target.order.ocaGroup == "a"
    assert exposure(ib) == 10


# --- Refusals ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("kind", "price"), [("stop", 99.0), ("take_profit", 105.0), ("trail", 99.5)]
)
def test_the_daily_loss_limit_never_blocks_it(api, ib, kind, price):
    long_spy(ib)

    assert protect(api, SPY, kind, price, 10).status_code == 200


def test_a_foreign_order_on_the_holding_refuses_with_its_reason(api, ib):
    long_spy(ib)
    ib.open_orders = [make_trade(SPY, "SELL", 10, "STP", stop=90.0, perm_id=77)]

    response = protect(api, SPY, "stop", 99.0, 10)

    assert response.status_code == 409
    assert "STP [77]" in response.json()["error"]
    assert ib.placed == []


def test_a_holding_that_changed_since_the_click_is_refused(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "stop", 99.0, 5)

    assert response.status_code == 409
    assert "not 5" in response.json()["error"]


def test_a_holding_no_longer_held_is_refused(api, ib):
    response = protect(api, SPY, "stop", 99.0, 10)

    assert response.status_code == 409
    assert "no longer held" in response.json()["error"]


def test_a_holding_with_no_market_price_is_refused(api, ib):
    ib.set_holding(SPY, 10, market_price=0.0, average_cost=100.0)

    response = protect(api, SPY, "stop", 99.0, 10)

    assert response.status_code == 409
    assert "No market price" in response.json()["error"]


def test_an_unknown_kind_is_refused(api, ib):
    long_spy(ib)

    response = protect(api, SPY, "bracket", 99.0, 10)

    assert response.status_code == 409
    assert "Unknown protective order" in response.json()["error"]


def test_it_needs_ib(api, ib):
    long_spy(ib)
    ib.connected = False

    assert protect(api, SPY, "stop", 99.0, 10).status_code == 503


async def test_a_second_action_on_the_same_holding_while_one_runs_is_refused(ib):
    ib.accounts = ["DU815011"]
    long_spy(ib)
    gate = asyncio.Event()

    async def sleep(_seconds):
        await gate.wait()

    closer = Closer(ib, lambda: 11, lambda: datetime.now(UTC), sleep)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.ignores_modifications = True
    first = asyncio.create_task(closer.protect(SPY.conId, "stop", 99.0, 10))
    await asyncio.sleep(0)
    await asyncio.sleep(0)

    with pytest.raises(Refused, match="already being worked on"):
        await closer.protect(SPY.conId, "stop", 98.0, 10)

    first.cancel()


# --- Preview -------------------------------------------------------------------


def test_the_preview_tells_what_each_kind_will_do(api, ib):
    long_spy(ib)
    leg(ib, SPY, "STP", 10, price=95.0)

    stop = preview(api, SPY, "stop", 99.004).json()
    target = preview(api, SPY, "take_profit", 105.0).json()
    trail = preview(api, SPY, "trail", 99.5).json()

    assert (stop["eligible"], stop["action"], stop["price"], stop["replaces"]) == (
        True, "move", 99.0, None,
    )
    assert (target["eligible"], target["action"]) == (True, "create")
    assert (trail["eligible"], trail["action"], trail["distance"], trail["replaces"]) == (
        True, "replace", 2.0, "stop",
    )
    assert ib.placed == []


def test_the_preview_says_what_is_resent_and_the_action_does_it(api, ib):
    long_spy(ib)
    leg(ib, SPY, "STP", 10, price=95.0)
    leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2, oca="")

    assert preview(api, SPY, "stop", 99.0).json()["resends"] == []  # a move
    assert preview(api, SPY, "trail", 99.5).json()["resends"] == ["take profit"]
    assert ib.placed == []

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 200
    body = response.json()
    assert body["resends"] == ["take profit"]
    assert body["notice"].endswith("; the take profit was resent in the same OCA group")


def test_a_new_take_profit_resends_the_stop_and_trail_outside_a_group(api, ib):
    long_spy(ib)
    leg(ib, SPY, "STP", 6, price=95.0)
    leg(ib, SPY, "TRAIL", 4, price=2.0, perm_id=2, oca="b")

    assert preview(api, SPY, "take_profit", 106.0).json()["resends"] == ["stop", "trailing stop"]
    body = protect(api, SPY, "take_profit", 106.0, 10).json()
    assert body["notice"] == (
        "Take profit at 106.00; the stop and the trailing stop were resent in the same OCA group"
    )


def test_an_order_already_in_our_group_is_resent_too(api, ib):
    long_spy(ib)
    assert protect(api, SPY, "stop", 98.0, 10).status_code == 200

    assert preview(api, SPY, "take_profit", 106.0).json()["resends"] == ["stop"]
    body = protect(api, SPY, "take_profit", 106.0, 10).json()
    assert body["notice"] == "Take profit at 106.00; the stop was resent in the same OCA group"


def test_the_preview_says_why_it_is_not_eligible(api, ib):
    long_spy(ib)

    body = preview(api, SPY, "stop", 103.0).json()

    assert body["eligible"] is False
    assert "below the market" in body["reason"]
    assert body["distance"] is None


def test_the_preview_of_a_holding_no_longer_held_is_refused(api, ib):
    assert preview(api, SPY, "stop", 99.0).status_code == 409
