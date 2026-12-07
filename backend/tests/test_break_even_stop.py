"""BE Stop of a holding (spec 35, ticket 01, ADR 0009), through the API."""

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


def be_stop(api, contract, quantity):
    return api.post(f"/api/break-even-stop/{contract.conId}", json={"quantity": quantity})


def preview(api, contract):
    return api.get(f"/api/break-even-stop/{contract.conId}")


def test_a_long_gets_the_stop_above_its_average_on_the_tick(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.004)
    stop = leg(ib, SPY, "STP", 10, price=95.0)
    target = leg(ib, SPY, "LMT", 10, price=110.0)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 200
    assert response.json()["break_even"] == 100.01
    assert response.json()["action"] == "move"
    assert stop.order.auxPrice == 100.01
    assert target.order.lmtPrice == 110.0
    assert [o.orderType for _, o in ib.placed] == ["STP"]
    assert ib.placed[0][1].transmit is True


def test_a_short_gets_the_stop_below_its_average_on_the_tick(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.006)
    stop = leg(ib, SPY, "STP", 10, action="BUY", price=105.0)

    response = be_stop(api, SPY, -10)

    assert response.status_code == 200
    assert response.json()["break_even"] == 100.0
    assert stop.order.auxPrice == 100.0


def test_a_long_option_uses_the_average_per_contract(api, ib):
    ib.set_holding(CALL, 3, market_price=3.0, average_cost=250.4)
    stop = leg(ib, CALL, "STP", 3, price=1.5)

    response = be_stop(api, CALL, 3)

    assert response.status_code == 200
    assert response.json()["break_even"] == 2.51
    assert stop.order.auxPrice == 2.51


def test_a_short_option_is_refused(api, ib):
    ib.set_holding(CALL, -3, market_price=2.0, average_cost=250.0)

    response = be_stop(api, CALL, -3)

    assert response.status_code == 409
    assert "short option" in response.json()["error"]
    assert ib.placed == []


def test_with_no_stop_leg_a_gtc_stop_covers_the_whole_holding(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "LMT", 10, price=110.0)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 200
    assert response.json()["action"] == "create"
    # The stop first, then the take profit resent beside it
    assert [o.orderType for _, o in ib.placed] == ["STP", "LMT"]
    contract, order = ib.placed[0]
    assert (order.orderType, order.action, order.totalQuantity) == ("STP", "SELL", 10)
    assert order.auxPrice == 100.0
    assert order.tif == "GTC"
    assert order.outsideRth is False
    assert contract.exchange == "SMART"
    assert ib.placed[1][1].lmtPrice == 110.0


def test_a_short_with_no_stop_leg_buys_to_cover(api, ib):
    ib.set_holding(SPY, -4, market_price=99.0, average_cost=100.0)

    assert be_stop(api, SPY, -4).status_code == 200
    ((_, order),) = ib.placed
    assert (order.action, order.totalQuantity, order.auxPrice) == ("BUY", 4, 100.0)


def test_legs_covering_less_than_the_holding_say_how_much_is_uncovered(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 6, price=95.0)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 200
    assert response.json()["uncovered"] == 4
    assert "4" in response.json()["notice"]
    assert [o.orderType for _, o in ib.placed] == ["STP"]


def test_a_market_less_than_a_tick_in_profit_is_refused(api, ib):
    ib.set_holding(SPY, 10, market_price=100.0, average_cost=100.0)
    stop = leg(ib, SPY, "STP", 10, price=95.0)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Not in profit yet"
    assert ib.placed == []
    assert stop.order.auxPrice == 95.0


def test_exactly_one_tick_in_profit_is_enough(api, ib):
    ib.set_holding(SPY, 10, market_price=100.01, average_cost=100.0)

    assert be_stop(api, SPY, 10).status_code == 200


def test_a_short_needs_the_market_below_its_average(api, ib):
    ib.set_holding(SPY, -10, market_price=100.0, average_cost=100.0)

    assert be_stop(api, SPY, -10).json()["error"] == "Not in profit yet"


def test_an_own_trailing_stop_refuses(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "TRAIL", 10, price=0.5)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Already trailing"
    assert ib.placed == []


