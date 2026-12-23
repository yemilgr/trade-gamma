"""Sizing an index future's Open by the Risk and the margin (spec 72, ticket 04),
through the API."""

import logging
from datetime import datetime

import pytest
from conftest import until
from test_futures_open import NOW, orders, place, preview, quote, refusal
from test_orders import wait_for, with_trading

# 1 % of 50,000 is a Risk of 500; 20 % of the cash, a Budget of 10,000. A stop 40
# points away loses 80 on an MNQ
RISK = {"daily_loss_percent": 5.0, "fut_risk_percent": 1.0, "fut_budget_percent": 20.0}
MARGINS = {"ES": 51000.0, "MES": 5100.0, "NES": 510.0, "NQ": 96000.0, "MNQ": 9600.0, "NNQ": 960.0}


@pytest.fixture
def trading(serve, ports, ib):
    from contextlib import contextmanager

    @contextmanager
    def opened(net="50000", cash="50000", funds="50000", margins=MARGINS, **config):
        ib.set_account_value("NetLiquidationByCurrency", net)
        ib.set_account_value("CashBalance", cash)
        if funds:
            ib.set_account_value("AvailableFunds", funds, currency="USD")
        for root in ("MNQ", "NQ", "NNQ"):
            ib.add_future(root, tick=0.5 if root == "NNQ" else 0.25, multiplier={"MNQ": "2", "NQ": "20", "NNQ": "0.2"}[root])
            quote(ib, root)
            margin = margins.get(root)
            ib.margins[root] = (margin, None if margin is None else 0.61)
        with serve(ports.listen(), **(RISK | config)) as client:
            with_trading(ib, client)
            yield client

    return opened


def blank(client, **body):
    return preview(client, quantity=None, **body)


def test_the_budget_caps_the_risk_quantity_counting_margin(trading, ib):
    with trading() as client:
        body = blank(client).json()

    # 500 / 80 = 6 contracts, but 10,000 / 9,600 pays for one
    assert (body["quantity"], body["sized_by"]) == (1, "risk")
    assert body["cap"] == {"by": "budget", "dollars": 10000.0}
    assert (body["margin"], body["margin_per_contract"]) == (9600.0, 9600.0)
    assert body["loss_at_stop"] == 80.0
    assert body["commission"] == 1.22
    assert body["risk"] == {"dollars": 500.0, "percent": 1.0}


def test_the_risk_alone_sizes_the_nano(trading, ib):
    with trading() as client:
        body = blank(client, symbol="NNQ1!", stop_price=24600.0).json()

    # 400 points are 80 dollars a contract: 6, and the Budget pays for 10
    assert (body["quantity"], body["cap"], body["loss_at_stop"]) == (6, None, 480.0)


def test_the_available_funds_cap_it_too(trading, ib):
    with trading(funds="2000") as client:
        body = blank(client, symbol="NNQ1!").json()

    assert body["quantity"] == 2
    assert body["cap"] == {"by": "available_funds", "dollars": 2000.0}


def test_with_no_risk_the_budget_sizes_it_by_its_margin(trading, ib):
    with trading(fut_risk_percent=None, fut_budget_percent=50.0) as client:
        body = blank(client).json()

    assert (body["quantity"], body["sized_by"], body["risk"]) == (2, "budget", None)


def test_with_neither_a_blank_quantity_is_refused(trading, ib):
    with trading(fut_risk_percent=None, fut_budget_percent=None) as client:
        error = refusal(client, quantity=None)

    assert error == "Budget is not set: type a quantity or set it in Settings, Trading, Futures"


def test_the_shares_budget_and_risk_are_not_the_futures(trading, ib):
    with trading(fut_risk_percent=None, fut_budget_percent=None, order_budget_percent=50.0, order_risk_percent=2.0) as client:
        assert "Budget is not set" in refusal(client, quantity=None)


def test_the_placed_quantity_is_the_sized_one(trading, ib):
    with trading() as client:
        assert place(client, quantity=None).status_code == 200

    assert {o.totalQuantity for o in orders(ib)} == {1}


@pytest.mark.parametrize(
    "extra, error",
    [
        # 40 points of NQ are 800 dollars
        (
            {"symbol": "NQ1!"},
            "Risk $500.00 can't cover one contract of NQ1!: it loses $800.00 at its stop; try MNQ1!",
        ),
    ],
)
def test_the_risk_names_the_smaller_size_that_fits(trading, ib, extra, error):
    with trading() as client:
        assert refusal(client, quantity=None, **extra) == error


