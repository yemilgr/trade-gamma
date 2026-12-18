"""Buying a call or a put from the app, the contract chosen by the ranking
of trade-kit (spec 25, ticket 04)."""

import asyncio
import time

import pytest
from conftest import option_chain, option_key
from ib_async import Option, OptionComputation
from test_iv_context import volatility
from test_orders import TRADING as SHARES_TRADING
from test_orders import account_of, paper_account, wait_for, with_trading

from src.config import Config
from src.iv_context import IvContext
from src.options import Criteria, Opt, criteria_of, rank, reject_context, reject_reason, tally

# 10 % of the cash, 2576.40, is 257.64: an ask of 2.57 or less buys a contract
TODAY, TOMORROW = "20261022", "20261023"


# Options read their own Budget, stop loss and take profit (not ORDER_*)
TRADING = {
    "opt_budget_percent": SHARES_TRADING["order_budget_percent"],
    "daily_loss_percent": SHARES_TRADING["daily_loss_percent"],
    "opt_sl_percent": SHARES_TRADING["order_sl_percent"],
    "opt_tp_percent": SHARES_TRADING["order_tp_percent"],
}

def line(bid: float, ask: float, delta: float, volume: float = 1000.0, gamma: float = 0.05):
    return {
        "bid": bid,
        "ask": ask,
        "volume": volume,
        "modelGreeks": OptionComputation(tickAttrib=0, impliedVol=0.12, delta=delta, gamma=gamma),
    }


def chain_of(ib, quotes: dict, symbol: str = "SPY", expirations=(TODAY,), strikes=(99, 100, 101)):
    """IB lists these strikes; quotes are {(expiration, strike, right): line}."""
    ib.option_chains[symbol] = [option_chain(symbol, list(expirations), list(strikes))]
    for (expiration, strike, right), data in quotes.items():
        ib.option_data[option_key(symbol, expiration, strike, right)] = data


def buy(client, option: str = "call", endpoint: str = "preview", **body):
    url = "/api/orders/preview" if endpoint == "preview" else "/api/orders"
    return client.post(url, json={"symbol": "SPY", "side": "long", "option": option, **body})


def ready(ib, client):
    paper_account(ib)
    ib.snapshot_data["SPY"] = {"bid": 99.95, "ask": 100.0, "last": 100.0}
    with_trading(ib, client)


