"""Buy Call / Buy Put with an Underlying stop (spec 69, ticket 02, ADR 0028):
the Bracket's stop is a market sell of the option with a condition on the
underlying's price, through the API."""

from datetime import datetime

import pytest
from conftest import make_trade
from ib_async import Option, Order, PriceCondition, Stock
from test_orders import account_of, paper_account, wait_for, with_trading
from test_orders_options import TODAY, chain_of, line, refusal

from src import protective
from src.models import ET
from src.refused import Refused

TRADING = {"opt_budget_percent": 10.0, "daily_loss_percent": 5.0, "opt_tp_percent": 40.0}
MARK = "tk:underlying-stop"


def ready(ib, client):
    """TSLA at 398, with a 400 call and a 396 put quoted at $1.00, deltas of
    0.40, and an account of $10,000."""
    paper_account(ib, "10000", "10000")
    ib.snapshot_data["TSLA"] = {"bid": 397.95, "ask": 398.05, "last": 398.0}
    quotes = {
        (TODAY, 400, "C"): line(0.99, 1.01, 0.40, volume=2000),
        (TODAY, 396, "P"): line(0.99, 1.01, -0.40, volume=2000),
    }
    chain_of(ib, quotes, symbol="TSLA", strikes=(396, 400))
    with_trading(ib, client)


@pytest.fixture
def client(serve, ports, ib):
    with serve(ports.listen(), **TRADING, opt_sl_percent=20.0) as client:
        ready(ib, client)
        yield client


def ask(client, option="call", endpoint="/api/orders/preview", symbol="TSLA", **body):
    return client.post(endpoint, json={"symbol": symbol, "option": option, **body})


def place(client, option="call", **body):
    return ask(client, option, "/api/orders", **body)


# --- The order ------------------------------------------------------------------


@pytest.mark.parametrize(("option", "stop", "above"), [("call", 396.0, False), ("put", 400.0, True)])
def test_the_stop_sells_at_market_when_the_underlying_crosses_it(client, ib, option, stop, above):
    response = place(client, option, quantity=5, underlying_stop=stop)

    assert response.status_code == 200, response.text
    (_, entry), (contract, sell) = ib.placed
    assert contract.secType == "OPT"
    assert (sell.action, sell.orderType, sell.totalQuantity, sell.tif) == ("SELL", "MKT", 5, "GTC")
    tsla = ib._stock_con_ids["TSLA"]
    assert sell.conditions == [
        PriceCondition(isMore=above, price=stop, conId=tsla, exch="SMART")
    ]
    assert (sell.conditionsIgnoreRth, sell.conditionsCancelOrder, sell.outsideRth) == (
        False, False, False,
    )  # fmt: skip
    assert sell.orderRef == MARK
    # It hangs from the entry, alone: beside it IB holds a take profit back
    # for margin, so the settings' isn't sent
    assert sell.parentId == entry.orderId
    assert [o.transmit for _, o in ib.placed] == [False, True]


def test_with_the_field_blank_the_legs_are_the_settings_percents_of_the_premium(client, ib):
    assert place(client, quantity=1).status_code == 200

    (_, stop), (_, target) = ib.placed[1:]
    assert (stop.orderType, stop.auxPrice) == ("STP", 0.8)
    assert (target.orderType, target.lmtPrice) == ("LMT", 1.4)
    assert all(o.conditions == [] for _, o in ib.placed)


def test_an_index_s_condition_is_on_the_index_at_its_exchange(serve, ports, ib):
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        ib.snapshot_data["SPX"] = {"last": 5000.0}
        quotes = {(TODAY, 5000, "C"): line(2.00, 2.10, 0.40, volume=2000)}
        chain_of(ib, quotes, symbol="SPX", strikes=(5000,))

        response = place(client, symbol="SPX", quantity=1, underlying_stop=4990.0)

    assert response.status_code == 200, response.text
    [condition] = ib.placed[1][1].conditions
    assert (condition.conId, condition.exch) == (ib._stock_con_ids["SPX"], "CBOE")


def test_an_order_with_the_mark_and_no_condition_is_never_sent(ib):
    contract = Option("TSLA", TODAY, 400, "C", "SMART", conId=9)

    with pytest.raises(Refused, match="condition"):
        protective.send(ib, contract, Order(action="SELL", orderType="MKT", orderRef=MARK))

    assert ib.placed == []


# --- What is refused ------------------------------------------------------------


@pytest.mark.parametrize(
    ("option", "stop", "reason"),
    [
        ("call", 400.0, "TSLA: underlying stop $400.00 must be below $398.00 for a call"),
        ("call", 398.0, "TSLA: underlying stop $398.00 must be below $398.00 for a call"),
        # It goes on the cent before its side is looked at
        ("call", 397.996, "TSLA: underlying stop $398.00 must be below $398.00 for a call"),
        ("put", 396.0, "TSLA: underlying stop $396.00 must be above $398.00 for a put"),
        ("call", 0, "Underlying stop must be positive (got 0)"),
        ("call", -5, "Underlying stop must be positive (got -5)"),
        ("call", 0.001, "Underlying stop must be at least $0.01"),
    ],
)
def test_a_stop_that_would_fire_at_once_or_is_no_price_is_refused(client, ib, option, stop, reason):
    assert refusal(ask(client, option, quantity=1, underlying_stop=stop)) == reason
    assert refusal(place(client, option, quantity=1, underlying_stop=stop)) == reason
    assert ib.placed == []