def test_the_budget_names_the_largest_smaller_size_that_fits(trading, ib):
    with trading(cash="8700", net="50000") as client:
        error = refusal(client, quantity=None)

    assert error == (
        "Budget $1,740.00 can't afford one contract of MNQ1!: its margin is $9,600.00; try NNQ1!"
    )


def test_the_available_funds_refuse_it_too(trading, ib):
    with trading(funds="1000") as client:
        error = refusal(client, quantity=None)

    assert error == (
        "Available funds $1,000.00 can't afford one contract of MNQ1!: its margin is $9,600.00; "
        "try NNQ1!"
    )


def test_nothing_is_suggested_when_no_size_fits(trading, ib):
    with trading(funds="10") as client:
        assert "try" not in refusal(client, quantity=None)
        assert "try" not in refusal(client, quantity=None, symbol="NNQ1!")


# An unknown margin


@pytest.mark.parametrize("margin", [None, 0.0, -974.0])
def test_without_a_margin_a_blank_quantity_with_a_budget_is_refused(trading, ib, margin):
    with trading(margins={"MNQ": margin}) as client:
        error = refusal(client, quantity=None)

    assert error == "IB gave no margin for MNQ1!: type a quantity to size the order"


def test_without_a_margin_the_risk_alone_sizes_it_uncapped(trading, ib):
    with trading(margins={}, fut_budget_percent=None, funds="10") as client:
        body = blank(client).json()

    assert (body["quantity"], body["margin"], body["cap"]) == (6, None, None)


def test_a_typed_quantity_goes_without_the_margin(trading, ib):
    with trading(margins={}) as client:
        body = preview(client, quantity=3).json()
        assert place(client, quantity=3).status_code == 200

    assert (body["margin"], body["margin_per_contract"], body["commission"]) == (None, None, None)
    assert body["quantity"] == 3


def test_a_margin_ib_does_not_answer_in_time_is_unknown(trading, ib, monkeypatch):
    monkeypatch.setattr("src.margins.PREVIEW_SECONDS", 0.05)
    with trading() as client:
        ib.unanswered_what_ifs.add("MNQ")
        body = preview(client, quantity=1).json()
        assert "IB gave no margin" in refusal(client, quantity=None)

    assert body["margin"] is None


def test_a_typed_quantity_is_not_capped(trading, ib):
    with trading() as client:
        body = preview(client, quantity=10).json()

    assert (body["quantity"], body["cap"], body["margin"]) == (10, None, 96000.0)
    assert body["commission"] == 12.2


# The what-if


def test_the_what_if_is_marked_and_is_not_an_order(trading, ib):
    with trading() as client:
        preview(client, side="short", stop_price=25040.0)

    contract, order = ib.what_ifs[-1]
    assert (contract.secType, order.action, order.totalQuantity) == ("FUT", "SELL", 1)
    assert order.whatIf is True
    # Without it TWS answers error 10349 (its preset's TIF), which ends the request with no margin
    assert order.tif == "DAY"
    assert ib.placed == [] and ib.my_trades == []


def test_the_margin_is_kept_five_minutes_per_side(trading, ib, clock):
    with trading() as client:
        preview(client)
        preview(client)
        assert len(ib.what_ifs) == 1
        preview(client, side="short", stop_price=25040.0)
        assert len(ib.what_ifs) == 2
        clock.advance(301)
        client.portal.call(lambda: None)
        preview(client)
        assert len(ib.what_ifs) == 3


def test_the_201_of_a_what_if_is_no_rejection(trading, ib):
    with trading() as client:
        ib.what_if_errors["MNQ"] = "YOUR ORDER IS NOT ACCEPTED"
        heard = []
        client.app.state.rejections.notify = heard.append
        body = preview(client).json()

    assert body["margin"] == 19200.0
    assert heard == []


def test_a_chart_of_an_index_future_asks_for_its_margin(trading, ib):
    with trading() as client, client.websocket_connect("/ws") as socket:
        socket.send_json({"type": "subscribe", "subscriptions": [{"symbol": "MNQ1!", "interval": "30m"}]})
        wait_for(lambda: {o.action for _, o in ib.what_ifs} == {"BUY", "SELL"})


def test_the_log_says_how_it_was_sized(trading, ib, caplog):
    with caplog.at_level(logging.INFO), trading() as client:
        assert place(client, quantity=None).status_code == 200

    assert (
        "MNQ1! long: Risk $500.00 (1%) / $80.00 per contract (40.00 pts × 2) = 6 contracts; "
        "capped by Budget $10,000.00 to 1 contract" in caplog.messages
    )
