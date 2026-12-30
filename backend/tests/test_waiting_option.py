"""A Buy Call / Buy Put that waits for the underlying to touch a drawn price
(spec 75, ticket 03, ADR 0036), through the API."""

import pytest
from ib_async import IB, MarketOrder, Option, PriceCondition
from conftest import option_key
from test_orders import account_of, paper_account, wait_for, with_trading
from test_orders_options import TODAY, chain_of, line, refusal

from src import protective
from src.options import Opt, at_entry
from src.refused import Refused

DRAWING = "8b2f9a34-5a3e-4f5e-9d1c-2a7b6e1f0c11"
OTHER = "0f0e9d8c-7b6a-4958-8776-655443322110"
TRADING = {"opt_budget_percent": 10.0, "daily_loss_percent": 5.0}

# TSLA at 398. A long's entry under it and over it, a short's too
CALL = {"option": "call", "entry_price": 396.0, "underlying_stop": 395.5, "underlying_target": 402.0}
BREAKOUT = {"option": "call", "entry_price": 399.5, "underlying_stop": 397.0, "underlying_target": 402.0}
PUT = {"option": "put", "entry_price": 400.0, "underlying_stop": 400.5, "underlying_target": 394.0}
BREAKDOWN = {"option": "put", "entry_price": 396.5, "underlying_stop": 399.0, "underlying_target": 394.0}


def ready(ib, client, calls=None, puts=None, strikes=(396, 400)):
    """TSLA at 398, with a 400 call and a 396 put quoted at $1.00, deltas of
    0.40 and gammas of 0.05, and an account of $10,000."""
    paper_account(ib, "10000", "10000")
    ib.snapshot_data["TSLA"] = {"bid": 397.95, "ask": 398.05, "last": 398.0}
    quotes = {(TODAY, k, "C"): v for k, v in (calls or {400: line(0.99, 1.01, 0.40, 2000)}).items()}
    quotes |= {(TODAY, k, "P"): v for k, v in (puts or {396: line(0.99, 1.01, -0.40, 2000)}).items()}
    chain_of(ib, quotes, symbol="TSLA", strikes=strikes)
    with_trading(ib, client)


@pytest.fixture
def client(serve, ports, ib):
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        yield client


def body_of(drawn=CALL, drawing=DRAWING, **body):
    return {"symbol": "TSLA", "drawing_id": drawing, "quantity": 2, **drawn, **body}


def preview(client, drawn=CALL, **body):
    return client.post("/api/orders/preview", json=body_of(drawn, **body))


def place(client, drawn=CALL, **body):
    seen = preview(client, drawn, **body)
    if seen.status_code != 200:
        return seen
    asked = body_of(drawn, **body) | {"entry_side": seen.json()["entry_side"]}
    return client.post("/api/orders", json=asked)


def orders(ib):
    return [order for _, order in ib.placed]


# --- The estimate ----------------------------------------------------------------


def opt(right, bid, ask, delta, gamma=0.05):
    contract = Option("TSLA", "20261022", 400, right, "SMART")
    return Opt(contract, bid, ask, 2000, 0, delta, gamma, 0.12)


@pytest.mark.parametrize(
    ("right", "delta", "move", "premium", "expected"),
    [
        ("C", 0.40, -2.0, 0.30, 0.30),
        ("C", 0.40, 1.5, 1.65625, 0.475),
        ("P", -0.40, 2.0, 0.30, -0.30),
        ("P", -0.40, -1.5, 1.65625, -0.475),
        # A tick at least, and the delta within what an option's can be
        ("C", 0.40, -10.0, 0.01, 0.0),
        ("P", -0.40, 10.0, 0.01, 0.0),
        ("C", 0.90, 4.0, 5.0, 1.0),
        ("P", -0.90, -4.0, 5.0, -1.0),
    ],
)
def test_the_premium_and_the_delta_at_the_entry(right, delta, move, premium, expected):
    seen = at_entry(opt(right, 0.99, 1.01, delta), move)

    assert seen.estimate == pytest.approx(premium)
    assert seen.delta == pytest.approx(expected)
    # The quote stays the one of now, which the spread is judged by
    assert (seen.bid, seen.ask, seen.mid) == (0.99, 1.01, pytest.approx(1.0))


def test_a_contract_with_no_quote_has_no_estimate():
    assert at_entry(opt("C", 0.0, 1.0, 0.4), 1.0).estimate is None