def test_the_preview_shows_the_best_call_with_its_cost_and_sends_nothing(serve, ports, ib):
    chain_of(
        ib,
        {
            # Delta .50 is further from the target .40 than the 101's
            (TODAY, 100, "C"): line(2.00, 2.10, 0.50),
            (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
            (TODAY, 99, "C"): line(2.90, 3.00, 0.60),
        },
    )
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        response = buy(client)

    assert response.status_code == 200
    body = response.json()
    assert body["symbol"] == "SPY" and body["mode"] == "paper"
    assert body["option"] | {"con_id": None} == {
        "expiration": "2026-10-22",
        "strike": 101.0,
        "right": "C",
        "delta": 0.4,
        "con_id": None,
    }
    # the middle of 1.40 and 1.44; 257.64 // 142 = 1
    assert (body["entry"], body["quantity"], body["cost"]) == (1.42, 1, 142.0)
    assert (body["order_type"], body["stop_loss"], body["take_profit"]) == ("LMT", 1.41, 1.45)
    assert (body["stop_loss_percent"], body["take_profit_percent"], body["tick"]) == (1.0, 2.0, 0.01)
    assert ib.placed == []


def test_the_lines_it_opens_are_cancelled(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(2.00, 2.10, 0.50)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        before = len(ib.market_data_log)

        buy(client)

    options = [e for e in ib.market_data_log[before:] if "SPY " in e]
    assert options
    assert sorted(e[1:] for e in options if e[0] == "+") == sorted(
        e[1:] for e in options if e[0] == "-"
    )
    assert not any(key.startswith("SPY ") for key in ib.market_data)


def test_a_line_someone_else_holds_is_neither_requested_again_nor_cancelled(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(2.00, 2.10, 0.50)})
    key = option_key("SPY", TODAY, 100, "C")
    [theirs] = [option for option in ib._options("SPY") if option.localSymbol == key]
    ib.known_contracts[theirs.conId] = theirs
    with serve(ports.listen(), **TRADING) as client, client.websocket_connect("/ws") as ws:
        ready(ib, client)
        # The contract's chart holds its line
        ws.send_json({"type": "subscribe", "subscriptions": [{"con_id": theirs.conId}]})
        wait_for(lambda: key in ib.market_data)

        buy(client)

        assert key in ib.market_data
        assert ib.market_data_log.count(f"+{key}") == 1
        assert f"-{key}" not in ib.market_data_log
        assert (ib.leaked_lines(), ib.cancels_without_line) == ({}, [])


def test_a_put_is_bought_too(serve, ports, ib):
    chain_of(ib, {(TODAY, 99, "P"): line(1.40, 1.44, -0.40, volume=2000)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        body = buy(client, "put").json()

    assert (body["option"]["right"], body["option"]["strike"], body["option"]["delta"]) == (
        "P",
        99.0,
        -0.4,
    )


def asked_strikes(ib) -> set[float]:
    """The strikes of the option lines requested (`SPY 20261022 100C`)."""
    return {float(key.split()[-1][:-1]) for key in ib.market_data_requests if key != "SPY"}


def test_only_contracts_out_of_the_money_or_at_the_money_are_asked_for(serve, ports, ib):
    quotes = {
        (TODAY, strike, right): line(1.40, 1.44, 0.40 if right == "C" else -0.40, volume=2000)
        for strike in (98, 99, 100, 101, 102)
        for right in "CP"
    }
    chain_of(ib, quotes, strikes=(98, 99, 100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client, "call")
        calls = asked_strikes(ib)
        ib.market_data_requests.clear()
        buy(client, "put")
        puts = asked_strikes(ib)

    assert calls == {100.0, 101.0, 102.0}
    assert puts == {98.0, 99.0, 100.0}


def test_ten_strikes_per_expiration_are_asked_for_by_default(serve, ports, ib):
    # The window around the spot is 3 % wide: a quarter apart fills it
    strikes = tuple(100 + 0.25 * n for n in range(13))
    chain_of(
        ib,
        {(TODAY, k, "C"): line(1.40, 1.44, 0.40, volume=2000) for k in strikes},
        strikes=strikes,
    )
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client, "call")

    assert asked_strikes(ib) == {100 + 0.25 * n for n in range(10)}


def test_with_no_strike_out_of_the_money_there_is_nothing_to_choose_from(serve, ports, ib):
    chain_of(ib, {(TODAY, 99, "C"): line(2.90, 3.00, 0.60)}, strikes=(99,))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        message = refusal(buy(client, "call"))

    assert message == "No SPY calls to choose from"


def test_each_option_plan_logs_the_stages_it_took(serve, ports, ib, caplog):
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(2.00, 2.10, 0.50),
            (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
        },
    )
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        with caplog.at_level("DEBUG", logger="src.timing"):
            buy(client)

    [message] = [
        r.getMessage() for r in caplog.records if r.name == "src.timing" and "option plan" in r.getMessage()
    ]
    assert message.startswith("option plan SPY call: spot=")
    for stage in ("window=", "quotes=", "rank=", "requested=", "sent=", "timed_out=False", "total"):
        assert stage in message
    assert "account" not in message.lower()


def test_a_line_that_sends_nothing_does_not_hold_the_choice_for_the_whole_wait(
    serve, ports, ib, monkeypatch
):
    monkeypatch.setattr("src.orders.QUOTE_QUIET_SECONDS", 0.2)
    # The 100 call never sends anything; the 101 one qualifies
    chain_of(ib, {(TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        started = time.monotonic()
        body = buy(client).json()
        took = time.monotonic() - started

    assert body["option"]["strike"] == 101.0
    assert took < 1.5  # QUOTE_SECONDS is 3


def test_a_contract_with_no_quote_is_decided_and_is_not_waited_for(
    serve, ports, ib, monkeypatch
):
    # Quiet never ends the wait here: only every line being decided does
    monkeypatch.setattr("src.orders.QUOTE_QUIET_SECONDS", 30.0)
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): {"bid": -1.0, "ask": -1.0, "volume": 0.0},
            (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
        },
    )
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        started = time.monotonic()
        body = buy(client).json()
        took = time.monotonic() - started

    assert body["option"]["strike"] == 101.0
    assert took < 1.5


def test_greeks_that_arrive_within_the_quiet_period_still_count(serve, ports, ib, monkeypatch):
    monkeypatch.setattr("src.orders.QUOTE_QUIET_SECONDS", 0.5)
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(2.00, 2.10, 0.30, volume=1000),
            (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
            (TODAY, 102, "C"): line(1.00, 1.04, 0.45, volume=5000, gamma=0.2),
        },
        strikes=(100, 101, 102),
    )
    ib.option_delays[option_key("SPY", TODAY, 102, "C")] = 0.15
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        body = buy(client).json()

    # Arrived after the others, before the quiet period ended: the best one
    assert body["option"]["strike"] == 102.0


def test_the_manual_chain_still_waits_for_every_line(serve, ports, ib, monkeypatch):
    monkeypatch.setattr("src.orders.QUOTE_QUIET_SECONDS", 0.05)
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(2.00, 2.10, 0.50),
            (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
        },
    )
    ib.option_delays[option_key("SPY", TODAY, 101, "C")] = 0.3
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        rows = chain(client).json()["expirations"][0]["contracts"]

    assert [r["strike"] for r in rows] == [100.0, 101.0]
    assert rows[1]["volume"] == 2000.0 and rows[1]["delta"] == 0.4


TWO = {
    (TODAY, 100, "C"): line(2.00, 2.10, 0.30, volume=1000),
    (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
    (TODAY, 102, "C"): line(1.00, 1.04, 0.30, volume=1000),
}


def test_confirming_asks_for_the_line_of_the_contract_the_preview_chose_only(
    serve, ports, ib
):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        previewed = buy(client).json()
        ib.market_data_requests.clear()
        placed = buy(client, endpoint="place")

    assert placed.status_code == 200
    assert asked_strikes(ib) == {previewed["option"]["strike"]}
    assert ib.placed[0][0].strike == previewed["option"]["strike"] == 101.0


def test_changing_the_quantity_quotes_the_chosen_contract_only(serve, ports, ib):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        first = buy(client).json()
        ib.market_data_requests.clear()
        typed = [buy(client, quantity=quantity).json() for quantity in (1, 2, 3)]

    assert asked_strikes(ib) == {101.0}
    assert len(ib.market_data_requests) == 3
    assert [t["quantity"] for t in typed] == [1, 2, 3]
    assert [t["cost"] for t in typed] == [142.0, 284.0, 426.0]
    # A blank quantity (the Budget's) and a typed one give the same contract
    assert {t["option"]["strike"] for t in typed} == {first["option"]["strike"]} == {101.0}


def test_a_refused_quantity_is_refused_as_before_with_a_remembered_contract(
    serve, ports, ib
):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        message = refusal(buy(client, quantity=-1))

    assert "Quantity must be positive" in message


def test_the_typed_quantity_does_not_remember_a_pick_by_itself(serve, ports, ib, monkeypatch):
    monkeypatch.setattr("src.orders.PICK_SECONDS", 0.0)
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        ib.market_data_requests.clear()
        buy(client, quantity=2)

    # The pick expired: the contracts are chosen again
    assert asked_strikes(ib) == {100.0, 101.0, 102.0}


def test_the_remembered_contract_is_priced_again_at_the_order(serve, ports, ib):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        ib.option_data[option_key("SPY", TODAY, 101, "C")] = line(1.50, 1.54, 0.40, volume=2000)
        buy(client, endpoint="place")

    assert ib.placed[0][1].lmtPrice == 1.52


def test_after_ten_seconds_the_contract_is_chosen_again(serve, ports, ib, monkeypatch):
    monkeypatch.setattr("src.orders.PICK_SECONDS", 0.0)
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        ib.market_data_requests.clear()
        buy(client, endpoint="place")

    assert asked_strikes(ib) == {100.0, 101.0, 102.0}


def test_a_different_side_or_settings_choose_again(serve, ports, ib):
    chain_of(
        ib,
        TWO | {(TODAY, 99, "P"): line(1.40, 1.44, -0.40, volume=2000)},
        strikes=(99, 100, 101, 102),
    )
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        ib.market_data_requests.clear()
        buy(client, "put", endpoint="place")

    # The whole window of puts was asked for, not just a remembered contract
    assert asked_strikes(ib) == {99.0, 100.0}
    assert ib.placed[0][0].right == "P"


def test_a_remembered_contract_that_now_fails_a_filter_is_not_bought(serve, ports, ib):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        ib.option_data[option_key("SPY", TODAY, 101, "C")] = line(1.40, 1.44, 0.40, volume=10)
        placed = buy(client, endpoint="place")

    # The choice is made again among the contracts: another one is bought
    assert placed.status_code == 200
    assert ib.placed[0][0].strike in (100.0, 102.0)


def test_the_order_rules_still_apply_when_the_contract_is_remembered(serve, ports, ib):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        buy(client)
        message = refusal(buy(client, quantity=0, endpoint="place"))

    assert "Quantity must be positive" in message
    assert ib.placed == []


def test_confirming_places_the_contract_as_a_bracket_at_the_mid(serve, ports, ib):
    chain_of(ib, {(TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        response = buy(client, endpoint="place")

    assert response.status_code == 200
    [(contract, parent), (_, stop), (_, target)] = ib.placed
    assert (contract.secType, contract.right, contract.strike) == ("OPT", "C", 101.0)
    assert (parent.action, parent.orderType, parent.totalQuantity, parent.lmtPrice) == (
        "BUY",
        "LMT",
        1,
        1.42,
    )
    assert (stop.action, stop.auxPrice, target.action, target.lmtPrice) == (
        "SELL",
        1.41,
        "SELL",
        1.45,
    )
    assert [o.transmit for o in (parent, stop, target)] == [False, False, True]


def test_a_call_is_bought_with_a_put_held_long_on_the_same_underlying(serve, ports, ib):
    chain_of(ib, {(TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        put = Option("SPY", TOMORROW, 99, "P", "SMART", "100", "USD", conId=7)
        client.portal.call(ib.set_holding, put, 1, 1.0, 1.0)
        wait_for(lambda: account_of(client)["positions"])

        assert buy(client).status_code == 200


def test_a_call_is_refused_with_a_call_sold_on_the_same_underlying(serve, ports, ib):
    chain_of(ib, {(TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        put = Option("SPY", TOMORROW, 99, "C", "SMART", "100", "USD", conId=7)
        client.portal.call(ib.set_holding, put, -1, 1.0, 1.0)
        wait_for(lambda: account_of(client)["positions"])

        assert "close it before opening a call" in refusal(buy(client))


def refusal(response) -> str:
    assert response.status_code == 409, response.text
    return response.json()["error"]


def test_with_no_qualifying_contract_the_refusal_tallies_the_reasons(serve, ports, ib):
    chain_of(
        ib,
        {
            (TODAY, 99, "C"): line(2.90, 3.00, 0.60, volume=10),
            (TODAY, 100, "C"): line(2.00, 2.10, 0.50, volume=10),
            (TODAY, 101, "C"): line(0.40, 0.44, 0.10),
        },
    )
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        message = refusal(buy(client))

    assert message == "No SPY call qualifies: 1 volume, 1 delta"  # the 99 call is in the money: not asked for


def test_when_no_contract_fits_the_budget_the_open_is_refused(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(2.90, 3.00, 0.50)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        message = refusal(buy(client))

    assert "1 budget" in message and "No SPY call qualifies" in message
    assert ib.placed == []


def test_a_typed_quantity_replaces_the_budget_for_the_chosen_contract(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        body = buy(client, quantity=3).json()

    assert (body["quantity"], body["cost"]) == (3, 426.0)


def test_the_budget_is_needed_without_a_quantity(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40)})
    with serve(ports.listen(), **(TRADING | {"opt_budget_percent": None})) as client:
        ready(ib, client)

        assert refusal(buy(client)).startswith("Budget is not set")


def test_the_daily_loss_limit_rules_here_too(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40)})
    with serve(ports.listen(), **(TRADING | {"daily_loss_percent": None})) as client:
        ready(ib, client)

        assert refusal(buy(client)).startswith("Daily Loss Limit is not set")


def test_0dte_can_be_left_out_by_the_environment(serve, ports, ib):
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(1.40, 1.44, 0.40),
            (TOMORROW, 100, "C"): line(1.90, 1.94, 0.40),
        },
        expirations=(TODAY, TOMORROW),
    )
    with serve(ports.listen(), **(TRADING | {"opt_allow_0dte": False})) as client:
        ready(ib, client)

        body = buy(client).json()

    assert body["option"]["expiration"] == "2026-10-23"


def test_the_environments_filters_apply(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40, volume=300)})
    with serve(ports.listen(), **(TRADING | {"opt_min_volume": 200})) as client:
        ready(ib, client)

        assert buy(client).status_code == 200


def test_a_chosen_contract_is_used_instead_of_the_best(serve, ports, ib):
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(1.40, 1.44, 0.40, volume=2000),
            (TODAY, 101, "C"): line(0.90, 0.94, 0.30, volume=2000),
        },
    )
    [chosen] = [o for o in ib._options("SPY") if o.strike == 101 and o.right == "C"]
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        best = buy(client).json()["option"]
        body = buy(client, con_id=chosen.conId).json()
        missing = buy(client, con_id=1)

    assert best["strike"] == 100.0
    assert (body["option"]["strike"], body["option"]["con_id"]) == (101.0, chosen.conId)
    assert refusal(missing) == "Contract 1 is not among SPY calls"


def test_an_index_is_allowed_options(serve, ports, ib):
    chain_of(
        ib,
        {(TODAY, 5000, "C"): line(2.00, 2.10, 0.40, volume=2000)},
        symbol="SPX",
        strikes=(4990, 5000, 5010),
    )
    paper_account(ib)
    ib.snapshot_data["SPX"] = {"last": 5000.0}
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = client.post(
            "/api/orders/preview", json={"symbol": "SPX", "side": "long", "option": "call"}
        )

    assert response.status_code == 200, response.text
    assert response.json()["option"]["strike"] == 5000.0


def test_reject_reason_names_the_filter_and_tally_counts_them():
    criteria = Criteria()

    def opt(**fields):
        base = dict(
            contract=None, bid=1.0, ask=1.02, volume=1000, open_interest=0, delta=0.4,
            gamma=0.05, iv=0.1,
        )  # fmt: skip
        return Opt(**(base | fields))

    assert reject_reason(opt(), None, criteria) is None
    assert reject_reason(opt(bid=-1), None, criteria) == "quote missing"
    assert reject_reason(opt(volume=3), None, criteria).startswith("volume")
    assert reject_reason(opt(bid=1.0, ask=1.5), None, criteria).startswith("spread")
    assert reject_reason(opt(delta=-0.1), None, criteria).startswith("delta")
    assert reject_reason(opt(), 100.0, criteria).startswith("budget")
    assert tally(["volume 3 < 500", "delta 0.1", "volume 4 < 500"]) == "2 volume, 1 delta"
    near, far = opt(delta=0.4), opt(delta=0.3)
    assert [o for o, _ in rank([far, near], None, criteria)] == [near, far]


MANUAL = TRADING | {"opt_selection": "manual"}


def chain(client, option: str = "call", **body):
    return client.post("/api/orders/chain", json={"symbol": "SPY", "option": option, **body})


def test_in_auto_the_chain_is_not_asked_of_ib(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40)})
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        before = len(ib.market_data_log)

        response = chain(client)

    assert response.status_code == 200
    assert response.json() == {"selection": "auto"}
    assert not any("SPY " in e for e in ib.market_data_log[before:])


def test_in_manual_the_chain_lists_each_expiration_by_strike_with_the_auto_pick(
    serve, ports, ib
):
    chain_of(
        ib,
        {
            (TODAY, 99, "C"): line(2.90, 3.00, 0.60),
            (TODAY, 100, "C"): line(2.00, 2.10, 0.50),
            (TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000),
            (TOMORROW, 100, "C"): line(2.50, 2.54, 0.50),
        },
        expirations=(TODAY, TOMORROW),
    )
    [best] = [
        o
        for o in ib._options("SPY")
        if o.strike == 101 and o.right == "C" and o.lastTradeDateOrContractMonth == TODAY
    ]
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        body = chain(client).json()

    assert body["selection"] == "manual" and body["spot"] == 100.0
    assert body["auto_con_id"] == best.conId
    assert [e["expiration"] for e in body["expirations"]] == ["2026-10-22", "2026-10-23"]
    first = body["expirations"][0]["contracts"]
    assert [c["strike"] for c in first] == [100.0, 101.0]  # the 99 call is in the money
    row = first[1]
    assert (row["bid"], row["ask"], row["spread"], row["delta"]) == (1.4, 1.44, 0.04, 0.4)
    assert (row["volume"], row["con_id"], row["reject"]) == (2000.0, best.conId, None)
    assert "open_interest" not in row
    scores = [
        c["score"] for e in body["expirations"] for c in e["contracts"] if c["score"] is not None
    ]
    assert all(isinstance(score, int) and 0 <= score <= 100 for score in scores)
    assert row["score"] == max(scores)  # the auto pick scores best


def test_a_contract_failing_a_filter_shows_its_reason_and_is_not_bought(serve, ports, ib):
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(1.40, 1.44, 0.40, volume=10),
            (TODAY, 101, "C"): line(2.90, 3.00, 0.50, volume=2000),
        },
    )
    [weak] = [o for o in ib._options("SPY") if o.strike == 100 and o.right == "C"]
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        rows = {c["strike"]: c for c in chain(client).json()["expirations"][0]["contracts"]}
        previewed = refusal(buy(client, con_id=weak.conId))
        placed = refusal(buy(client, con_id=weak.conId, endpoint="place"))

    assert rows[100.0]["reject"] == "volume 10 < 500"
    assert rows[100.0]["score"] is None and rows[101.0]["score"] is None
    assert rows[101.0]["reject"] == "budget $300 > $258"
    assert previewed == placed
    assert placed == "SPY call chosen fails a filter: volume 10 < 500; order not sent"
    assert ib.placed == []


