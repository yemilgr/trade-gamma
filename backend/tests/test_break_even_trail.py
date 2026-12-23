"""BE Trail of a holding (spec 35, ADR 0009; a Managed Trail since spec 74),
through the API."""

import asyncio
import time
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


def wait(condition, seconds: float = 3.0):
    """The app runs on the client's own loop, in another thread."""
    end = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < end, "timed out"
        time.sleep(0.01)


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


def live(ib, kind):
    return [t for t in ib.openTrades() if t.order.orderType == kind]


def ours(group):
    return group.startswith(f"BE-{SPY.conId}-")


def trails(api):
    return api.get("/api/trails").json()["trails"]


def the_trail(api):
    (trail,) = trails(api)
    return trail


def holding_with_bracket(ib, last=101.5):
    ib.set_holding(SPY, 10, market_price=last, average_cost=100.0)
    stop = leg(ib, SPY, "STP", 10, price=95.0, perm_id=1)
    target = leg(ib, SPY, "LMT", 10, price=110.0, perm_id=2)
    return stop, target


def test_the_stop_moves_to_the_break_even_and_the_app_trails_it(api, ib, events):
    stop, target = holding_with_bracket(ib)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200, response.text
    assert [(w, k) for w, k, _ in events] == [("place", "STP")]
    assert (stop.order.auxPrice, target.order.lmtPrice) == (100.0, 110.0)
    body = response.json()
    assert (body["action"], body["break_even"], body["distance"]) == ("trail", 100.0, 1.5)
    assert body["take_profit_kept"] is True
    assert body["notice"] == "Trailing from 100.00, 1.50 behind"
    trail = the_trail(api)
    assert (trail["mode"], trail["value"], trail["source"], trail["below"]) == ("$", 1.5, "share", True)
    assert (trail["state"], trail["stop"], trail["quantity"]) == ("trailing", 100.0, 10)
    assert exposure(ib) == 10


def test_it_follows_the_price_from_there(api, ib, clock):
    stop, _ = holding_with_bracket(ib)
    be_trail(api, SPY, 10)

    wait(lambda: "SPY" in ib.market_data)
    clock.advance(1)
    api.portal.call(lambda: ib.tick("SPY", last=103.0))

    wait(lambda: stop.order.auxPrice == 101.5)


def test_a_short_trails_over_the_price(api, ib):
    ib.set_holding(SPY, -10, market_price=98.4, average_cost=100.006)
    stop = leg(ib, SPY, "STP", 10, action="BUY", price=105.0)

    response = be_trail(api, SPY, -10)

    assert response.status_code == 200, response.text
    assert stop.order.auxPrice == 100.0
    trail = the_trail(api)
    assert (trail["below"], trail["value"], trail["stop"]) == (False, 1.6, 100.0)


def test_a_long_option_trails_its_premium(api, ib):
    ib.set_holding(CALL, 3, market_price=3.0, average_cost=250.4)
    stop = leg(ib, CALL, "STP", 3, price=1.5)

    response = be_trail(api, CALL, 3)

    assert response.status_code == 200, response.text
    assert stop.order.auxPrice == 2.51
    trail = the_trail(api)
    assert (trail["source"], trail["value"]) == ("premium", 0.49)  # 3.00 - 2.51


def test_a_short_option_is_refused(api, ib):
    ib.set_holding(CALL, -3, market_price=2.0, average_cost=250.0)

    response = be_trail(api, CALL, -3)

    assert response.status_code == 409
    assert "short option" in response.json()["error"]
    assert ib.placed == []


def test_with_no_stop_one_is_created_in_one_group_with_the_take_profit(api, ib, events):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    target = leg(ib, SPY, "LMT", 10, price=110.0)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200, response.text
    assert [(w, k) for w, k, _ in events] == [("cancel", "LMT"), ("place", "STP"), ("place", "LMT")]
    assert target.isDone()
    (stop,) = live(ib, "STP")
    (limit,) = live(ib, "LMT")
    assert (stop.order.auxPrice, stop.order.tif) == (100.0, "GTC")
    assert ours(stop.order.ocaGroup) and stop.order.ocaGroup == limit.order.ocaGroup
    assert response.json()["take_profit_kept"] is True
    assert the_trail(api)["stop"] == 100.0
    assert exposure(ib) == 10


def test_stops_covering_part_of_the_holding_are_moved_and_it_says_so(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    a = leg(ib, SPY, "STP", 6, price=95.0, perm_id=1)

    body = be_trail(api, SPY, 10).json()

    assert a.order.auxPrice == 100.0
    assert body["uncovered"] == 4
    assert "4 of 10" in body["notice"]
    assert the_trail(api)["quantity"] == 6


@pytest.mark.parametrize("last", [100.0, 100.004, 99.0])
def test_a_cushion_under_a_tick_is_refused_and_nothing_is_sent(api, ib, last):
    stop, target = holding_with_bracket(ib, last=last)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Not in profit yet"
    assert ib.placed == [] and ib.cancelled == []
    assert trails(api) == []


def test_exactly_one_tick_of_cushion_is_enough(api, ib):
    ib.set_holding(SPY, 10, market_price=100.01, average_cost=100.0)

    assert be_trail(api, SPY, 10).status_code == 200
    assert the_trail(api)["value"] == 0.01


def test_an_own_trailing_stop_refuses(api, ib):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    leg(ib, SPY, "TRAIL", 10, price=0.5)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Already trailing"
    assert ib.placed == []


def test_a_managed_trail_refuses_another(api, ib):
    holding_with_bracket(ib)
    assert be_trail(api, SPY, 10).status_code == 200
    placed = len(ib.placed)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert response.json()["error"] == "Already trailing"
    assert preview(api, SPY).json()["reason"] == "Already trailing"
    assert len(ib.placed) == placed


def test_a_stop_ib_turns_down_starts_no_trail(api, ib):
    stop, _ = holding_with_bracket(ib)
    ib.modification_error = (201, "Order rejected")

    response = be_trail(api, SPY, 10)

    assert response.status_code == 409
    assert "Order rejected" in response.json()["error"]
    assert trails(api) == []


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
    assert (body["managed"], body["action"], body["resends"]) == (True, "move", [])
    assert ib.placed == []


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
    ib.ignores_modifications = True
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
    assert the_trail(api)["value"] == 1.3


def test_after_a_be_stop_the_take_profits_stay_where_they_are(api, ib, events):
    ib.set_holding(SPY, 10, market_price=101.5, average_cost=100.0)
    group = f"BE-{SPY.conId}-1"
    leg(ib, SPY, "STP", 10, price=100.0, perm_id=1, oca=group)
    a = leg(ib, SPY, "LMT", 5, price=110.0, perm_id=2, oca=group)
    b = leg(ib, SPY, "LMT", 5, price=112.0, perm_id=3, oca=group)

    response = be_trail(api, SPY, 10)

    assert response.status_code == 200, response.text
    assert events == []  # the stop was there already
    assert not a.isDone() and not b.isDone()
    assert the_trail(api)["stop"] == 100.0
