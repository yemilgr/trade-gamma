"""Close and Close Half of a holding (spec 25, ticket 06), through the API."""

import pytest
from conftest import make_trade
from ib_async import Option, Order, Stock

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)
PORT = 7497


@pytest.fixture
def api(serve, ib):
    ib.accounts = ["DU815011"]
    with serve(PORT) as client:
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


def close(api, contract, quantity, half=False):
    return api.post(f"/api/close/{contract.conId}", json={"quantity": quantity, "half": half})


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
