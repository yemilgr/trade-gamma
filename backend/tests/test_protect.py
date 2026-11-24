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


def test_a_created_stop_shares_an_oca_group_with_the_take_profit(api, ib, events):
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0)

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 200
    (stop,) = new_orders(ib, "STP")
    assert stop.ocaGroup == target.order.ocaGroup != "a"
    assert (stop.ocaType, target.order.ocaType) == (1, 1)
    assert [(w, k) for w, k, _ in events] == [("place", "LMT"), ("place", "STP")]
    assert exposure(ib) == 10


def test_a_created_stop_ib_rejects_sends_the_take_profit_back_to_its_group(api, ib):
    long_spy(ib)
    target = leg(ib, SPY, "LMT", 10, price=110.0)
    ib.rejects_types = {"STP"}

    response = protect(api, SPY, "stop", 98.0, 10)

    assert response.status_code == 409
    assert target.order.ocaGroup == "a"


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


def test_a_created_take_profit_shares_an_oca_group_with_the_stop(api, ib, events):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0)

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 200
    (limit,) = new_orders(ib, "LMT")
    assert limit.ocaGroup == stop.order.ocaGroup != "a"
    assert (limit.ocaType, stop.order.ocaType) == (1, 1)
    assert [(w, k) for w, k, _ in events] == [("place", "STP"), ("place", "LMT")]
    assert exposure(ib) == 10


def test_a_created_take_profit_shares_an_oca_group_with_a_trail(api, ib):
    long_spy(ib)
    trail = leg(ib, SPY, "TRAIL", 10, price=1.5)

    assert protect(api, SPY, "take_profit", 106.0, 10).status_code == 200
    (limit,) = new_orders(ib, "LMT")
    assert limit.ocaGroup == trail.order.ocaGroup != "a"
    assert exposure(ib) == 10


def test_a_created_take_profit_ib_rejects_sends_the_stop_back_to_its_group(api, ib):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0)
    ib.rejects_types = {"LMT"}

    response = protect(api, SPY, "take_profit", 106.0, 10)

    assert response.status_code == 409
    assert stop.order.ocaGroup == "a"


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
    assert trail.ocaGroup == ""
    body = response.json()
    assert (body["action"], body["distance"]) == ("create", 2.0)
    assert "99.50" in body["notice"] and "2.00" in body["notice"]


def test_a_trail_replaces_the_stop_legs_and_shares_a_group_with_the_take_profit(api, ib, events):
    long_spy(ib)
    stop = leg(ib, SPY, "STP", 10, price=95.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)

    response = protect(api, SPY, "trail", 99.5, 10)

    assert response.status_code == 200
    group = target.order.ocaGroup
    assert group and group != "a"
    assert [(w, k) for w, k, _ in events] == [("place", "LMT"), ("cancel", "STP"), ("place", "TRAIL")]
    assert stop.isDone()
    (trail,) = new_orders(ib, "TRAIL")
    assert trail.ocaGroup == group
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
    assert "put back" in response.json()["error"]
    (restored,) = [t for t in ib.openTrades() if t.order.orderType == "STP"]
    assert restored.order.auxPrice == 95.0
    assert restored.order.ocaGroup == target.order.ocaGroup == "a"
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
    assert trail.isDone()
    (stop,) = new_orders(ib, "STP")
    assert (stop.auxPrice, stop.ocaGroup) == (99.0, target.order.ocaGroup)
    assert [(w, k) for w, k, _ in events] == [("place", "LMT"), ("cancel", "TRAIL"), ("place", "STP")]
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
    assert (restored.order.auxPrice, restored.order.trailStopPrice) == (2.0, 3.0)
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


def test_the_preview_says_why_it_is_not_eligible(api, ib):
    long_spy(ib)

    body = preview(api, SPY, "stop", 103.0).json()

    assert body["eligible"] is False
    assert "below the market" in body["reason"]
    assert body["distance"] is None


def test_the_preview_of_a_holding_no_longer_held_is_refused(api, ib):
    assert preview(api, SPY, "stop", 99.0).status_code == 409