@pytest.mark.parametrize(
    "now, reason",
    [
        (line(1.40, 1.44, 0.20), "delta 0.20 < 0.25"),
        (line(1.20, 1.44, 0.40), "spread 18% / $0.24"),
    ],
)
def test_a_chosen_contract_that_fails_a_filter_after_the_preview_is_not_bought(
    serve, ports, ib, now, reason
):
    chain_of(ib, {(TODAY, 101, "C"): line(1.40, 1.44, 0.40)})
    [chosen] = [o for o in ib._options("SPY") if o.strike == 101 and o.right == "C"]
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        assert buy(client, con_id=chosen.conId).status_code == 200
        ib.option_data[option_key("SPY", TODAY, 101, "C")] = now
        message = refusal(buy(client, con_id=chosen.conId, endpoint="place"))

    assert message == f"SPY call chosen fails a filter: {reason}; order not sent"
    assert ib.placed == []


def test_a_typed_quantity_lifts_the_budget_of_a_chosen_contract_not_the_other_filters(
    serve, ports, ib
):
    chain_of(
        ib,
        {
            (TODAY, 100, "C"): line(2.90, 3.00, 0.50, volume=10),
            (TODAY, 101, "C"): line(2.90, 3.00, 0.50),
        },
    )
    ids = {o.strike: o.conId for o in ib._options("SPY") if o.right == "C"}
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        dear = buy(client, con_id=ids[101], quantity=1)
        weak = refusal(buy(client, con_id=ids[100], quantity=1))

    assert dear.status_code == 200
    assert weak == "SPY call chosen fails a filter: volume 10 < 500; order not sent"