def test_without_a_price_of_the_underlying_it_is_refused(client, ib):
    ib.snapshot_data["TSLA"] = {}

    assert "No price available for TSLA" in refusal(place(client, quantity=1, underlying_stop=396.0))
    assert ib.placed == []


def test_an_open_of_shares_has_no_underlying_stop(client, ib):
    body = {"symbol": "TSLA", "side": "long", "quantity": 1, "underlying_stop": 396.0}

    for endpoint in ("/api/orders/preview", "/api/orders"):
        message = refusal(client.post(endpoint, json=body))
        assert message == "An Underlying stop is for options only: this is an Open of shares"
    assert ib.placed == []


def test_the_place_looks_at_the_underlying_again_after_the_preview(client, ib):
    assert ask(client, quantity=1, underlying_stop=396.0).status_code == 200
    ib.snapshot_data["TSLA"] = {"bid": 395.0, "ask": 395.1, "last": 395.0}

    assert "must be below $395.00" in refusal(place(client, quantity=1, underlying_stop=396.0))
    assert ib.placed == []


def test_the_underlying_crossing_the_stop_while_a_contract_is_quoted_is_refused(client, ib):
    quoting = ib.reqMktData

    def falling(contract, *args, **kwargs):
        if contract.secType == "OPT":
            ib.snapshot_data["TSLA"] = {"bid": 395.0, "ask": 395.1, "last": 395.0}
        return quoting(contract, *args, **kwargs)

    ib.reqMktData = falling

    assert "must be below $395.00" in refusal(place(client, quantity=1, underlying_stop=396.0))
    assert ib.placed == []


# --- The preview ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("option", "stop", "per_contract", "at_stop"),
    [
        ("call", 396.0, 80.0, 400.0),
        ("put", 400.0, 80.0, 400.0),
        # Never over the premium
        ("call", 394.0, 100.0, 500.0),
        ("put", 402.0, 100.0, 500.0),
        ("call", 397.7, 12.0, 60.0),
    ],
)
def test_the_preview_estimates_the_loss_at_the_stop(client, ib, option, stop, per_contract, at_stop):
    body = ask(client, option, quantity=5, underlying_stop=stop).json()

    assert (body["underlying_stop"], body["spot"]) == (stop, 398.0)
    assert (body["loss_per_contract"], body["loss_at_stop"]) == (per_contract, at_stop)
    assert body["cost"] == 500.0
    # Neither of the premium's legs is sent
    assert (body["stop_loss"], body["stop_loss_percent"]) == (None, None)
    assert (body["take_profit"], body["take_profit_percent"]) == (None, None)


def test_half_a_cent_of_the_loss_goes_up_as_on_the_page(client, ib):
    # 0.2507 x $0.50 x 100 = $12.535
    ib.option_data["TSLA 20261022 400C"] = line(0.99, 1.01, 0.2507, volume=2000)

    body = ask(client, quantity=1, underlying_stop=397.5).json()

    assert body["loss_per_contract"] == 12.54


def test_the_stop_is_previewed_on_the_cent(client):
    assert ask(client, quantity=1, underlying_stop=395.996).json()["underlying_stop"] == 396.0


def test_a_blank_quantity_is_still_the_budget_s(client):
    # 10 % of $10,000 at $100 a contract
    assert ask(client, underlying_stop=396.0).json()["quantity"] == 10


def test_with_the_field_blank_the_preview_has_no_underlying_stop(client):
    body = ask(client, quantity=1).json()

    assert (body["underlying_stop"], body["spot"]) == (None, None)
    # The premium's stop: $1.00 to $0.80
    assert (body["loss_per_contract"], body["loss_at_stop"]) == (20.0, 20.0)
    assert (body["stop_loss"], body["stop_loss_percent"]) == (0.8, 20.0)


# --- The orders list ------------------------------------------------------------


CALL = Option("TSLA", "20261106", 400, "C", "SMART", "100", "USD", conId=400400)


def underlying_stop(quantity=4, price=396.0, ref=MARK, **fields):
    return Order(
        action="SELL", orderType="MKT", totalQuantity=quantity, tif="GTC", orderRef=ref,
        conditions=[PriceCondition(isMore=False, price=price, conId=76792991, exch="SMART")],
        **fields,
    )  # fmt: skip


def rows(client):
    return {row["id"]: row["underlying_stop"] for row in account_of(client)["orders"]}


def test_each_order_says_the_price_of_the_underlying_it_stops_at(client, ib):
    place(client, quantity=1, underlying_stop=396.0)
    client.portal.call(ib.openOrderEvent.emit, ib.my_trades[-1])

    wait_for(lambda: len(rows(client)) == 2)
    assert [row["underlying_stop"] for row in account_of(client)["orders"] if row["type"] == "MKT"] == [
        {"price": 396.0, "above": False}
    ]
    assert [row["underlying_stop"] for row in account_of(client)["orders"] if row["type"] == "LMT"] == [None]


