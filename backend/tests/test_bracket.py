"""A Bracket put on a holding (spec 45, ADR 0015), through the API."""

from test_protect import CALL, SPY, api, leg, long_spy  # noqa: F401


def new_orders(ib, kind):
    """The orders of `kind` the app created: once each, as last sent (a regroup
    or a move sends an order again under its id)."""
    last = {o.orderId: o for _, o in ib.placed if o.orderType == kind and o.orderId >= 100}
    return list(last.values())


def bracket(api, contract, stop, take_profit, quantity):
    return api.post(
        f"/api/bracket/{contract.conId}",
        json={"stop": stop, "take_profit": take_profit, "quantity": quantity},
    )


def preview(api, contract):
    return api.get(f"/api/bracket/{contract.conId}")


def test_a_holding_with_none_gets_a_stop_and_a_take_profit_in_one_oca_group(api, ib):
    long_spy(ib)
    ib.rejects_oca_type_revision = True  # IB never revises the group of a live order

    response = bracket(api, SPY, 95.0, 110.0, 10)

    assert response.status_code == 200
    (stop,) = new_orders(ib, "STP")
    (target,) = new_orders(ib, "LMT")
    assert (stop.action, stop.totalQuantity, stop.auxPrice) == ("SELL", 10, 95.0)
    assert (target.action, target.totalQuantity, target.lmtPrice) == ("SELL", 10, 110.0)
    assert stop.ocaGroup == target.ocaGroup != ""
    assert (stop.ocaType, target.ocaType) == (1, 1)
    assert len(response.json()["order_ids"]) == 2


def test_a_short_gets_the_stop_above_and_the_take_profit_below(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)

    assert bracket(api, SPY, 105.0, 90.0, -10).status_code == 200

    (stop,) = new_orders(ib, "STP")
    (target,) = new_orders(ib, "LMT")
    assert (stop.action, target.action) == ("BUY", "BUY")


def test_only_a_stop_or_only_a_take_profit_can_be_placed(api, ib):
    long_spy(ib)

    assert bracket(api, SPY, 95.0, None, 10).status_code == 200
    assert new_orders(ib, "LMT") == []


def test_with_neither_it_is_refused(api, ib):
    long_spy(ib)

    response = bracket(api, SPY, None, None, 10)

    assert response.status_code == 409
    assert ib.placed == []


def test_a_wrong_side_price_refuses_the_whole_bracket_before_sending_anything(api, ib):
    long_spy(ib)

    response = bracket(api, SPY, 95.0, 100.0, 10)  # the take profit is below the market

    assert response.status_code == 409
    assert "take profit" in response.json()["error"]
    assert ib.placed == []


def test_the_stop_and_the_take_profit_the_holding_has_are_moved(api, ib):
    long_spy(ib)
    group = f"BE-{SPY.conId}-1"
    stop = leg(ib, SPY, "STP", 10, price=96.0, perm_id=1, oca=group)
    target = leg(ib, SPY, "LMT", 10, price=105.0, perm_id=2, oca=group)

    assert bracket(api, SPY, 97.0, 108.0, 10).status_code == 200

    assert (stop.order.auxPrice, target.order.lmtPrice) == (97.0, 108.0)
    assert len(ib.openTrades()) == 2


def test_a_trailing_stop_is_replaced_by_the_new_stop(api, ib):
    long_spy(ib)
    trail = leg(ib, SPY, "TRAIL", 10, price=96.0, perm_id=1, oca="")

    assert bracket(api, SPY, 97.0, 108.0, 10).status_code == 200

    assert trail.isDone()
    assert len(new_orders(ib, "STP")) == 1


def test_a_changed_holding_is_refused(api, ib):
    long_spy(ib)

    response = bracket(api, SPY, 95.0, 110.0, 8)

    assert response.status_code == 409
    assert ib.placed == []


def test_when_the_take_profit_is_rejected_the_stop_stays_and_the_error_says_so(api, ib):
    long_spy(ib)
    ib.rejects_types = {"LMT"}

    response = bracket(api, SPY, 95.0, 110.0, 10)

    assert response.status_code == 409
    assert "Stop at 95.00" in response.json()["error"]
    assert "take profit was not placed" in response.json()["error"]
    assert len(new_orders(ib, "STP")) == 1


def test_the_preview_gives_the_prices_to_start_from(api, ib):
    long_spy(ib)
    leg(ib, SPY, "STP", 10, price=96.0, perm_id=1)

    body = preview(api, SPY).json()

    assert body["eligible"] is True
    assert (body["average"], body["last"], body["tick"]) == (100.0, 101.5, 0.01)
    assert (body["stop"], body["take_profit"], body["trailing"]) == (96.0, None, False)


def test_the_preview_of_an_option_has_its_tick(api, ib):
    ib.set_holding(CALL, 2, market_price=3.6, average_cost=360.0)

    body = preview(api, CALL).json()

    assert body["option"] is True
    assert body["average"] == 3.6


def test_a_loose_stop_with_no_group_is_sent_again_in_a_group_with_the_take_profit(api, ib):
    # What a first Bracket left when IB refused to group the stop (10327)
    long_spy(ib)
    ib.rejects_oca_type_revision = True
    old = leg(ib, SPY, "STP", 10, price=96.0, perm_id=1, oca="")
    old.order.ocaType = 0

    response = bracket(api, SPY, 97.0, 108.0, 10)

    assert response.status_code == 200
    assert old.isDone()
    (stop,) = new_orders(ib, "STP")
    (target,) = new_orders(ib, "LMT")
    assert (stop.auxPrice, target.lmtPrice) == (97.0, 108.0)
    assert stop.ocaGroup == target.ocaGroup != ""


def test_an_ungrouped_take_profit_is_sent_again_with_its_price_if_the_stop_fails(api, ib):
    long_spy(ib)
    old = leg(ib, SPY, "LMT", 10, price=108.0, perm_id=1, oca="")
    ib.rejects_types = {"STP"}

    response = bracket(api, SPY, 97.0, 108.0, 10)

    assert response.status_code == 409
    back = [o for o in new_orders(ib, "LMT")]
    assert old.isDone() and back and back[-1].lmtPrice == 108.0


def test_orders_outside_a_group_are_only_replaced_with_both_legs(api, ib):
    long_spy(ib)
    leg(ib, SPY, "STP", 10, price=96.0, perm_id=1, oca="")

    response = bracket(api, SPY, 97.0, None, 10)

    assert response.status_code == 409
    assert "both legs" in response.json()["error"]
    assert ib.placed == []