def test_a_chosen_contract_beyond_the_budget_is_refused_with_its_reason(serve, ports, ib):
    chain_of(ib, {(TODAY, 101, "C"): line(2.90, 3.00, 0.50)})
    [dear] = [o for o in ib._options("SPY") if o.strike == 101 and o.right == "C"]
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        message = refusal(buy(client, con_id=dear.conId, endpoint="place"))

    assert message == "SPY call chosen fails a filter: budget $300 > $258; order not sent"
    assert ib.placed == []


# The IV filter (spec 36)
RANKED = TRADING | {"opt_max_iv_rank": 0.70}
ONE_CALL = {(TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=2000)}


def expensive(ib):
    """The last IV is 82 % up the year's range, and 1.9 times the HV."""
    volatility(ib, iv=[0.10, 0.60, 0.51], hv=[0.51 / 1.9])


def test_options_expensive_by_their_iv_rank_are_not_bought(serve, ports, ib):
    chain_of(ib, ONE_CALL)
    expensive(ib)
    with serve(ports.listen(), **RANKED) as client:
        ready(ib, client)

        previewed = refusal(buy(client))
        placed = refusal(buy(client, endpoint="place"))

    assert previewed == placed == "SPY IV rank 82% > 70%: options are expensive; order not sent"
    assert ib.placed == []


