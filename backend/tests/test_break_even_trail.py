"""BE Trail of a holding (spec 35, ticket 02, ADR 0009), through the API."""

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
    return ib.rest(contract, order)


def be_trail(api, contract, quantity):
    return api.post(f"/api/break-even-trail/{contract.conId}", json={"quantity": quantity})


def preview(api, contract):
    return api.get(f"/api/break-even-trail/{contract.conId}")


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


def next_notice(ws):
    while (message := ws.receive_json())["type"] != "order_rejected":
        pass
    return message


def live(ib, kind):
    return [t for t in ib.openTrades() if t.order.orderType == kind]


def ours(group):
    return group.startswith(f"BE-{SPY.conId}-")


def holding_with_bracket(ib, last=101.5):
    ib.set_holding(SPY, 10, market_price=last, average_cost=100.0)
    stop = leg(ib, SPY, "STP", 10, price=95.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)
    return stop, target


def test_the_stop_goes_the_take_profit_is_resent_and_a_trail_starts_at_the_break_even(
    api, ib, events
):
    stop, target = holding_with_bracket(ib)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200
    assert [(w, k) for w, k, _ in events] == [
        ("cancel", "STP"), ("cancel", "LMT"), ("place", "TRAIL"), ("place", "LMT"),
    ]
    assert stop.isDone() and target.isDone()
    (limit,) = live(ib, "LMT")
    group = limit.order.ocaGroup
    assert ours(group)
    assert (limit.order.lmtPrice, limit.order.ocaType) == (110.0, 1)
    assert all(o.orderId not in (stop.order.orderId, target.order.orderId) for _, o in ib.placed)
    (trail,) = new_orders(ib, "TRAIL")
    assert (trail.action, trail.totalQuantity) == ("SELL", 10)
    assert trail.auxPrice == 1.5  # last 101.5 - break-even 100.0
    assert trail.trailStopPrice == 100.0
    assert trail.tif == "GTC"
    assert trail.outsideRth is False
    assert trail.ocaGroup == group
    assert trail.transmit is True
    body = response.json()
    assert (body["action"], body["break_even"], body["distance"]) == ("trail", 100.0, 1.5)
    assert body["take_profit_kept"] is True
    assert "1.50" in body["notice"] and "100.00" in body["notice"]
    assert exposure(ib) == 10


def test_a_short_trails_with_a_buy(api, ib):
    ib.set_holding(SPY, -10, market_price=98.4, average_cost=100.006)
    leg(ib, SPY, "STP", 10, action="BUY", price=105.0)
    leg(ib, SPY, "LMT", 10, action="BUY", price=90.0, perm_id=2)

    response = be_trail(api, SPY, -10)

    assert response.status_code == 200
    (trail,) = new_orders(ib, "TRAIL")
    assert (trail.action, trail.totalQuantity, trail.auxPrice) == ("BUY", 10, 1.6)
    assert trail.trailStopPrice == 100.0


def test_a_long_option_trails_per_contract(api, ib):
    ib.set_holding(CALL, 3, market_price=3.0, average_cost=250.4)
    leg(ib, CALL, "STP", 3, price=1.5)

    response = be_trail(api, CALL, 3)

    assert response.status_code == 200
    (trail,) = new_orders(ib, "TRAIL")
    assert trail.auxPrice == 0.49  # 3.00 - 2.51
    assert trail.trailStopPrice == 2.51


def test_a_short_option_is_refused(api, ib):
    ib.set_holding(CALL, -3, market_price=2.0, average_cost=250.0)

    response = be_trail(api, CALL, -3)

    assert response.status_code == 409
    assert "short option" in response.json()["error"]
    assert ib.placed == []


def test_with_no_take_profit_the_trail_goes_alone(api, ib, events):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    stop = leg(ib, SPY, "STP", 10, price=95.0)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200
    assert [(w, k) for w, k, _ in events] == [("cancel", "STP"), ("place", "TRAIL")]
    (trail,) = new_orders(ib, "TRAIL")
    assert ours(trail.ocaGroup)
    assert trail.ocaType == 1
    assert stop.isDone()
    assert response.json()["take_profit_kept"] is False