def test_it_is_known_by_its_mark_when_ib_lists_it_again(serve, ports, ib):
    """After a restart: not a conditional order placed in TWS."""
    theirs, ours = make_trade(CALL, perm_id=1), make_trade(CALL, perm_id=2)
    theirs.order = underlying_stop(ref="", permId=1)
    ours.order = underlying_stop(permId=2)
    ib.open_orders = [theirs, ours]

    with serve(ports.listen()) as client:
        wait_for(lambda: len(account_of(client).get("orders") or []) == 2)
        assert rows(client) == {1: None, 2: {"price": 396.0, "above": False}}


# --- With the holding open ------------------------------------------------------


@pytest.fixture
def held(ib, client):
    """Four calls held, with their Underlying stop and a take profit."""
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    stop = ib.rest(CALL, underlying_stop(permId=1, parentId=7))
    target = ib.rest(
        CALL,
        Order(
            action="SELL", orderType="LMT", totalQuantity=4, lmtPrice=5.0, tif="GTC", permId=2,
            parentId=7,
        ),
    )  # fmt: skip
    return stop, target


def test_close_cancels_it(client, ib, held):
    response = client.post(f"/api/close/{CALL.conId}", json={"quantity": 4, "half": False})

    assert response.status_code == 200
    assert all(trade.isDone() for trade in held)
    assert [(o.orderType, o.conditions, o.orderRef) for _, o in ib.placed] == [("MKT", [], "")]


def test_close_half_shrinks_it_with_its_condition(client, ib, held):
    stop, _ = held

    response = client.post(f"/api/close/{CALL.conId}", json={"quantity": 4, "half": True})

    assert response.status_code == 200
    [shrunk] = [o for _, o in ib.placed if o.orderId == stop.order.orderId]
    assert (shrunk.totalQuantity, shrunk.conditions, shrunk.orderRef) == (
        2, stop.order.conditions, MARK,
    )  # fmt: skip


def test_its_quantity_can_be_changed_with_its_condition(client, ib, held):
    stop, target = held

    response = client.put("/api/orders/1/quantity", json={"quantity": 3})

    assert response.status_code == 200, response.text
    # The stop side first
    (_, first), (_, second) = ib.placed
    assert (first.orderId, first.totalQuantity, first.conditions, first.orderRef) == (
        stop.order.orderId, 3, stop.order.conditions, MARK,
    )  # fmt: skip
    assert (second.orderId, second.totalQuantity) == (target.order.orderId, 3)


def test_one_that_lost_its_condition_is_not_shrunk_nor_the_half_sent(client, ib, held):
    stop, _ = held
    stop.order.conditions = []

    response = client.post(f"/api/close/{CALL.conId}", json={"quantity": 4, "half": True})

    assert response.status_code == 409 and "condition" in response.json()["error"]
    assert ib.placed == [] and ib.cancelled == []


# --- The actions that replace it (ticket 05) ----------------------------------------


@pytest.fixture
def resting(ib, client):
    """Four calls held at 3.00, with only their Underlying stop at 396.00 and TSLA at 398."""
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    return ib.rest(CALL, underlying_stop(permId=1, parentId=7, ocaGroup="7", ocaType=3), "PreSubmitted")


STOP = {"kind": "stop", "price": 2.0}
TRAIL = {"kind": "trail", "price": 2.0}
# What each action leaves on the holding: the order's type, its price and where a trail starts
REPLACING = [
    ("break-even-stop", {}, "STP", (3.0,)),
    ("break-even-trail", {}, "TRAIL", (0.5, 3.0)),
    ("protect", STOP, "STP", (2.0,)),
    ("protect", TRAIL, "TRAIL", (1.5, 2.0)),
]
ACTIONS = [(path, body) for path, body, *_ in REPLACING]
NAMED = "replaces the underlying stop at 396.00"


def act(client, path, body, quantity=4):
    return client.post(f"/api/{path}/{CALL.conId}", json={"quantity": quantity, **body})


def preview_of(client, path, body):
    return client.get(f"/api/{path}/{CALL.conId}", params=body).json()


def stops_left(ib):
    """The live orders that stop the holding's loss."""
    return [t.order for t in ib.openTrades() if protective.on_loss_side(t.order)]


@pytest.mark.parametrize(("path", "body", "kind", "prices"), REPLACING)
def test_a_new_stop_replaces_it(client, ib, resting, path, body, kind, prices):
    seen = preview_of(client, path, body)
    assert (seen["eligible"], seen["reason"]) == (True, None)
    assert seen["replaces_underlying"] == [396.0]
    assert seen.get("action", "replace") == "replace"
    assert ib.placed == [] and ib.cancelled == []

    response = act(client, path, body)

    assert response.status_code == 200, response.text
    assert NAMED in response.json()["notice"]
    assert resting.isDone()
    [(_, new)] = ib.placed
    assert stops_left(ib) == [new]
    assert (new.orderType, new.action, new.totalQuantity, new.tif) == (kind, "SELL", 4, "GTC")
    assert (new.auxPrice, *([new.trailStopPrice] if kind == "TRAIL" else [])) == prices
    # An ordinary order: nothing of the one it replaces goes with it
    assert (new.conditions, new.orderRef, new.parentId) == ([], "", 0)


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_it_is_cancelled_before_the_new_stop_is_sent(client, ib, resting, path, body):
    place = ib.placeOrder
    cancelled_by_then = []

    def placing(contract, order):
        cancelled_by_then.append(resting.isDone())
        return place(contract, order)

    ib.placeOrder = placing

    assert act(client, path, body).status_code == 200
    assert cancelled_by_then == [True]