def test_the_chain_follows_the_rules_too(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40)})
    with serve(ports.listen(), **(MANUAL | {"daily_loss_percent": None})) as client:
        ready(ib, client)

        assert refusal(chain(client)).startswith("Daily Loss Limit is not set")


def test_the_chain_is_for_options(serve, ports, ib):
    with serve(ports.listen(), **MANUAL) as client:
        ready(ib, client)

        response = client.post("/api/orders/chain", json={"symbol": "SPY"})

    assert refusal(response) == "The chain is for a call or a put"


def test_an_option_ignores_the_shares_values(serve, ports, ib):
    chain_of(ib, {(TODAY, 100, "C"): line(1.40, 1.44, 0.40)})
    shares_only = {k: v for k, v in SHARES_TRADING.items()}
    with serve(ports.listen(), **shares_only) as client:
        ready(ib, client)

        assert refusal(buy(client)).startswith("Budget is not set")


IV_CAPS = Criteria(max_iv_rank=0.70, max_iv_hv_ratio=1.5)


@pytest.mark.parametrize(
    "context, reason",
    [
        (IvContext(rank=0.82, ratio=1.2), "IV rank 82% > 70%"),
        (IvContext(rank=0.40, ratio=1.9), "IV / HV 1.9 > 1.5"),
        (IvContext(rank=0.70, ratio=1.5), None),
        # Without data a measure refuses nothing, and the other still does
        (IvContext(), None),
        (IvContext(ratio=1.9), "IV / HV 1.9 > 1.5"),
        (IvContext(rank=0.82), "IV rank 82% > 70%"),
    ],
)
def test_the_iv_filter_rejects_a_measure_over_its_cap(context, reason):
    assert reject_context(context, IV_CAPS) == reason


