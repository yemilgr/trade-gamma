"""The Risk Quantity of options (spec 69, ticket 04): a blank quantity buys the
contracts that lose the Risk at the stop, through the API."""

import logging
from contextlib import contextmanager

import pytest
from test_orders import paper_account, with_trading
from test_orders_options import TODAY, chain_of, line, refusal

# 1 % of 40,000 is a Risk of $400; the Budget of 10 % of the cash, $1,000
RISK = {"opt_risk_percent": 1.0, "opt_budget_percent": 10.0, "daily_loss_percent": 5.0}
# A call's stop and the put's as far on the other side of TSLA at 398
SIDES = [("call", -1), ("put", 1)]


@pytest.fixture
def trading(serve, ports, ib):
    """TSLA at 398, with a 400 call and a 396 put at $1.00, deltas of 0.40."""

    @contextmanager
    def opened(net="40000", cash="10000", buying_power=None, quotes=None, strikes=(396, 400), **config):
        paper_account(ib, net, cash)
        if buying_power:
            ib.set_account_value("BuyingPower", buying_power, currency="USD")
        ib.snapshot_data["TSLA"] = {"bid": 397.95, "ask": 398.05, "last": 398.0}
        chain_of(
            ib,
            quotes
            or {
                (TODAY, 400, "C"): line(0.99, 1.01, 0.40, volume=2000),
                (TODAY, 396, "P"): line(0.99, 1.01, -0.40, volume=2000),
            },
            symbol="TSLA",
            strikes=strikes,
        )
        with serve(ports.listen(), **(RISK | config)) as client:
            with_trading(ib, client)
            yield client

    return opened


def ask(client, option="call", endpoint="/api/orders/preview", **body):
    return client.post(endpoint, json={"symbol": "TSLA", "option": option, **body})


def place(client, option="call", **body):
    return ask(client, option, "/api/orders", **body)


def bought(ib) -> int:
    quantities = {order.totalQuantity for _, order in ib.placed}
    assert len(quantities) == 1
    return quantities.pop()


# --- The quantity: the table of the spec ------------------------------------------


@pytest.mark.parametrize(("option", "way"), SIDES)
@pytest.mark.parametrize(
    ("distance", "per_contract", "quantity", "cap", "at_stop", "premium"),
    [
        (2.0, 80.0, 5, None, 400.0, 500.0),
        (4.0, 100.0, 4, None, 400.0, 400.0),
        (0.3, 12.0, 10, "budget", 120.0, 1000.0),
    ],
)
def test_a_blank_quantity_loses_the_risk_at_the_underlying_stop(
    trading, ib, option, way, distance, per_contract, quantity, cap, at_stop, premium
):
    with trading() as client:
        response = place(client, option, underlying_stop=398 + way * distance)

    assert response.status_code == 200, response.text
    body = response.json()
    assert bought(ib) == body["quantity"] == quantity
    assert (body["loss_per_contract"], body["loss_at_stop"], body["cost"]) == (
        per_contract, at_stop, premium,
    )  # fmt: skip
    assert body["risk"] == {"dollars": 400.0, "percent": 1.0}
    assert body["sized_by"] == "risk"
    assert body["cap"] == (cap and {"by": cap, "dollars": 1000.0})
    assert body["caps"] == {"budget": 1000.0, "buying_power": None}


@pytest.mark.parametrize("option", ["call", "put"])
def test_with_no_underlying_stop_the_settings_percent_of_the_premium_sizes_it(trading, ib, option):
    with trading(opt_sl_percent=20.0) as client:
        body = place(client, option).json()

    assert bought(ib) == 10
    assert (body["loss_per_contract"], body["loss_at_stop"]) == (20.0, 200.0)
    assert body["cap"] == {"by": "budget", "dollars": 1000.0}
    assert body["stop_loss"] == 0.8


@pytest.mark.parametrize("option", ["call", "put"])
def test_with_no_stop_at_all_a_contract_counts_for_its_whole_premium(trading, ib, option):
    with trading() as client:
        body = place(client, option).json()

    assert bought(ib) == 4
    assert (body["loss_per_contract"], body["loss_at_stop"], body["cap"]) == (100.0, None, None)