@pytest.mark.parametrize(("path", "body"), ACTIONS)
@pytest.mark.parametrize("option", ["call", "put"])
def test_if_ib_turns_the_new_stop_down_it_is_put_back_as_it_was(client, ib, path, body, option):
    contract = CALL if option == "call" else PUT
    old = underlying_stop(price=396.0 if option == "call" else 400.0, permId=1, parentId=7)
    old.conditions[0].isMore = option == "put"
    old.conditionsCancelOrder = False
    ib.set_holding(contract, 4, market_price=3.5, average_cost=300)
    ib.rest(contract, old, "PreSubmitted")
    ib.placement_errors = {"STP": (201, "Order rejected"), "TRAIL": (201, "Order rejected")}

    response = client.post(f"/api/{path}/{contract.conId}", json={"quantity": 4, **body})

    error = refusal(response)
    assert "Order rejected" in error and "the underlying stop was put back" in error
    [back] = stops_left(ib)
    assert back.orderId != old.orderId
    assert (back.action, back.orderType, back.totalQuantity, back.tif) == ("SELL", "MKT", 4, "GTC")
    assert (back.orderRef, back.conditions) == (MARK, old.conditions)
    assert (back.conditionsIgnoreRth, back.conditionsCancelOrder) == (False, False)


def test_if_it_cannot_be_put_back_either_the_refusal_says_there_is_no_stop(client, ib, resting):
    ib.rejects_types = {"STP", "MKT"}

    assert "the holding has NO stop now" in refusal(act(client, "protect", STOP))
    assert stops_left(ib) == []


def test_it_is_not_put_back_beside_a_new_stop_that_may_be_live(client, ib, resting, monkeypatch):
    """IB says nothing of the new stop nor of its cancel: with both there, the
    holding would have two."""
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    ib.order_status = "PendingSubmit"
    cancel = ib.cancelOrder

    def cancelling(order):
        if order is resting.order:
            cancel(order)

    ib.cancelOrder = cancelling

    error = refusal(act(client, "protect", STOP))

    assert "may still be live, so nothing was put back" in error
    assert [order.orderType for order in stops_left(ib)] == ["STP"]


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_if_ib_does_not_confirm_its_cancel_nothing_is_sent(
    client, ib, resting, monkeypatch, path, body
):
    monkeypatch.setattr("src.closing.CANCEL_TIMEOUT_SECONDS", 0.2)
    ib.ignores_cancels = True

    assert "did not confirm cancelling the underlying stop" in refusal(act(client, path, body))
    assert ib.placed == [] and stops_left(ib) == [resting.order]


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_if_it_fires_while_it_is_cancelled_nothing_is_sent(client, ib, resting, path, body):
    def filling(order):
        resting.orderStatus.status = "Filled"
        resting.orderStatus.filled = 4

    ib.cancelOrder = filling

    assert "The underlying stop on" in refusal(act(client, path, body))
    assert ib.placed == []


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_if_it_fires_before_it_is_cancelled_nothing_is_sent(client, ib, resting, path, body):
    """While IB is asked for the other applications' orders: the portfolio
    still shows the holding, and a new stop would open a short."""
    listed = ib.reqAllOpenOrdersAsync

    async def firing():
        resting.orderStatus.status = "Filled"
        resting.orderStatus.filled = 4
        return await listed()

    ib.reqAllOpenOrdersAsync = firing

    assert "filled" in refusal(act(client, path, body))
    assert ib.placed == [] and ib.cancelled == []


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_one_that_is_selling_already_is_left_alone(client, ib, resting, path, body):
    resting.orderStatus.filled = 1

    assert "is already selling" in refusal(act(client, path, body))
    assert preview_of(client, path, body)["eligible"] is False
    assert ib.placed == [] and ib.cancelled == []


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_one_that_lost_its_condition_is_not_cancelled(client, ib, resting, path, body):
    """It couldn't be put back."""
    resting.order.conditions = []

    assert "without its condition" in refusal(act(client, path, body))
    assert ib.placed == [] and ib.cancelled == []


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_with_a_take_profit_the_new_stop_is_paired_with_it(client, ib, held, path, body):
    response = act(client, path, body)

    assert response.status_code == 200, response.text
    assert all(trade.isDone() for trade in held)
    (_, stop), (_, target) = ib.placed
    assert [stop] == stops_left(ib)
    assert (target.orderType, target.lmtPrice) == ("LMT", 5.0)
    assert stop.ocaGroup == target.ocaGroup != ""