# --- The order -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("drawn", "above"), [(CALL, False), (BREAKOUT, True), (PUT, True), (BREAKDOWN, False)]
)
def test_it_buys_at_market_once_the_underlying_touches_the_entry(client, ib, drawn, above):
    response = place(client, drawn)

    assert response.status_code == 200, response.text
    (contract, buy), (_, sell) = ib.placed
    assert contract.secType == "OPT"
    assert (buy.action, buy.orderType, buy.totalQuantity, buy.tif) == ("BUY", "MKT", 2, "DAY")
    tsla = ib._stock_con_ids["TSLA"]
    assert buy.conditions == [
        PriceCondition(isMore=above, price=drawn["entry_price"], conId=tsla, exch="SMART")
    ]
    assert (buy.conditionsIgnoreRth, buy.conditionsCancelOrder, buy.outsideRth) == (False, False, False)
    assert buy.orderRef == f"tk:entry:{DRAWING}"
    assert (sell.action, sell.orderType, sell.tif, sell.parentId) == ("SELL", "MKT", "GTC", buy.orderId)
    assert sell.conditions[0].price == drawn["underlying_stop"]
    assert [o.transmit for o in orders(ib)] == [False, True]


def test_the_preview_gives_the_values_now_and_at_the_entry(client, ib):
    told = preview(client).json()

    assert (told["order_type"], told["entry_side"]) == ("MKT", "below")
    assert (told["entry_price"], told["price"], told["spot"]) == (396.0, 398.0, 398.0)
    # 1.00 - 0.40 × 2 + ½ × 0.05 × 4, and 0.40 - 0.05 × 2
    assert (told["entry"], told["option"]["delta"]) == (0.3, 0.3)
    assert (told["option"]["premium_now"], told["option"]["delta_now"]) == (1.0, 0.4)
    # |0.30| × $0.50 from the entry to the stop
    assert (told["loss_per_contract"], told["loss_at_stop"], told["cost"]) == (15.0, 30.0, 60.0)
    assert (told["underlying_stop"], told["underlying_target"]) == (395.5, 402.0)
    assert (told["stop_loss"], told["take_profit"]) == (None, None)
    assert ib.placed == []


def test_the_loss_is_the_whole_premium_at_most(client):
    told = preview(client, underlying_stop=390.0).json()

    assert told["loss_per_contract"] == 30.0


@pytest.mark.parametrize(
    ("config", "quantity", "by"),
    [
        # $100 of Risk over $15 a contract
        ({"opt_risk_percent": 1.0}, 6, "risk"),
        # 10 % of the cash over the $30 the contract is estimated to cost then, not $100
        ({}, 33, "budget"),
    ],
)
def test_the_risk_and_the_budget_size_it_with_those_values(serve, ports, ib, config, quantity, by):
    with serve(ports.listen(), **TRADING, **config) as client:
        ready(ib, client)

        told = preview(client, quantity=None).json()

    assert (told["quantity"], told["sized_by"]) == (quantity, by)


# --- Choosing the contract -------------------------------------------------------


def test_the_strikes_offered_are_around_the_entry(serve, ports, ib):
    # Under the price now, so a call of 396 isn't out of the money yet
    calls = {396: line(2.90, 2.92, 0.70, 2000), 400: line(0.99, 1.01, 0.40, 2000)}
    with serve(ports.listen(), **TRADING, opt_num_strikes=1) as client:
        ready(ib, client, calls=calls)

        told = preview(client).json()

    # At 396 it is: 2.91 - 1.40 + 0.10 = 1.61, delta 0.60
    assert (told["option"]["strike"], told["entry"], told["option"]["delta"]) == (396.0, 1.61, 0.6)


def test_the_filters_judge_the_values_at_the_entry(client):
    # Its delta at 395 is 0.40 - 0.15, under the 0.30 it has to have now
    error = refusal(preview(client, entry_price=394.0, underlying_stop=393.0))

    assert "delta" in error


def test_a_contract_with_no_gamma_isn_t_chosen(serve, ports, ib):
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client, calls={400: line(0.99, 1.01, 0.40, 2000, gamma=0.0)})

        assert "gamma" in refusal(preview(client))