def test_float_noise_does_not_lose_a_contract(trading, ib):
    # 10 x $7 is the Risk; 0.07 x 100 is 7.000000000000001
    quotes = {(TODAY, 400, "C"): line(0.06, 0.08, 0.40, volume=2000)}
    with trading(net="7000", quotes=quotes) as client:
        assert place(client).status_code == 200

    assert bought(ib) == 10


# --- The caps ---------------------------------------------------------------------


def test_the_buying_power_caps_it_when_it_is_the_tighter(trading, ib):
    with trading(buying_power="300") as client:
        body = place(client, underlying_stop=396.0).json()

    assert bought(ib) == 3
    assert body["cap"] == {"by": "buying_power", "dollars": 300.0}
    assert body["caps"] == {"budget": 1000.0, "buying_power": 300.0}


def test_no_budget_is_no_cap_and_needs_no_cash(trading, ib):
    with trading(opt_budget_percent=None, cash=None) as client:
        body = place(client, underlying_stop=397.7).json()

    # 400 / 12
    assert bought(ib) == 33
    assert body["caps"] == {"budget": None, "buying_power": None}


def test_a_budget_with_no_cash_refuses_as_ever(trading, ib):
    with trading(cash=None) as client:
        error = refusal(place(client, underlying_stop=396.0))

    assert error == "Account cash is unknown: no Budget to size the order"
    assert ib.placed == []


def test_a_buying_power_that_pays_for_none_refuses(trading, ib):
    with trading(buying_power="50") as client:
        error = refusal(place(client, underlying_stop=396.0))

    assert error == "Buying power $50.00 can't afford one contract at $1.00"
    assert ib.placed == []


def test_net_liquidation_unknown_refuses(trading, ib):
    with trading(net=None) as client:
        error = refusal(place(client, underlying_stop=396.0))

    # The Daily Loss Limit, which every Open needs, says it first
    assert "net liquidation is unknown" in error


# --- Typed, or with the Risk off --------------------------------------------------


def test_a_typed_quantity_is_neither_filtered_nor_capped(trading, ib):
    with trading(net="4000", buying_power="300") as client:
        body = place(client, quantity=20, underlying_stop=394.0).json()

    # One contract alone loses $100 of a Risk of $40
    assert bought(ib) == 20
    assert (body["sized_by"], body["cap"], body["caps"]) == ("typed", None, None)
    assert body["risk"] == {"dollars": 40.0, "percent": 1.0}
    assert body["loss_at_stop"] == 2000.0


def test_with_the_risk_off_the_budget_sizes_it_and_the_shares_risk_is_not_inherited(trading, ib):
    with trading(opt_risk_percent=None, order_risk_percent=1.0, buying_power="300") as client:
        body = place(client, underlying_stop=396.0).json()

    assert bought(ib) == 10
    assert (body["risk"], body["sized_by"], body["cap"], body["caps"]) == (None, "budget", None, None)


# --- The contract ------------------------------------------------------------------


# The 400 is nearer the target delta, and costs $1.38; the 402 costs $0.60
TWO = {
    (TODAY, 400, "C"): line(1.37, 1.39, 0.40, volume=2000),
    (TODAY, 402, "C"): line(0.59, 0.61, 0.30, volume=2000),
}


def test_a_contract_over_the_risk_is_left_for_the_next_one(trading, ib):
    with trading(net="10000", quotes=TWO, strikes=(400, 402)) as client:
        body = place(client).json()

    # $100 of Risk: the 400 loses $138, the 402 $60
    assert body["option"]["strike"] == 402.0
    assert bought(ib) == 1


def test_the_stop_is_what_a_contract_is_measured_by(trading):
    with trading(net="10000", quotes=TWO, strikes=(400, 402)) as client:
        near = ask(client, underlying_stop=396.0).json()

    # 0.40 x $2.00 x 100 is within it
    assert (near["option"]["strike"], near["loss_per_contract"]) == (400.0, 80.0)


def test_the_contract_remembered_is_not_used_for_another_stop(trading, ib):
    with trading(net="10000", quotes=TWO, strikes=(400, 402)) as client:
        assert ask(client).json()["option"]["strike"] == 402.0
        # With a near stop the 400 fits, and is the better
        assert ask(client, underlying_stop=396.0).json()["option"]["strike"] == 400.0