def test_with_a_take_profit_both_are_put_back_so_only_one_can_sell(client, ib, held):
    ib.rejects_types = {"STP"}

    assert "the underlying stop and the take profit were put back" in refusal(
        act(client, "protect", STOP)
    )
    stop, target = (t.order for t in ib.openTrades())
    assert (stop.orderRef, stop.conditions) == (MARK, held[0].order.conditions)
    assert stop.ocaGroup == target.ocaGroup != ""


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_a_holding_with_several_stops_is_left_with_one(client, ib, resting, path, body):
    """Two Opens of the same contract, and a stop put on another part of it."""
    ib.set_holding(CALL, 10, market_price=3.5, average_cost=300)
    ib.rest(CALL, underlying_stop(3, price=394.0, permId=2, parentId=8), "PreSubmitted")
    ib.rest(CALL, Order(action="SELL", orderType="STP", totalQuantity=3, auxPrice=1.0, permId=3))

    response = act(client, path, body, quantity=10)

    assert response.status_code == 200, response.text
    assert "replaces the underlying stops at 396.00 and 394.00" in response.json()["notice"]
    [left] = stops_left(ib)
    assert left.totalQuantity == 10


@pytest.mark.parametrize(("first", "body"), ACTIONS)
@pytest.mark.parametrize(("then", "after"), [("protect", STOP), ("protect", TRAIL), ("break-even-stop", {})])
def test_one_action_after_another_leaves_one_stop(client, ib, resting, first, body, then, after):
    assert act(client, first, body).status_code == 200
    act(client, then, after)

    assert len(stops_left(ib)) == 1


def test_after_it_is_replaced_a_take_profit_goes_beside_the_new_stop(client, ib, resting):
    assert act(client, "break-even-stop", {}).status_code == 200

    response = act(client, "protect", {"kind": "take_profit", "price": 6.0})

    assert response.status_code == 200, response.text
    assert sorted(t.order.orderType for t in ib.openTrades()) == ["LMT", "STP"]


# --- What is still refused beside it ------------------------------------------------


REASON = "has an underlying stop (TSLA ≤ 396.00): IB would hold a take profit beside it back for margin"


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("protect", {"kind": "take_profit", "price": 6.0}),
        ("bracket", {"stop": 2.0, "take_profit": 6.0}),
        ("bracket", {"take_profit": 6.0}),
        ("bracket", {"stop": 2.0}),
    ],
)
def test_a_take_profit_and_a_bracket_are_refused_beside_it_saying_why(client, ib, resting, path, body):
    assert REASON in refusal(act(client, path, body))

    preview = preview_of(client, path, body)
    assert preview["eligible"] is False and REASON in preview["reason"]
    assert ib.placed == [] and ib.cancelled == []


def test_the_bracket_preview_says_a_stop_alone_can_go(client, ib, resting):
    """What the entry line's SL asks for: it replaces the Underlying stop."""
    body = preview_of(client, "bracket", {})
    assert (body["eligible"], body["stop_eligible"]) == (False, True)

    resting.orderStatus.filled = 1
    assert preview_of(client, "bracket", {})["stop_eligible"] is False


def test_with_none_the_previews_replace_none(client, ib):
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)

    for path, body in ACTIONS:
        assert preview_of(client, path, body)["replaces_underlying"] == []
    bracket = preview_of(client, "bracket", {})
    assert (bracket["eligible"], bracket["stop_eligible"]) == (True, True)


def test_one_under_an_entry_that_has_not_filled_protects_nothing_yet(client, ib):
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    entry = ib.rest(CALL, Order(action="BUY", orderType="LMT", totalQuantity=1, lmtPrice=3.0))
    pending = ib.rest(CALL, underlying_stop(1, parentId=entry.order.orderId))

    assert act(client, "protect", STOP).status_code == 200
    assert not pending.isDone()


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_one_under_an_entry_partly_filled_waits_for_the_rest(client, ib, path, body):
    """Replaced now, what is still to fill would have no stop; kept, what has
    filled would have two."""
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    entry = ib.rest(CALL, Order(action="BUY", orderType="LMT", totalQuantity=5, lmtPrice=3.0))
    entry.orderStatus.filled = 2
    ib.rest(CALL, underlying_stop(5, parentId=entry.order.orderId))

    assert "partly filled Open" in refusal(act(client, path, body, quantity=2))
    bracket = preview_of(client, "bracket", {})
    assert (bracket["eligible"], bracket["stop_eligible"]) == (False, False)
    assert ib.placed == [] and ib.cancelled == []


# --- Moving it (ticket 06) --------------------------------------------------------


PUT = Option("TSLA", "20261106", 396, "P", "SMART", "100", "USD", conId=396396)


def move(client, price, order_id=1):
    return client.put(f"/api/orders/{order_id}/price", json={"price": price})