@pytest.mark.parametrize(
    "context, caps, reason",
    [
        # A figure just over its cap is not shown equal to it
        (IvContext(ratio=1.52), {"max_iv_hv_ratio": 1.5}, "IV / HV 1.52 > 1.5"),
        (IvContext(ratio=1.5004), {"max_iv_hv_ratio": 1.5}, "IV / HV 1.5004 > 1.5"),
        (IvContext(rank=0.704), {"max_iv_rank": 0.70}, "IV rank 70.4% > 70%"),
        # A cap is shown as set, not rounded
        (IvContext(ratio=1.9), {"max_iv_hv_ratio": 1.25}, "IV / HV 1.9 > 1.25"),
        (IvContext(ratio=1.27), {"max_iv_hv_ratio": 1.25}, "IV / HV 1.3 > 1.25"),
        (IvContext(rank=0.82), {"max_iv_rank": 0.725}, "IV rank 82% > 72.5%"),
        (IvContext(rank=0.29001), {"max_iv_rank": 0.29}, "IV rank 29.001% > 29%"),
        (IvContext(rank=0.004), {"max_iv_rank": 0.0}, "IV rank 0.4% > 0%"),
        # The noise of dividing floats is not over the cap
        (IvContext(rank=0.7 + 1e-12), {"max_iv_rank": 0.7}, None),
        (IvContext(ratio=0.3 / 0.2), {"max_iv_hv_ratio": 1.5}, None),
    ],
)
def test_the_iv_filter_s_reason_reads_over_its_cap(context, caps, reason):
    assert reject_context(context, Criteria(**caps)) == reason