def test_the_remembered_pick_depends_on_the_entry(serve, ports, ib):
    calls = {400: line(0.99, 1.01, 0.33, 2000), 404: line(0.99, 1.01, 0.18, 2000)}
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client, calls=calls, strikes=(396, 400, 404))
        assert preview(client, BREAKOUT).json()["option"]["strike"] == 400.0
        # The 404 is now the better one; the 400 still passes the filters
        for key, data in calls.items():
            ib.option_data[option_key("TSLA", TODAY, key, "C")] = line(0.99, 1.01, 0.51 - data["modelGreeks"].delta, 2000)

        other = preview(client, BREAKOUT, entry_price=399.6).json()

    assert other["option"]["strike"] == 404.0


def test_the_manual_chain_lists_the_values_at_the_entry(serve, ports, ib):
    with serve(ports.listen(), **TRADING, opt_selection="manual") as client:
        ready(ib, client)

        chain = client.post("/api/orders/chain", json=body_of()).json()

    row = next(r for e in chain["expirations"] for r in e["contracts"] if r["strike"] == 400)
    assert (row["delta"], row["entry_premium"], row["entry_delta"]) == (0.4, 0.3, 0.3)
    assert chain["auto_con_id"] == row["con_id"]
    assert chain["spot"] == 398.0


# --- Refusals --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "words"),
    [
        ({"underlying_stop": None}, "a stop and a target"),
        ({"underlying_target": None}, "a stop and a target"),
        # Under the price now, but over the drawn entry it has to be under
        ({"underlying_stop": 397.0}, "must be below $396.00"),
        ({"underlying_target": 395.0}, "must be above the entry"),
        ({"underlying_target": 397.0}, "past the target"),
        ({"entry_price": 399.5, "underlying_stop": 398.5}, "past the stop"),
    ],
)
def test_the_stop_and_the_target_are_judged_against_the_drawn_entry(client, ib, body, words):
    assert words in refusal(preview(client, **body))
    assert ib.placed == []


def test_a_put_s_stop_is_over_its_entry_and_its_target_under(client):
    assert "must be above $400.00" in refusal(preview(client, PUT, underlying_stop=399.0))
    assert "must be below the entry" in refusal(preview(client, PUT, underlying_target=401.0))


def test_a_target_of_the_underlying_needs_a_stop_beside_it(client):
    body = {"symbol": "TSLA", "option": "call", "underlying_target": 402.0}

    assert "needs an Underlying stop" in refusal(client.post("/api/orders/preview", json=body))


def test_it_is_refused_if_the_price_crossed_the_entry_since_the_preview(client, ib):
    seen = preview(client).json()
    ib.snapshot_data["TSLA"] = {"last": 395.8}

    response = client.post("/api/orders", json=body_of() | {"entry_side": seen["entry_side"]})

    assert "crossed the entry" in refusal(response)
    assert ib.placed == []


def test_a_call_and_a_put_can_wait_at_once(client, ib):
    assert place(client).status_code == 200
    assert place(client, PUT, drawing=OTHER).status_code == 200


# --- Never without its condition -------------------------------------------------


def test_a_conditional_buy_without_its_condition_is_never_sent():
    order = MarketOrder("BUY", 1)
    order.orderRef = protective.entry_ref(DRAWING)

    with pytest.raises(Refused, match="condition"):
        protective.send(IB(), Option("TSLA", "20261022", 400, "C", "SMART"), order)


def test_a_changed_quantity_keeps_the_entry_s_condition(client, ib):
    assert place(client).status_code == 200
    ib.open_orders = list(ib.my_trades)
    client.portal.call(ib.orderStatusEvent.emit, ib.my_trades[0])
    wait_for(lambda: len(account_of(client)["orders"]) == 2)
    entry = orders(ib)[0]

    response = client.put(f"/api/orders/{entry.orderId}/quantity", json={"quantity": 3})

    assert response.status_code == 200, response.text
    resent = [o for o in orders(ib) if o.orderId == entry.orderId][-1]
    assert (resent.totalQuantity, resent.orderRef) == (3, entry.orderRef)
    assert resent.conditions == entry.conditions


def test_the_account_s_rows_say_what_it_waits_for(client, ib):
    assert place(client).status_code == 200
    ib.open_orders = list(ib.my_trades)
    client.portal.call(ib.orderStatusEvent.emit, ib.my_trades[0])
    wait_for(lambda: len(account_of(client)["orders"]) == 2)

    rows = {row["side"]: row for row in account_of(client)["orders"]}

    assert rows["BUY"]["waits_for"] == {"price": 396.0, "above": False}
    assert rows["BUY"]["drawing_id"] == DRAWING
    assert rows["SELL"]["waits_for"] is None