def test_moving_it_changes_only_the_price_of_its_condition(client, ib, resting):
    before = resting.order.conditions[0]

    response = move(client, 397.254)

    # To the cent
    assert response.status_code == 200, response.text
    assert response.json() == {"order_id": resting.order.orderId, "price": 397.25}
    [(contract, sent)] = ib.placed
    assert contract.conId == CALL.conId
    assert sent.conditions == [
        PriceCondition(isMore=False, price=397.25, conId=76792991, exch="SMART")
    ]
    assert (sent.orderId, sent.permId, sent.parentId) == (resting.order.orderId, 1, 7)
    assert (sent.action, sent.orderType, sent.totalQuantity, sent.tif) == ("SELL", "MKT", 4, "GTC")
    assert (sent.ocaGroup, sent.ocaType, sent.orderRef) == ("7", 3, MARK)
    assert (sent.conditionsIgnoreRth, sent.conditionsCancelOrder) == (False, False)
    assert sent.transmit is True
    # The resting order's own condition was never touched: IB's answer replaced it
    assert before.price == 396.0


def test_it_can_go_past_where_the_underlying_was_at_the_entry(client, ib, resting):
    """Over the option's average price and over the 398 it was bought at: only
    the underlying's price now counts."""
    ib.snapshot_data["TSLA"] = {"bid": 404.95, "ask": 405.05, "last": 405.0}

    assert move(client, 403.0).status_code == 200
    assert resting.order.conditions[0].price == 403.0


@pytest.mark.parametrize("price", [398.0, 397.996, 400.0])
def test_a_calls_stop_at_or_over_the_underlyings_price_is_refused(client, ib, resting, price):
    cents = f"{round(price, 2):.2f}"

    assert refusal(move(client, price)) == (
        f"TSLA: underlying stop ${cents} must be below $398.00 for a call"
    )
    assert ib.placed == []


def test_a_puts_stop_is_kept_over_the_underlyings_price(client, ib):
    ib.set_holding(PUT, 4, market_price=3.5, average_cost=300)
    order = underlying_stop(price=400.0, permId=1)
    order.conditions[0].isMore = True
    stop = ib.rest(PUT, order)

    assert refusal(move(client, 397.0)) == (
        "TSLA: underlying stop $397.00 must be above $398.00 for a put"
    )
    assert ib.placed == []
    assert move(client, 398.5).status_code == 200
    assert (stop.order.conditions[0].price, stop.order.conditions[0].isMore) == (398.5, True)


def test_it_is_judged_by_the_underlying_while_its_entry_rests_too(client, ib):
    """Not by the entry, whose price is the premium."""
    entry = ib.rest(CALL, Order(action="BUY", orderType="LMT", totalQuantity=4, lmtPrice=1.0, permId=2))
    stop = ib.rest(CALL, underlying_stop(permId=1, parentId=entry.order.orderId))

    assert move(client, 397.0).status_code == 200
    assert stop.order.conditions[0].price == 397.0
    assert "must be below $398.00" in refusal(move(client, 399.0))


def test_without_a_price_of_the_underlying_it_is_not_moved(client, ib, resting):
    ib.snapshot_data["TSLA"] = {}

    assert "No price available for TSLA" in refusal(move(client, 397.0))
    assert ib.placed == []


@pytest.mark.parametrize("price", [0, -1, 0.001])
def test_it_is_not_moved_to_no_price(client, ib, resting, price):
    assert refusal(move(client, price)) == "The price must be above zero"
    assert ib.placed == []


def test_the_price_it_has_is_answered_without_asking_ib(client, ib, resting):
    ib.snapshot_requests.clear()

    assert move(client, 396.004).json() == {"order_id": resting.order.orderId, "price": 396.0}
    assert ib.placed == [] and "TSLA" not in ib.snapshot_requests


def test_an_index_stop_goes_on_the_cent_not_on_the_options_tick(client, ib):
    ib.snapshot_data["SPX"] = {"last": 5000.0}
    call = Option("SPX", "20261106", 5000, "C", "SMART", "100", "USD", conId=5000, tradingClass="SPXW")
    stop = ib.rest(call, underlying_stop(price=4990.0, permId=1))

    assert move(client, 4991.23).json()["price"] == 4991.23
    assert stop.order.conditions[0].price == 4991.23


def test_one_that_ends_while_the_underlying_is_priced_is_not_sent(client, ib, resting):
    """It fired, or a Close cancelled it."""
    pricing = ib.reqTickersAsync

    async def fired(*contracts):
        resting.orderStatus.status = "Filled"
        return await pricing(*contracts)

    ib.reqTickersAsync = fired

    assert refusal(move(client, 397.0)) == "That order is no longer open"
    assert ib.placed == []


def test_one_that_lost_its_condition_is_not_moved(client, ib, resting):
    resting.order.conditions = []

    assert "no single price" in refusal(move(client, 397.0))
    assert ib.placed == []


def test_one_of_another_application_is_not_moved(client, ib, resting):
    resting.order.clientId = 99
    ib.open_orders = [resting]

    assert "client ID 0" in refusal(move(client, 397.0))
    assert ib.placed == []


def test_a_move_ib_does_not_take_is_refused_and_it_stays(client, ib, resting, monkeypatch):
    monkeypatch.setattr("src.closing.CANCEL_ORDER_TIMEOUT_SECONDS", 0.2)
    ib.ignores_modifications = True

    assert "did not confirm the new price" in refusal(move(client, 397.0))
    assert resting.order.conditions[0].price == 396.0


def test_a_move_ib_rejects_says_why(client, ib, resting):
    ib.modification_error = (201, "Order rejected - reason: conditions")

    assert "IB rejected the new price" in refusal(move(client, 397.0))
    assert resting.order.conditions[0].price == 396.0