def test_a_foreign_order_on_the_holding_refuses_with_its_reason(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    ib.open_orders = [make_trade(SPY, "SELL", 10, "STP", stop=90.0, perm_id=77)]

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "STP [77]" in response.json()["error"]
    assert ib.placed == []


def test_a_holding_that_changed_since_the_dialog_is_refused(api, ib):
    ib.set_holding(SPY, 8, market_price=101.0, average_cost=100.0)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "now 8" in response.json()["error"]
    assert ib.placed == []


def test_a_holding_no_longer_held_is_refused(api, ib):
    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "no longer held" in response.json()["error"]


def test_the_daily_loss_limit_never_blocks_it(api, ib):
    ib.set_daily_pnl(-100000)
    ib.set_holding(SPY, 2, market_price=101.0, average_cost=100.0)

    assert be_stop(api, SPY, 2).status_code == 200


def test_it_needs_ib(api, ib):
    ib.set_holding(SPY, 2, market_price=101.0, average_cost=100.0)
    ib.connected = False

    assert be_stop(api, SPY, 2).status_code == 503


def test_a_modification_ib_does_not_confirm_is_refused(api, ib, monkeypatch):
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.ignores_modifications = True

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "did not confirm" in response.json()["error"]


def test_a_modification_ib_rejects_says_why(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.modification_error = (201, "Order rejected")

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "Order rejected" in response.json()["error"]


def test_a_created_stop_ib_rejects_is_refused(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    ib.rejects_orders = True

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "rejected" in response.json()["error"]


def test_the_preview_tells_what_it_will_do(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.004)
    leg(ib, SPY, "STP", 6, price=95.0)

    body = preview(api, SPY).json()

    assert body["eligible"] is True
    assert body["reason"] is None
    assert body["break_even"] == 100.01
    assert body["quantity"] == 10
    assert body["action"] == "move"
    assert body["uncovered"] == 4
    assert body["last"] == 101.0
    assert ib.placed == []


def test_the_preview_says_what_is_resent_and_the_stop_does_it(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "LMT", 10, price=110.0)

    assert preview(api, SPY).json()["resends"] == ["take profit"]
    body = be_stop(api, SPY, 10).json()
    assert body["notice"] == "Stop at 100.00; the take profit was resent in the same OCA group"


def test_moving_the_stop_resends_nothing(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)

    assert preview(api, SPY).json()["resends"] == []


def test_the_preview_of_a_holding_with_no_stop_creates_one(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)

    body = preview(api, SPY).json()

    assert body["action"] == "create"
    assert body["uncovered"] == 0


def test_the_preview_says_why_it_is_not_eligible(api, ib):
    ib.set_holding(SPY, 10, market_price=100.0, average_cost=100.0)

    body = preview(api, SPY).json()

    assert body["eligible"] is False
    assert body["reason"] == "Not in profit yet"


def test_the_preview_of_an_own_trail_is_not_eligible(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "TRAIL", 10, price=0.5)

    body = preview(api, SPY).json()

    assert body["eligible"] is False
    assert body["reason"] == "Already trailing"


def test_the_preview_of_a_holding_no_longer_held_is_refused(api, ib):
    assert preview(api, SPY).status_code == 409


async def test_a_second_action_on_the_same_holding_while_one_runs_is_refused(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.ignores_modifications = True
    gate = asyncio.Event()

    async def sleep(_):
        await gate.wait()

    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep)
    first = asyncio.create_task(closer.break_even_stop(SPY.conId, 10))
    await asyncio.sleep(0.01)

    with pytest.raises(Refused, match="already being"):
        await closer.break_even_stop(SPY.conId, 10)
    with pytest.raises(Refused, match="already being"):
        await closer.close(SPY.conId, 10, False)
    first.cancel()


def test_a_created_stop_adopts_the_take_profit_into_its_oca_group(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    target = leg(ib, SPY, "LMT", 10, price=110.0)

    response = be_stop(api, SPY, 10)

    assert response.status_code == 200
    assert target.isDone()
    (stop,) = [t.order for t in ib.openTrades() if t.order.orderType == "STP"]
    (limit,) = [t.order for t in ib.openTrades() if t.order.orderType == "LMT"]
    assert stop.ocaGroup.startswith(f"BE-{SPY.conId}-")
    assert (stop.ocaType, limit.ocaType) == (1, 1)
    assert limit.ocaGroup == stop.ocaGroup
    assert limit.lmtPrice == 110.0
    assert all(o.orderId != target.order.orderId for _, o in ib.placed)
    assert response.json()["order_ids"] == [stop.orderId]


def test_a_take_profit_already_in_our_group_is_resent_and_sets_the_quantity(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    target = leg(ib, SPY, "LMT", 6, price=110.0, oca=f"BE-{SPY.conId}-1")

    response = be_stop(api, SPY, 10)

    assert response.status_code == 200
    assert response.json()["uncovered"] == 4
    assert target.isDone()
    stop, resent = [order for _, order in ib.placed]
    assert (stop.orderType, resent.orderType) == ("STP", "LMT")
    assert stop.totalQuantity == resent.totalQuantity == 6
    assert stop.ocaGroup == resent.ocaGroup != target.order.ocaGroup


def test_a_created_stop_with_no_take_profit_is_born_in_a_group_of_its_own(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)

    assert be_stop(api, SPY, 10).status_code == 200
    ((_, stop),) = ib.placed
    assert stop.ocaGroup.startswith(f"BE-{SPY.conId}-")
    assert stop.ocaType == 1


def test_a_created_stop_ib_rejects_puts_the_take_profit_back_in_its_group(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "LMT", 10, price=110.0)
    ib.rejects_types = {"STP"}

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "put back" in response.json()["error"]
    (restored,) = [t.order for t in ib.openTrades()]
    assert (restored.orderType, restored.lmtPrice, restored.ocaGroup) == ("LMT", 110.0, "a")


def test_the_moved_stops_report_the_permanent_id(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0, perm_id=41)

    assert be_stop(api, SPY, 10).json()["order_ids"] == [41]


def test_when_a_later_stop_is_rejected_the_ones_already_moved_go_back(api, ib):
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    first = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)
    second = leg(ib, SPY, "STP", 4, price=96.0, perm_id=2, oca="b")
    place = ib.placeOrder

    def placing(contract, order):
        if order.orderId == second.order.orderId and order.auxPrice == 100.0:
            ib.errorEvent.emit(order.orderId, 201, "Order rejected", contract)
            return second
        return place(contract, order)

    ib.placeOrder = placing

    response = be_stop(api, SPY, 10)

    assert response.status_code == 409
    assert "Order rejected" in response.json()["error"]
    assert "put back" in response.json()["error"]
    assert (first.order.auxPrice, second.order.auxPrice) == (95.0, 96.0)


def test_the_preview_of_an_ineligible_holding_still_says_what_it_would_do(api, ib):
    ib.set_holding(SPY, 10, market_price=100.0, average_cost=100.0)
    leg(ib, SPY, "STP", 6, price=95.0)

    body = preview(api, SPY).json()

    assert body["eligible"] is False
    assert (body["action"], body["uncovered"]) == ("move", 4)


async def test_the_preview_of_a_holding_being_worked_on_is_not_eligible(ib):
    ib.accounts = ["DU815011"]
    ib.set_holding(SPY, 10, market_price=101.0, average_cost=100.0)
    leg(ib, SPY, "STP", 10, price=95.0)
    ib.ignores_modifications = True
    gate = asyncio.Event()

    async def sleep(_):
        await gate.wait()

    closer = Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep)
    first = asyncio.create_task(closer.break_even_stop(SPY.conId, 10))
    await asyncio.sleep(0.01)

    body = await closer.break_even_preview(SPY.conId)

    assert body["eligible"] is False
    assert "already being" in body["reason"]
    first.cancel()


def test_a_stale_portfolio_price_does_not_refuse_a_holding_the_live_pnl_shows_in_profit(api, ib):
    # The portfolio still says 1.80 (the average); IB's live P&L says +$12.95
    ib.set_holding(CALL, 1, market_price=1.80, average_cost=180.0)
    ib.set_pnl_single(CALL.conId, 12.95, 0.0)

    body = preview(api, CALL).json()

    assert body["eligible"] is True
    assert body["last"] == pytest.approx(1.9295)


def test_a_live_pnl_in_loss_refuses_even_if_the_portfolio_price_is_stale(api, ib):
    ib.set_holding(CALL, 1, market_price=2.50, average_cost=180.0)
    ib.set_pnl_single(CALL.conId, -10.0, 0.0)

    assert preview(api, CALL).json()["reason"] == "Not in profit yet"