def test_with_no_stop_leg_the_take_profit_still_shares_the_trails_group(api, ib, events):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    target = leg(ib, SPY, "LMT", 10, price=110.0)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200
    assert [(w, k) for w, k, _ in events] == [("cancel", "LMT"), ("place", "TRAIL"), ("place", "LMT")]
    assert target.isDone()
    (trail,) = new_orders(ib, "TRAIL")
    (limit,) = live(ib, "LMT")
    assert ours(trail.ocaGroup) and trail.ocaGroup == limit.order.ocaGroup
    assert exposure(ib) == 10


def test_with_nothing_on_the_holding_the_trail_just_covers_it(api, ib, events):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)

    assert be_trail(api, SPY, 10).status_code == 200
    assert [(w, k) for w, k, _ in events] == [("place", "TRAIL")]
    (trail,) = new_orders(ib, "TRAIL")
    assert trail.totalQuantity == 10
    assert ours(trail.ocaGroup)


def test_stops_covering_less_than_the_holding_are_all_replaced_by_a_whole_trail(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    a = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    b = leg(ib, SPY, "STP", 4, price=96.0, perm_id=2, oca="b")

    assert be_trail(api, SPY, 10).status_code == 200
    assert a.isDone() and b.isDone()
    (trail,) = new_orders(ib, "TRAIL")
    assert trail.totalQuantity == 10


@pytest.mark.parametrize("last", [100.0, 100.004, 99.0])
def test_a_cushion_under_a_tick_is_refused_and_nothing_is_sent(api, ib, last):
    stop, target = holding_with_bracket(ib, last=last)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Not in profit yet"
    assert ib.placed == [] and ib.cancelled == []
    assert target.order.ocaGroup == "a"


def test_exactly_one_tick_of_cushion_is_enough(api, ib):
    ib.set_holding(SPY, 10, market_price=100.01, average_cost=100.0)

    assert be_trail(api, SPY, 10).status_code == 200
    assert new_orders(ib, "TRAIL")[0].auxPrice == 0.01


def test_an_own_trailing_stop_refuses(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    leg(ib, SPY, "TRAIL", 10, price=0.5)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Already trailing"
    assert ib.placed == []


def test_a_foreign_order_on_the_holding_refuses_with_its_reason(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    ib.open_orders = [make_trade(SPY, "SELL", 10, "STP", stop=90.0, perm_id=77)]

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert "STP [77]" in response.json()["error"]
    assert ib.placed == []


def test_a_holding_that_changed_or_is_gone_is_refused(api, ib):
    ib.set_holding(SPY, 8, market_price=101.5, average_cost=100.0)
    assert "now 8" in be_trail(api, SPY, 10).json()["error"]
    ib.set_holding(SPY, 0)
    assert "no longer held" in be_trail(api, SPY, 10).json()["error"]
    assert ib.placed == []


def test_the_daily_loss_limit_never_blocks_it(api, ib):
    ib.set_daily_pnl(-100000)
    ib.set_holding(SPY, 2, market_price=101.5, average_cost=100.0)

    assert be_trail(api, SPY, 2).status_code == 200


def test_it_needs_ib(api, ib):
    ib.set_holding(SPY, 2, market_price=101.5, average_cost=100.0)
    ib.connected = False

    assert be_trail(api, SPY, 2).status_code == 503


# Failure steps: the options are never left short, whatever IB turns down


def test_a_resent_take_profit_ib_rejects_keeps_the_trail(api, ib, events):
    """The take profit is not put back beside the trail, outside its group:
    the trail stays and the holding has no take profit."""
    stop, target = holding_with_bracket(ib)
    ib.placement_errors["LMT"] = (201, "Order rejected")

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    error = response.json()["error"]
    assert "Order rejected" in error
    assert "the new trailing stop stays in place; the holding has no take profit now" in error
    assert [(w, k) for w, k, _ in events] == [
        ("cancel", "STP"), ("cancel", "LMT"), ("place", "TRAIL"), ("place", "LMT"),
    ]
    assert stop.isDone() and target.isDone()
    (trail,) = live(ib, "TRAIL")
    assert ours(trail.order.ocaGroup)
    assert live(ib, "STP") == live(ib, "LMT") == []
    assert exposure(ib) == 10


def test_a_cancel_ib_does_not_confirm_sends_no_trail_and_the_stop_stays(
    api, ib, events, monkeypatch
):
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    stop, target = holding_with_bracket(ib)
    ib.ignores_cancels = True

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    error = response.json()["error"]
    assert "did not confirm cancelling the stop and the take profit" in error
    assert "nothing else was sent" in error
    assert new_orders(ib, "TRAIL") == []
    assert not stop.isDone() and not target.isDone()
    assert exposure(ib) == 10


def test_a_trail_ib_rejects_with_an_error_restores_the_stop_and_reaches_the_page(api, ib):
    holding_with_bracket(ib)
    ib.placement_errors["TRAIL"] = (201, "Order rejected - TRAIL not allowed")

    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        response = be_trail(api, SPY, 10)
        notice = next_notice(ws)

    assert response.status_code == 409
    assert "Order rejected - TRAIL not allowed" in response.json()["error"]
    assert "the stop and the take profit were put back" in response.json()["error"]
    assert (notice["code"], notice["symbol"], notice["action"]) == (201, "SPY", "SELL")
    assert notice["message"] == "Order rejected - TRAIL not allowed"
    (restored,) = [t for t in ib.openTrades() if t.order.orderType == "STP"]
    assert (restored.order.action, restored.order.totalQuantity) == ("SELL", 10)
    assert restored.order.auxPrice == 95.0
    assert restored.order.tif == "GTC"
    # the stop and the take profit are back in the group they shared
    (limit,) = live(ib, "LMT")
    assert restored.order.ocaGroup == limit.order.ocaGroup == "a"
    assert exposure(ib) == 10


def test_a_trail_ib_rejects_without_an_error_is_shown_as_a_rejection_too(api, ib):
    stop, target = holding_with_bracket(ib)
    ib.rejects_types = {"TRAIL"}

    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        response = be_trail(api, SPY, 10)
        notice = next_notice(ws)

    assert response.status_code == 409
    assert "put back" in response.json()["error"]
    assert notice["symbol"] == "SPY"
    assert "TRAIL" in notice["message"]
    assert [t.order.orderType for t in ib.openTrades()].count("STP") == 1
    assert exposure(ib) == 10


def test_each_stop_leg_is_put_back_at_its_own_price_and_size(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    leg(ib, SPY, "STP", 4, price=96.0, perm_id=2, oca="b")
    ib.rejects_types = {"TRAIL"}

    assert be_trail(api, SPY, 10).status_code == 409

    live = sorted((t.order.totalQuantity, t.order.auxPrice) for t in ib.openTrades())
    assert live == [(4, 96.0), (6, 95.0)]


def test_a_trail_ib_does_not_confirm_is_cancelled_before_the_stop_comes_back(
    api, ib, events, monkeypatch
):
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    stop, target = holding_with_bracket(ib)
    ib.order_status = "PendingSubmit"

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert "did not confirm" in response.json()["error"]
    # The trail is cancelled before the stop, then the take profit, come back
    assert [(w, k) for w, k, _ in events] == [
        ("cancel", "STP"),
        ("cancel", "LMT"),
        ("place", "TRAIL"),
        ("cancel", "TRAIL"),
        ("place", "STP"),
        ("place", "LMT"),
    ]


def test_with_no_take_profit_a_failed_trail_puts_the_stop_back_alone(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.rejects_types = {"TRAIL"}

    assert be_trail(api, SPY, 10).status_code == 409

    (restored,) = ib.openTrades()
    assert (restored.order.orderType, restored.order.auxPrice) == ("STP", 95.0)
    assert restored.order.ocaGroup == "a"  # the group it had


def test_a_failed_trail_with_no_stop_leg_has_nothing_to_restore(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    ib.rejects_types = {"TRAIL"}

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert "put back" not in response.json()["error"]
    assert ib.openTrades() == []


def test_when_the_stop_cannot_be_put_back_either_it_says_the_holding_is_unprotected(api, ib):
    stop, target = holding_with_bracket(ib)
    ib.rejects_types = {"TRAIL", "STP"}

    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        response = be_trail(api, SPY, 10)
        first = next_notice(ws)
        second = next_notice(ws)

    assert response.status_code == 409
    assert "NO stop" in response.json()["error"]
    assert "STP" in first["message"] + second["message"]
    # the take profit alone cannot leave the option short
    assert exposure(ib) == 10


def test_the_preview_tells_the_distance_and_whether_the_take_profit_stays(api, ib):
    holding_with_bracket(ib)

    body = preview(api, SPY).json()

    assert body["eligible"] is True
    assert body["reason"] is None
    assert body["break_even"] == 100.0
    assert body["distance"] == 1.5
    assert body["quantity"] == 10
    assert body["last"] == 101.5
    assert body["take_profit_kept"] is True
    assert body["resends"] == ["take profit"]
    assert ib.placed == []


def test_the_trail_says_the_take_profit_was_resent(api, ib):
    holding_with_bracket(ib)

    body = be_trail(api, SPY, 10).json()

    assert body["notice"].endswith("; the take profit was resent in the same OCA group")


def test_the_preview_with_no_take_profit(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)

    assert preview(api, SPY).json()["take_profit_kept"] is False


def test_the_preview_says_why_it_is_not_eligible(api, ib):
    ib.set_holding(SPY, 10, market_price=100.0, average_cost=100.0)

    body = preview(api, SPY).json()

    assert body["eligible"] is False
    assert body["reason"] == "Not in profit yet"
    assert body["distance"] is None


def test_the_preview_of_an_own_trail_is_not_eligible(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    leg(ib, SPY, "TRAIL", 10, price=0.5)

    body = preview(api, SPY).json()

    assert (body["eligible"], body["reason"]) == (False, "Already trailing")


def test_the_preview_of_a_holding_no_longer_held_is_refused(api, ib):
    assert preview(api, SPY).status_code == 409


async def test_a_second_action_on_the_same_holding_while_one_runs_is_refused(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.ignores_cancels = True
    gate = asyncio.Event()

    async def sleep(_):
        await gate.wait()

    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep)
    first = asyncio.create_task(closer.break_even_trail(SPY.conId, 10))
    await asyncio.sleep(0.01)

    with pytest.raises(Refused, match="already being"):
        await closer.break_even_trail(SPY.conId, 10)
    with pytest.raises(Refused, match="already being"):
        await closer.break_even_stop(SPY.conId, 10)
    first.cancel()


def test_the_distance_is_on_the_tick_of_the_price_the_trail_moves_at(api, ib):
    spx = Option("SPX", "20261106", 6500, "C", "SMART", "100", "USD", conId=800651)
    # break-even 2.00 trades on a cent, the last 3.28 on a nickel
    ib.set_holding(spx, 2, market_price=3.28, average_cost=200.0)

    body = preview(api, spx).json()

    assert body["distance"] == 1.3
    assert be_trail(api, spx, 2).status_code == 200
    assert new_orders(ib, "TRAIL")[0].auxPrice == 1.3


def test_after_a_be_stop_the_trail_resends_the_take_profits_in_a_new_group(api, ib):
    """Two Brackets, BE Stop already moved: the take profits sit in the BE
    group, and IB rejects moving them to another one, so they are sent again."""
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    group = f"BE-{SPY.conId}-1"
    stop = leg(ib, SPY, "STP", 10, price=100.0, perm_id=1, oca=group)
    a = leg(ib, SPY, "LMT", 5, price=110.0, perm_id=2, oca=group)
    b = leg(ib, SPY, "LMT", 5, price=112.0, perm_id=3, oca=group)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200, response.text
    assert stop.isDone()
    assert a.isDone() and b.isDone()
    (trail,) = new_orders(ib, "TRAIL")
    assert trail.ocaGroup != group
    assert [o.ocaGroup for o in new_orders(ib, "LMT")] == [trail.ocaGroup] * 2