def test_a_move_ib_confirms_only_by_an_event_is_taken(client, ib, resting):
    ib.modifies_by_event = True

    assert move(client, 397.0).status_code == 200


def test_the_orders_list_says_it_can_be_moved(serve, ports, ib):
    ours, lost = make_trade(CALL, perm_id=1), make_trade(CALL, perm_id=2)
    theirs, foreign = make_trade(CALL, perm_id=3), make_trade(CALL, perm_id=4)
    ours.order = underlying_stop(permId=1, orderId=5, clientId=11)
    lost.order = underlying_stop(permId=2, orderId=6, clientId=11)
    lost.order.conditions = []
    # A conditional order with no mark, and another application's
    theirs.order = underlying_stop(ref="", permId=3, orderId=7, clientId=11)
    foreign.order = underlying_stop(permId=4, orderId=8, clientId=99)
    ib.open_orders = [ours, lost, theirs, foreign]

    with serve(ports.listen()) as client:
        wait_for(lambda: len(account_of(client).get("orders") or []) == 4)
        movable = {row["id"]: row["modifiable"] for row in account_of(client)["orders"]}

    assert movable == {1: True, 2: False, 3: False, 4: False}


# --- Put on a holding already open (spec 73) ----------------------------------------


UNDERLYING = {"kind": "underlying_stop", "price": 397.0}
TSLA_ID = 76792991


def hold(ib, contract=CALL, quantity=4):
    ib.set_holding(contract, quantity, market_price=3.5, average_cost=300)


def bracket_of(ib, quantity=4, group="BE-1"):
    """A stop and a take profit on the premium, sharing a group."""
    shared = {"action": "SELL", "totalQuantity": quantity, "tif": "GTC", "ocaGroup": group, "ocaType": 2}
    stop = ib.rest(CALL, Order(orderType="STP", auxPrice=1.0, permId=11, **shared))
    target = ib.rest(CALL, Order(orderType="LMT", lmtPrice=5.0, permId=12, **shared))
    return stop, target


@pytest.mark.parametrize(
    ("contract", "price", "above", "sign"),
    [(CALL, 397.004, False, "≤"), (PUT, 399.004, True, "≥")],
)
def test_it_is_put_on_an_open_holding(client, ib, contract, price, above, sign):
    hold(ib, contract)
    body = {"kind": "underlying_stop", "price": price}
    seen = client.get(f"/api/protect/{contract.conId}", params=body).json()
    assert (seen["eligible"], seen["action"], seen["size"], seen["cancels"]) == (True, "create", 4, [])
    assert seen["note"] is None and ib.placed == []

    response = client.post(f"/api/protect/{contract.conId}", json={"quantity": 4, **body})

    assert response.status_code == 200, response.text
    assert response.json()["notice"] == f"Underlying stop at TSLA {sign} {round(price, 2):.2f}"
    [(sent_on, order)] = ib.placed
    assert sent_on.conId == contract.conId and sent_on.exchange == "SMART"
    assert (order.action, order.orderType, order.totalQuantity, order.tif) == ("SELL", "MKT", 4, "GTC")
    assert (order.orderRef, order.parentId, order.ocaGroup, order.ocaType) == (MARK, 0, "", 0)
    assert order.conditions == [
        PriceCondition(
            isMore=above, price=round(price, 2), conId=ib._stock_con_ids["TSLA"], exch="SMART"
        )
    ]
    assert order.conditionsIgnoreRth is False and order.transmit is True


def test_put_on_a_holding_it_replaces_its_stop_and_take_profit(client, ib):
    hold(ib)
    old = bracket_of(ib)
    seen = preview_of(client, "protect", UNDERLYING)
    assert (seen["action"], seen["cancels"]) == ("replace", ["stop", "take profit"])

    response = act(client, "protect", UNDERLYING)

    assert response.status_code == 200, response.text
    assert "; replaces the stop and the take profit" in response.json()["notice"]
    assert all(trade.isDone() for trade in old)
    [left] = [t.order for t in ib.openTrades()]
    assert (left.orderRef, left.totalQuantity) == (MARK, 4)


def test_put_on_a_holding_it_replaces_a_trailing_stop(client, ib):
    hold(ib)
    assert act(client, "protect", TRAIL).status_code == 200

    assert "replaces the trailing stop" in act(client, "protect", UNDERLYING).json()["notice"]
    [left] = ib.openTrades()
    assert left.order.orderRef == MARK


def test_if_ib_turns_it_down_what_it_replaced_is_put_back_as_a_pair(client, ib):
    hold(ib)
    bracket_of(ib)
    ib.rejects_types = {"MKT"}

    assert "the stop and the take profit were put back" in refusal(act(client, "protect", UNDERLYING))
    stop, target = (t.order for t in ib.openTrades())
    assert (stop.orderType, stop.auxPrice, target.orderType, target.lmtPrice) == ("STP", 1.0, "LMT", 5.0)
    assert stop.ocaGroup == target.ocaGroup != ""


