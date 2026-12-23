"""Hand to IB (spec 74, ticket 07): a Managed Trail turned into IB's `TRAIL`."""

import pytest
from test_protect import leg, live, new_orders
from test_trail_engine import (  # noqa: F401
    SPY,
    api,
    last,
    long_spy,
    place,
    settle,
    stop_of,
    trails,
)

from src.managed_trail import hand_refusal, handed_over


def hand(api, contract=SPY, quantity=10):
    return api.post(f"/api/trail/{contract.conId}/hand-to-ib", json={"quantity": quantity})


def test_it_sends_a_trail_from_the_level_now(api, ib, clock):
    long_spy(ib)
    place(api)
    last(api, clock, ib, "SPY", 103.0, expect=100.5)

    response = hand(api)

    assert response.status_code == 200, response.text
    assert live(ib, "STP") == []
    (sent,) = new_orders(ib, "TRAIL")
    assert (sent.action, sent.totalQuantity, sent.tif) == ("SELL", 10, "GTC")
    assert (sent.trailStopPrice, sent.auxPrice) == (100.5, 2.5)
    body = response.json()
    assert (body["price"], body["distance"]) == (100.5, 2.5)
    assert body["notice"].startswith("IB trails it from 100.50, 2.50 behind")
    assert trails(api) == []


def test_a_percent_trail_keeps_its_percent(api, ib):
    long_spy(ib, last=100.0)
    place(api, price=98.0, mode="%")

    response = hand(api)

    assert response.status_code == 200, response.text
    (sent,) = new_orders(ib, "TRAIL")
    assert (sent.trailStopPrice, sent.trailingPercent) == (98.0, 2.0)
    assert response.json()["notice"].startswith("IB trails it from 98.00, 2% behind")


def test_a_short_is_handed_as_a_buy(api, ib):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)
    place(api, price=101.0, quantity=-10)

    assert hand(api, quantity=-10).status_code == 200
    (sent,) = new_orders(ib, "TRAIL")
    assert (sent.action, sent.trailStopPrice, sent.auxPrice) == ("BUY", 101.0, 2.0)


def test_the_take_profit_stays_beside_it(api, ib):
    long_spy(ib)
    leg(ib, SPY, "LMT", 10, price=110.0)
    place(api)

    assert hand(api).status_code == 200
    (sent,) = new_orders(ib, "TRAIL")
    (limit,) = live(ib, "LMT")
    assert limit.order.lmtPrice == 110.0
    assert sent.ocaGroup == limit.order.ocaGroup != ""


def test_if_ib_turns_it_down_the_stop_is_put_back_and_the_trail_goes_on(api, ib, clock):
    long_spy(ib)
    place(api)
    ib.placement_errors["TRAIL"] = (201, "Order rejected - TRAIL not allowed")

    response = hand(api)

    assert response.status_code == 409
    assert "TRAIL not allowed" in response.json()["error"]
    assert "the stop was put back" in response.json()["error"]
    assert stop_of(ib).auxPrice == 99.0
    settle()
    (trail,) = trails(api)
    assert (trail["state"], trail["stop"]) == ("trailing", 99.0)
    last(api, clock, ib, "SPY", 103.0, expect=100.5)


def test_it_is_not_offered_while_it_waits_to_start(api, ib):
    long_spy(ib)
    place(api, start_price=105.0)
    placed = len(ib.placed)

    response = hand(api)

    assert response.status_code == 409
    assert "waiting to start" in response.json()["error"]
    assert len(ib.placed) == placed and ib.cancelled == []


def test_a_paused_trail_can_be_handed(api, ib):
    long_spy(ib)
    place(api)
    api.post(f"/api/trail/{SPY.conId}/pause")

    assert hand(api).status_code == 200
    assert trails(api) == []


@pytest.mark.parametrize(
    "last_price, quantity, error",
    [(98.0, 10, "below the market"), (101.5, 8, "not 8")],
)
def test_what_cant_be_handed_sends_nothing(api, ib, last_price, quantity, error):
    long_spy(ib)
    place(api)
    ib.set_holding(SPY, 10, market_price=last_price, average_cost=100.0)
    placed = len(ib.placed)

    response = hand(api, quantity=quantity)

    assert response.status_code == 409
    assert error in response.json()["error"]
    assert len(ib.placed) == placed and ib.cancelled == []


def test_with_no_trail_there_is_nothing_to_hand(api, ib):
    long_spy(ib)

    response = hand(api)

    assert response.status_code == 409
    assert response.json()["error"] == "There is no trail on that holding"


@pytest.mark.parametrize(
    "mode, value, sent",
    [
        ("$", 2.5, (2.5, None)),
        ("%", 2.0, (None, 2.0)),
        # The other modes take the distance there is then
        ("atr", 2.0, (1.75, None)),
        ("candles", 3, (1.75, None)),
    ],
)
def test_what_ib_trails_by(mode, value, sent):
    assert handed_over(mode, value, stop=100.5, price=102.25, tick=0.01) == sent


def test_why_it_is_not_offered():
    assert hand_refusal("share", None) is None
    assert "waiting to start" in hand_refusal("share", 105.0)
    assert "Underlying stop" in hand_refusal("underlying", None)
