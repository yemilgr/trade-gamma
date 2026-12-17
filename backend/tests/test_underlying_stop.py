"""Buy Call / Buy Put with an Underlying stop (spec 69, ticket 02, ADR 0028):
the Bracket's stop is a market sell of the option with a condition on the
underlying's price, through the API."""

import pytest
from conftest import make_trade
from ib_async import Option, Order, PriceCondition
from test_orders import account_of, paper_account, wait_for, with_trading
from test_orders_options import TODAY, chain_of, line, refusal

from src import protective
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
    (_, entry), (contract, sell), (_, target) = ib.placed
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
    # It hangs from the entry beside the take profit, which stays on the premium
    assert sell.parentId == target.parentId == entry.orderId
    assert (target.orderType, target.lmtPrice) == ("LMT", 1.4)
    assert [o.transmit for _, o in ib.placed] == [False, False, True]


def test_without_a_take_profit_the_stop_is_what_activates_the_bracket(serve, ports, ib):
    with serve(ports.listen(), **(TRADING | {"opt_tp_percent": None})) as client:
        ready(ib, client)
        assert place(client, quantity=1, underlying_stop=396.0).status_code == 200

    assert [(o.orderType, o.transmit) for _, o in ib.placed] == [("LMT", False), ("MKT", True)]


def test_with_the_field_blank_the_stop_is_the_settings_percent_of_the_premium(client, ib):
    assert place(client, quantity=1).status_code == 200

    assert [(o.orderType, o.auxPrice) for _, o in ib.placed][1] == ("STP", 0.8)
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
    # The premium's stop isn't sent
    assert (body["stop_loss"], body["stop_loss_percent"]) == (None, None)
    assert (body["take_profit"], body["take_profit_percent"]) == (1.4, 40.0)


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

    wait_for(lambda: len(rows(client)) == 3)
    assert [row["underlying_stop"] for row in account_of(client)["orders"] if row["type"] == "MKT"] == [
        {"price": 396.0, "above": False}
    ]
    assert [row["underlying_stop"] for row in account_of(client)["orders"] if row["type"] == "LMT"] == [
        None, None,
    ]  # fmt: skip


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


REASON = "has an underlying stop (TSLA ≤ 396.00)"


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("break-even-stop", {}),
        ("break-even-trail", {}),
        ("protect", {"kind": "stop", "price": 2.0}),
        ("protect", {"kind": "trail", "price": 2.0}),
        ("protect", {"kind": "take_profit", "price": 6.0}),
        ("bracket", {"stop": 2.0, "take_profit": 6.0}),
        ("bracket", {"take_profit": 6.0}),
    ],
)
def test_what_would_touch_its_protection_is_refused_naming_it(client, ib, held, path, body):
    url = f"/api/{path}/{CALL.conId}"

    assert REASON in refusal(client.post(url, json={"quantity": 4, **body}))

    preview = client.get(url, params=body).json()
    assert preview["eligible"] is False and REASON in preview["reason"]
    assert ib.placed == [] and ib.cancelled == []


def test_one_under_an_entry_that_has_not_filled_protects_nothing_yet(client, ib):
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    entry = ib.rest(CALL, Order(action="BUY", orderType="LMT", totalQuantity=1, lmtPrice=3.0))
    ib.rest(CALL, underlying_stop(1, parentId=entry.order.orderId))

    body = {"kind": "stop", "price": 2.0, "quantity": 4}
    assert client.post(f"/api/protect/{CALL.conId}", json=body).status_code == 200


def test_one_under_an_entry_partly_filled_protects_what_filled(client, ib):
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    entry = ib.rest(CALL, Order(action="BUY", orderType="LMT", totalQuantity=5, lmtPrice=3.0))
    entry.orderStatus.filled = 2
    ib.rest(CALL, underlying_stop(5, parentId=entry.order.orderId))

    body = {"kind": "stop", "price": 2.0, "quantity": 2}
    assert REASON in refusal(client.post(f"/api/protect/{CALL.conId}", json=body))
    assert client.get(f"/api/bracket/{CALL.conId}").json()["eligible"] is False
    assert len(ib.placed) == 0