def test_the_one_it_has_is_moved_with_its_quantity(client, ib, resting):
    hold(ib, quantity=6)
    seen = preview_of(client, "protect", UNDERLYING)
    assert (seen["action"], seen["uncovered"], seen["cancels"]) == ("move", 2, [])

    response = act(client, "protect", UNDERLYING, quantity=6)

    assert response.status_code == 200, response.text
    assert "2 of 6" in response.json()["notice"]
    [(_, sent)] = ib.placed
    assert (sent.orderId, sent.totalQuantity) == (resting.order.orderId, 4)
    assert sent.conditions[0].price == 397.0
    assert ib.cancelled == []


def test_several_are_all_moved(client, ib, resting):
    hold(ib, quantity=7)
    other = ib.rest(CALL, underlying_stop(3, price=394.0, permId=2), "PreSubmitted")

    assert act(client, "protect", UNDERLYING, quantity=7).status_code == 200
    assert [t.order.conditions[0].price for t in (resting, other)] == [397.0, 397.0]


def test_if_the_second_is_not_moved_the_first_goes_back(client, ib, resting):
    hold(ib, quantity=7)
    other = ib.rest(CALL, underlying_stop(3, price=394.0, permId=2), "PreSubmitted")
    place = ib.placeOrder

    def placing(contract, order):
        ib.modification_error = (201, "No") if order.orderId == other.order.orderId else None
        return place(contract, order)

    ib.placeOrder = placing

    assert "already moved were put back" in refusal(act(client, "protect", UNDERLYING, quantity=7))
    assert [t.order.conditions[0].price for t in (resting, other)] == [396.0, 394.0]


def test_beside_another_stop_one_is_left_for_the_whole_holding(client, ib, resting):
    hold(ib, quantity=8)
    bracket_of(ib)

    response = act(client, "protect", UNDERLYING, quantity=8)

    assert response.status_code == 200, response.text
    [left] = ib.openTrades()
    assert (left.order.orderRef, left.order.totalQuantity) == (MARK, 8)


@pytest.mark.parametrize(
    ("contract", "price", "reason"),
    [
        (CALL, 398.0, "TSLA: underlying stop $398.00 must be below $398.00 for a call"),
        (PUT, 397.0, "TSLA: underlying stop $397.00 must be above $398.00 for a put"),
        (CALL, 0, "The price must be above zero"),
        (Stock("TSLA", "SMART", "USD", conId=TSLA_ID), 397.0, "for options only"),
    ],
)
def test_one_that_cannot_go_on_the_holding_is_refused(client, ib, contract, price, reason):
    hold(ib, contract)
    body = {"kind": "underlying_stop", "price": price}

    assert reason in refusal(client.post(f"/api/protect/{contract.conId}", json={"quantity": 4, **body}))
    seen = client.get(f"/api/protect/{contract.conId}", params=body).json()
    assert seen["eligible"] is False and reason in seen["reason"]
    assert ib.placed == [] and ib.cancelled == []


def test_a_sold_option_and_a_changed_holding_are_refused(client, ib):
    hold(ib, quantity=-4)
    assert "short option" in refusal(act(client, "protect", UNDERLYING, quantity=-4))
    hold(ib, quantity=3)
    assert "is now 3, not 4" in refusal(act(client, "protect", UNDERLYING))
    assert ib.placed == []


def test_without_a_price_of_the_underlying_nothing_is_cancelled(client, ib):
    hold(ib)
    bracket_of(ib)
    ib.snapshot_data["TSLA"] = {}

    assert "No price available for TSLA" in refusal(act(client, "protect", UNDERLYING))
    assert ib.placed == [] and ib.cancelled == []


def test_if_the_stop_fills_while_the_underlying_is_priced_nothing_is_sent(client, ib):
    hold(ib)
    stop, _ = bracket_of(ib)
    pricing = ib.reqTickersAsync

    async def filling(*contracts):
        stop.orderStatus.status, stop.orderStatus.filled = "Filled", 4
        return await pricing(*contracts)

    ib.reqTickersAsync = filling

    assert "filled meanwhile" in refusal(act(client, "protect", UNDERLYING))
    assert ib.placed == [] and ib.cancelled == []


def test_outside_regular_hours_it_is_taken_and_says_when_it_works(client, ib, clock):
    hold(ib)
    clock.at = datetime(2026, 10, 22, 20, 30, tzinfo=ET)

    assert "only works in regular hours" in preview_of(client, "protect", UNDERLYING)["note"]
    response = act(client, "protect", UNDERLYING)
    assert response.status_code == 200, response.text
    assert "only works in regular hours" in response.json()["notice"]


def test_put_on_an_index_option_it_watches_the_index(client, ib):
    ib.snapshot_data["SPX"] = {"last": 5000.0}
    call = Option("SPX", "20261106", 5000, "C", "SMART", "100", "USD", conId=5000, tradingClass="SPXW")
    hold(ib, call)

    body = {"kind": "underlying_stop", "price": 4990.0, "quantity": 4}
    response = client.post(f"/api/protect/{call.conId}", json=body)

    assert response.status_code == 200, response.text
    [condition] = ib.placed[0][1].conditions
    assert (condition.conId, condition.exch) == (ib._stock_con_ids["SPX"], "CBOE")