def test_none_within_the_risk_refuses_counting_why(trading, ib):
    with trading(net="5000", quotes=TWO, strikes=(400, 402)) as client:
        error = refusal(place(client))

    assert error == "No TSLA call qualifies: 2 risk"
    assert ib.placed == []


def test_one_picked_by_hand_over_the_risk_is_refused_with_both_amounts(trading, ib):
    with trading(
        net="10000", quotes=TWO, strikes=(400, 402), opt_selection="manual"
    ) as client:
        chain = client.post("/api/orders/chain", json={"symbol": "TSLA", "option": "call"}).json()
        rows = {row["strike"]: row for row in chain["expirations"][0]["contracts"]}
        picked = rows[400.0]["con_id"]
        error = refusal(place(client, con_id=picked))
        # A typed quantity is the trader's own
        typed = ask(client, con_id=picked, quantity=1)

    # The table is asked for before there is a stop, so it doesn't say so
    assert rows[400.0]["reject"] is None
    assert error == "TSLA call chosen fails a filter: risk $138 > $100; order not sent"
    assert ib.placed == []
    assert typed.status_code == 200


def test_the_underlying_moving_away_while_quoting_refuses_over_the_risk(trading, ib):
    quoting = ib.reqMktData

    def rising(contract, *args, **kwargs):
        if contract.secType == "OPT":
            ib.snapshot_data["TSLA"] = {"last": 400.0}
        return quoting(contract, *args, **kwargs)

    with trading(net="8000") as client:
        ib.reqMktData = rising
        # $80 a contract of a Risk of $80 at 398; the whole $100 premium at 400
        error = refusal(place(client, underlying_stop=396.0))

    assert error == "Risk $80.00 can't cover one contract at $1.00: it loses $100.00 at its stop"
    assert ib.placed == []


def test_a_stop_that_loses_nothing_can_t_size_it(trading, ib):
    # 1 % under $0.03 is $0.03 on the tick
    quotes = {(TODAY, 400, "C"): line(0.02, 0.04, 0.40, volume=2000)}
    with trading(quotes=quotes, opt_sl_percent=1.0) as client:
        error = refusal(place(client))

    assert error == "A contract loses nothing at its stop: type a quantity to size the order"
    assert ib.placed == []


# --- The log -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("stop", "config", "said"),
    [
        (396.0, {}, "$80.00 per contract (delta 0.40 × $2.00) = 5 contracts"),
        (
            397.7, {},
            "$12.00 per contract (delta 0.40 × $0.30) = 33 contracts"
            "; capped by Budget $1,000.00 to 10 contracts",
        ),
        (394.0, {}, "$100.00 per contract (delta 0.40 × $4.00, at most the premium) = 4 contracts"),
        (
            None, {"opt_sl_percent": 20.0},
            "$20.00 per contract (stop at $0.80 of the premium) = 20 contracts"
            "; capped by Budget $1,000.00 to 10 contracts",
        ),
        (None, {}, "$100.00 per contract (no stop: the whole premium) = 4 contracts"),
    ],
)  # fmt: skip
def test_the_log_says_how_it_was_sized(trading, caplog, stop, config, said):
    caplog.set_level(logging.INFO, "src.orders")
    with trading(**config) as client:
        body = {} if stop is None else {"underlying_stop": stop}
        ask(client, **body)
        assert "Risk $" not in caplog.text
        assert place(client, **body).status_code == 200

    assert [m for m in caplog.messages if "Risk $" in m] == [
        f"TSLA call: Risk $400.00 (1%) / {said}"
    ]


def test_the_log_counts_one_contract_as_one(trading, caplog):
    caplog.set_level(logging.INFO, "src.orders")
    with trading(net="10000") as client:
        assert place(client, underlying_stop=396.0).status_code == 200

    assert [m for m in caplog.messages if "Risk $" in m] == [
        "TSLA call: Risk $100.00 (1%) / $80.00 per contract (delta 0.40 × $2.00) = 1 contract"
    ]