def test_a_measure_without_a_cap_refuses_nothing():
    expensive = IvContext(rank=1.0, ratio=9.0)

    assert reject_context(expensive, Criteria()) is None
    assert reject_context(expensive, Criteria(max_iv_rank=0.70)) == "IV rank 100% > 70%"
    assert reject_context(expensive, Criteria(max_iv_hv_ratio=1.5)) == "IV / HV 9.0 > 1.5"


def test_the_criteria_take_the_caps_of_the_settings():
    criteria = criteria_of(Config(opt_max_iv_rank=0.6, opt_max_iv_hv_ratio=2.0))

    assert (criteria.max_iv_rank, criteria.max_iv_hv_ratio) == (0.6, 2.0)
    assert criteria_of(Config()) == Criteria()


def iv_of(body: dict) -> dict:
    return {key: value for key, value in body.items() if key.startswith("iv_")}


def test_a_named_contract_is_bought_however_expensive_and_the_preview_warns(
    serve, ports, ib
):
    chain_of(ib, ONE_CALL)
    expensive(ib)
    [chosen] = [o for o in ib._options("SPY") if o.strike == 101 and o.right == "C"]
    with serve(ports.listen(), **RANKED) as client:
        ready(ib, client)

        previewed = buy(client, con_id=chosen.conId).json()
        placed = buy(client, con_id=chosen.conId, endpoint="place")

    assert iv_of(previewed) == {
        "iv_rank": 0.82,
        "iv_hv_ratio": 1.9,
        "iv_reject": "IV rank 82% > 70%",
        "iv_notices": [],
    }
    assert placed.status_code == 200
    assert ib.placed[0][0].strike == 101.0


BOTH_CAPS = RANKED | {"opt_max_iv_hv_ratio": 1.5}


def test_without_volatility_data_the_order_goes_and_the_preview_says_so(serve, ports, ib):
    chain_of(ib, ONE_CALL)
    with serve(ports.listen(), **BOTH_CAPS) as client:
        ready(ib, client)

        previewed = buy(client).json()
        placed = buy(client, endpoint="place")

    assert iv_of(previewed) == {
        "iv_rank": None,
        "iv_hv_ratio": None,
        "iv_reject": None,
        "iv_notices": ["IV rank unavailable", "IV / HV unavailable"],
    }
    assert placed.status_code == 200


def test_a_measure_without_a_cap_is_never_said_to_be_unavailable(serve, ports, ib):
    chain_of(ib, ONE_CALL)
    volatility(ib, iv=[0.60, 0.10, 0.30], hv=[])
    with serve(ports.listen(), **RANKED) as client:
        ready(ib, client)

        body = buy(client).json()

    assert (body["iv_rank"], body["iv_hv_ratio"], body["iv_notices"]) == (0.4, None, [])


def test_with_no_cap_the_volatility_is_neither_asked_for_nor_told(serve, ports, ib):
    chain_of(ib, ONE_CALL)
    expensive(ib)
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        body = buy(client).json()

    assert iv_of(body) == {}
    assert not [r for r in ib.historical_requests if r.whatToShow.endswith("_VOLATILITY")]


def test_the_chain_says_what_the_filter_does_and_still_lists_the_contracts(serve, ports, ib):
    chain_of(ib, ONE_CALL)
    expensive(ib)
    [call] = [o for o in ib._options("SPY") if o.strike == 101 and o.right == "C"]
    with serve(ports.listen(), **(RANKED | {"opt_selection": "manual"})) as client:
        ready(ib, client)

        body = chain(client).json()

    assert iv_of(body) == {
        "iv_rank": 0.82,
        "iv_hv_ratio": 1.9,
        "iv_reject": "IV rank 82% > 70%",
        "iv_notices": [],
    }
    # The filter is the underlying's: no contract fails for it
    assert body["auto_con_id"] == call.conId
    [row] = [c for c in body["expirations"][0]["contracts"] if c["con_id"] == call.conId]
    assert row["reject"] is None


def test_options_expensive_against_the_realised_volatility_are_not_bought(serve, ports, ib):
    # Nothing qualifies either: the IV filter speaks before the ranking
    chain_of(ib, {(TODAY, 101, "C"): line(1.40, 1.44, 0.40, volume=10)})
    expensive(ib)
    with serve(ports.listen(), **(TRADING | {"opt_max_iv_hv_ratio": 1.5})) as client:
        ready(ib, client)

        message = refusal(buy(client))

    assert message == "SPY IV / HV 1.9 > 1.5: options are expensive; order not sent"


def test_a_cap_set_after_the_preview_holds_for_the_order_that_confirms_it(serve, ports, ib):
    chain_of(ib, ONE_CALL)
    expensive(ib)
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)

        assert buy(client).status_code == 200
        client.put("/api/settings", json={"opt_max_iv_rank": 0.70})
        message = refusal(buy(client, endpoint="place"))

    assert message.startswith("SPY IV rank 82% > 70%")
    assert ib.placed == []


@pytest.mark.parametrize(
    "unset, reason",
    [
        ("daily_loss_percent", "Daily Loss Limit is not set"),
        ("opt_budget_percent", "Budget is not set"),
    ],
)
def test_the_daily_loss_limit_and_the_budget_speak_before_the_filter(
    serve, ports, ib, unset, reason
):
    chain_of(ib, ONE_CALL)
    expensive(ib)
    with serve(ports.listen(), **(RANKED | {unset: None})) as client:
        ready(ib, client)

        assert refusal(buy(client)).startswith(reason)


def while_ib_answers_the_volatility(ib, happens, seconds: float = 0.0):
    """Make happens() occur, and seconds pass, before IB answers a volatility
    history."""
    ask = ib.reqHistoricalDataAsync

    async def slow(contract, **request):
        if request["whatToShow"].endswith("_VOLATILITY"):
            happens()
            await asyncio.sleep(seconds)
        return await ask(contract, **request)

    ib.reqHistoricalDataAsync = slow


@pytest.mark.parametrize("remembered", [True, False])
def test_the_order_is_priced_after_the_volatility_has_answered(serve, ports, ib, remembered):
    # IB can take half a minute: a quote from before it would be stale
    chain_of(ib, ONE_CALL)
    volatility(ib, iv=[0.10, 0.30, 0.20], hv=[0.20])
    key = option_key("SPY", TODAY, 101, "C")
    moved = line(1.20, 1.24, 0.40, volume=2000)
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        if remembered:
            assert buy(client).json()["entry"] == 1.42
        client.put("/api/settings", json={"opt_max_iv_rank": 0.70})
        while_ib_answers_the_volatility(ib, lambda: ib.option_data.update({key: moved}))

        placed = buy(client, endpoint="place").json()

    # 257.64 // 122 = 2 contracts at the new middle
    assert (placed["entry"], placed["quantity"]) == (1.22, 2)
    assert ib.placed[0][1].lmtPrice == 1.22


def test_a_slow_volatility_does_not_forget_the_contract_previewed(serve, ports, ib, monkeypatch):
    monkeypatch.setattr("src.orders.PICK_SECONDS", 0.2)
    chain_of(ib, TWO, strikes=(100, 101, 102))
    volatility(ib, iv=[0.10, 0.30, 0.20], hv=[0.20])
    with serve(ports.listen(), **TRADING) as client:
        ready(ib, client)
        buy(client)
        client.put("/api/settings", json={"opt_max_iv_rank": 0.70})
        while_ib_answers_the_volatility(ib, lambda: None, seconds=0.3)
        ib.market_data_requests.clear()

        assert buy(client, endpoint="place").status_code == 200

    assert asked_strikes(ib) == {101.0}
