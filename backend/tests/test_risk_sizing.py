"""Opening shares with a Stop price, sized by the Risk, with the take profit as
a multiple of the stop distance (spec 51): the preview and the order."""

import logging

import pytest
from test_orders import open_long, preview, refusal, with_trading

# 1 % of 100,000 is a Risk of 1,000; the Budget of 10 % of the cash, 10,000
RISK = {
    "order_budget_percent": 10.0,
    "daily_loss_percent": 5.0,
    "order_risk_percent": 1.0,
}


@pytest.fixture
def trading(serve, ports, ib):
    """The app with these settings on an account of 100,000 and SPY at `price`."""
    from contextlib import contextmanager

    @contextmanager
    def opened(price=200.0, net="100000", cash="100000", buying_power=None, **config):
        for tag, value in (
            ("NetLiquidationByCurrency", net),
            ("CashBalance", cash),
        ):
            if value:
                ib.set_account_value(tag, value)
        if buying_power:
            ib.set_account_value("BuyingPower", buying_power, currency="USD")
        ib.snapshot_data["SPY"] = {"bid": price, "ask": price, "last": price}
        with serve(ports.listen(), **(RISK | config)) as client:
            with_trading(ib, client)
            yield client

    return opened


def placed(ib):
    """The quantity and the stop's and the target's prices sent to IB (None for no leg)."""
    orders = [order for _, order in ib.placed]
    stop = next((o.auxPrice for o in orders if o.orderType == "STP"), None)
    target = next((o.lmtPrice for o in orders[1:] if o.orderType == "LMT"), None)
    assert len({o.totalQuantity for o in orders}) == 1
    return orders[0].totalQuantity, stop, target


# The Stop price (ticket 01)


@pytest.mark.parametrize("quantity", [5, None])
def test_the_typed_stop_is_the_stop_leg_instead_of_the_settings_percent(trading, ib, quantity):
    with trading(order_risk_percent=None, order_sl_percent=5.0, order_tp_percent=2.0) as client:
        body = open_long(client, quantity=quantity, stop_price=197.0).json()

    # Without a quantity the Budget's: 10,000 / 200
    assert placed(ib) == (quantity or 50, 197.0, 204.0)
    assert (body["stop_price"], body["stop_loss"], body["stop_loss_percent"]) == (197.0, 197.0, None)
    assert body["loss_at_stop"] == (quantity or 50) * 3.0


def test_a_short_takes_its_stop_above(trading, ib):
    with trading() as client:
        assert open_long(client, side="short", quantity=5, stop_price=203.0).status_code == 200

    assert placed(ib) == (5, 203.0, None)


def test_the_stop_is_rounded_to_the_tick(trading, ib):
    with trading() as client:
        assert open_long(client, quantity=5, stop_price=197.004).json()["stop_price"] == 197.0

    assert placed(ib)[1] == 197.0


@pytest.mark.parametrize(
    ("side", "stop", "reason"),
    [
        ("long", 200.0, "SPY: stop $200.00 must be below the entry $200.00 for a long"),
        ("long", 201.0, "SPY: stop $201.00 must be below the entry $200.00 for a long"),
        ("short", 200.0, "SPY: stop $200.00 must be above the entry $200.00 for a short"),
        ("short", 40.0, "SPY: stop $40.00 must be above the entry $200.00 for a short"),
        # On the entry once on the tick
        ("long", 199.996, "SPY: stop $200.00 must be below the entry $200.00 for a long"),
    ],
)
def test_a_stop_on_the_wrong_side_of_the_entry_is_refused(trading, ib, side, stop, reason):
    with trading(order_tp_r=2.0) as client:
        assert refusal(client, side=side, stop_price=stop) == reason
        assert refusal(client, side=side, stop_price=stop, quantity=1) == reason
        assert preview(client, side=side, stop_price=stop).status_code == 409
    assert ib.placed == []


@pytest.mark.parametrize("stop", [0, -5, 0.001])
def test_a_stop_that_is_not_a_price_is_refused(trading, ib, stop):
    with trading() as client:
        assert "Stop price must be" in refusal(client, stop_price=stop)
    assert ib.placed == []


def test_a_stop_on_an_open_of_options_is_refused(trading, ib):
    with trading() as client:
        error = refusal(client, option="call", stop_price=197.0)

    assert error == "A Stop price is for shares only: this is an Open of options"
    assert ib.placed == []


def test_without_a_stop_there_is_no_loss_at_it(trading):
    with trading() as client:
        body = preview(client, quantity=5).json()

    assert (body["stop_loss"], body["stop_price"], body["loss_at_stop"]) == (None, None, None)


# The Risk Quantity (ticket 02)


@pytest.mark.parametrize(("side", "stop"), [("long", 18.0), ("short", 22.0)])
def test_a_blank_quantity_loses_the_risk_at_the_stop(trading, ib, side, stop):
    with trading(price=20.0) as client:
        body = open_long(client, side=side, stop_price=stop).json()

    assert placed(ib)[:2] == (500, stop)
    assert body["risk"] == {"dollars": 1000.0, "percent": 1.0}
    assert (body["sized_by"], body["cap"], body["loss_at_stop"]) == ("risk", None, 1000.0)


def test_the_settings_stop_sizes_it_with_no_stop_price(trading, ib):
    with trading(price=20.0, order_sl_percent=20.0) as client:
        body = open_long(client).json()

    # 1,000 / 4.00
    assert placed(ib)[:2] == (250, 16.0)
    assert (body["stop_price"], body["stop_loss_percent"]) == (None, 20.0)


def test_a_distance_with_float_noise_does_not_lose_a_share(trading, ib):
    # 100.3 - 100 is 0.2999999999999972, and 0.3 / 0.1 is 2.9999999999999996
    with trading(price=100.3, net="300", cash="100000", order_risk_percent=0.1) as client:
        assert open_long(client, stop_price=100.2).status_code == 200

    assert placed(ib)[0] == 3


def test_without_any_stop_the_risk_refuses(trading, ib):
    with trading() as client:
        assert refusal(client) == (
            "A Risk-sized Open needs a stop: type a Stop price or set Stop loss % "
            "in Settings, Trading"
        )
    assert ib.placed == []


def test_the_budget_caps_the_risk_quantity(trading, ib, caplog):
    caplog.set_level(logging.INFO, "src.orders")
    with trading(buying_power="50000") as client:
        body = open_long(client, stop_price=198.0).json()

    # 500 by the Risk, 50 by the Budget, 250 by the buying power
    assert placed(ib)[0] == 50
    assert body["cap"] == {"by": "budget", "dollars": 10000.0}
    assert body["caps"] == {"budget": 10000.0, "buying_power": 50000.0}
    assert body["loss_at_stop"] == 100.0
    assert [r.getMessage() for r in caplog.records if "Risk" in r.getMessage()] == [
        "SPY long: Risk $1,000.00 (1%) / $2.00 per share = 500 sh"
        "; capped by Budget $10,000.00 to 50 sh"
    ]


def test_the_buying_power_caps_it_when_it_is_the_tighter(trading, ib, caplog):
    caplog.set_level(logging.INFO, "src.orders")
    with trading(buying_power="5000") as client:
        body = open_long(client, stop_price=198.0).json()

    assert placed(ib)[0] == 25
    assert body["cap"] == {"by": "buying_power", "dollars": 5000.0}
    assert "; capped by buying power $5,000.00 to 25 sh" in caplog.text


def test_no_budget_and_no_buying_power_cap_nothing(trading, ib, caplog):
    caplog.set_level(logging.INFO, "src.orders")
    with trading(order_budget_percent=None, cash=None) as client:
        body = open_long(client, stop_price=198.0).json()

    assert placed(ib)[0] == 500
    assert body["caps"] == {"budget": None, "buying_power": None}
    assert "SPY long: Risk $1,000.00 (1%) / $2.00 per share = 500 sh" in caplog.messages


def test_a_preview_logs_no_sizing(trading, caplog):
    caplog.set_level(logging.INFO, "src.orders")
    with trading() as client:
        assert preview(client, stop_price=198.0).status_code == 200

    assert "Risk $" not in caplog.text


def test_a_budget_with_no_cash_refuses_a_risk_sized_open(trading, ib):
    with trading(cash=None) as client:
        error = refusal(client, stop_price=198.0)

    assert error == "Account cash is unknown: no Budget to size the order"


def test_a_risk_smaller_than_one_shares_distance_is_refused(trading, ib):
    with trading(net="10000") as client:
        assert refusal(client, stop_price=50.0) == (
            "Risk $100.00 can't cover one share of SPY: its stop is $150.00 away"
        )
    assert ib.placed == []


@pytest.mark.parametrize(
    ("account", "reason"),
    [
        ({"cash": "1000"}, "Budget $100.00 can't afford one share of SPY at $200.00"),
        ({"buying_power": "150"}, "Buying power $150.00 can't afford one share of SPY at $200.00"),
    ],
)
def test_a_cap_that_leaves_no_share_is_refused(trading, ib, account, reason):
    with trading(**account) as client:
        assert refusal(client, stop_price=198.0) == reason
    assert ib.placed == []


def test_net_liquidation_unknown_refuses_before_any_sizing(trading, ib):
    with trading(net=None) as client:
        error = refusal(client, stop_price=198.0)

    # The Daily Loss Limit, which every Open needs, says it first
    assert "net liquidation is unknown" in error


def test_a_typed_quantity_is_neither_sized_nor_capped(trading, ib):
    with trading(buying_power="5000") as client:
        body = open_long(client, quantity=300, stop_price=198.0).json()

    assert placed(ib)[0] == 300
    assert (body["sized_by"], body["cap"], body["caps"]) == ("typed", None, None)
    assert body["risk"] == {"dollars": 1000.0, "percent": 1.0}
    assert body["loss_at_stop"] == 600.0


def test_without_a_risk_the_budget_sizes_whatever_the_stop(trading, ib):
    with trading(order_risk_percent=None, buying_power="5000") as client:
        body = open_long(client, stop_price=198.0).json()

    assert placed(ib)[0] == 50
    assert (body["sized_by"], body["risk"]) == ("budget", None)


# The take profit as a multiple of the stop distance (ticket 03)


@pytest.mark.parametrize(
    ("side", "body", "config", "legs"),
    [
        ("long", {"stop_price": 198.0}, {}, (198.0, 204.0)),
        ("short", {"stop_price": 202.0}, {}, (202.0, 196.0)),
        ("long", {}, {"order_sl_percent": 5.0}, (190.0, 220.0)),
        ("short", {}, {"order_sl_percent": 5.0}, (210.0, 180.0)),
        ("long", {"stop_price": 199.99}, {"order_tp_r": 1.5}, (199.99, 200.02)),
    ],
)
def test_the_target_is_a_multiple_of_the_stop_distance(trading, ib, side, body, config, legs):
    # Instead of the percentage, which would say 102 % of the entry
    with trading(**{"order_tp_r": 2.0, "order_tp_percent": 2.0} | config) as client:
        told = open_long(client, side=side, quantity=5, **body).json()

    assert placed(ib)[1:] == legs
    assert told["take_profit_multiple"] == config.get("order_tp_r", 2.0)
    assert told["take_profit_percent"] is None


@pytest.mark.parametrize(("percent", "target"), [(2.0, 204.0), (None, None)])
def test_without_a_stop_the_target_is_the_percent_or_none(trading, ib, percent, target):
    with trading(order_tp_r=2.0, order_tp_percent=percent) as client:
        told = open_long(client, quantity=5).json()

    assert placed(ib)[1:] == (None, target)
    assert (told["take_profit_multiple"], told["take_profit_percent"]) == (None, percent)


@pytest.mark.parametrize("stop", [300.0, 350.0])
def test_a_target_at_or_under_zero_is_refused(trading, ib, stop):
    with trading(order_tp_r=2.0) as client:
        error = refusal(client, side="short", quantity=1, stop_price=stop)

    assert error.startswith("Take profit of 2× the stop distance from $200.00 gives")
    assert ib.placed == []


def test_options_inherit_neither_the_risk_nor_the_multiple():
    from src.config import Config
    from src.orders import options_config

    config = options_config(Config(order_risk_percent=1.0, order_tp_r=2.0, opt_tp_percent=40.0))

    assert (config.order_risk_percent, config.order_tp_r) == (None, None)
    assert config.order_tp_percent == 40.0


# The typed take profit (spec 67)


@pytest.mark.parametrize(
    ("side", "stop", "typed", "sent"),
    [("long", 198.0, 207.5, 207.5), ("short", 202.0, 190.004, 190.0)],
)
@pytest.mark.parametrize("config", [{"order_tp_r": 2.0}, {"order_tp_percent": 1.0}])
def test_the_typed_take_profit_is_the_target_leg_over_the_settings(
    trading, ib, side, stop, typed, sent, config
):
    body = {"side": side, "quantity": 5, "stop_price": stop, "take_profit_price": typed}
    with trading(**config) as client:
        shown = preview(client, **body).json()
        assert ib.placed == []
        assert open_long(client, **body).status_code == 200

    assert placed(ib) == (5, stop, sent)
    assert (shown["take_profit"], shown["take_profit_price"]) == (sent, sent)
    assert (shown["take_profit_multiple"], shown["take_profit_percent"]) == (None, None)


def test_a_typed_take_profit_needs_no_stop(trading, ib):
    with trading(order_tp_r=2.0) as client:
        assert open_long(client, quantity=5, take_profit_price=210.0).status_code == 200

    assert placed(ib) == (5, None, 210.0)


@pytest.mark.parametrize(
    ("side", "target", "reason"),
    [
        ("long", 200.0, "SPY: take profit $200.00 must be above the entry $200.00 for a long"),
        ("long", 190.0, "SPY: take profit $190.00 must be above the entry $200.00 for a long"),
        ("short", 200.0, "SPY: take profit $200.00 must be below the entry $200.00 for a short"),
        ("short", 210.0, "SPY: take profit $210.00 must be below the entry $200.00 for a short"),
        # On the entry once on the tick
        ("long", 200.004, "SPY: take profit $200.00 must be above the entry $200.00 for a long"),
    ],
)
def test_a_take_profit_on_the_losing_side_of_the_entry_is_refused(
    trading, ib, side, target, reason
):
    body = {"side": side, "quantity": 1, "take_profit_price": target}
    with trading() as client:
        assert refusal(client, **body) == reason
        assert preview(client, **body).status_code == 409
    assert ib.placed == []


@pytest.mark.parametrize("target", [0, -5, 0.001])
def test_a_take_profit_that_is_not_a_price_is_refused(trading, ib, target):
    with trading() as client:
        assert "Take profit price must be" in refusal(client, quantity=1, take_profit_price=target)
    assert ib.placed == []


def test_a_take_profit_price_on_an_open_of_options_is_refused(trading, ib):
    with trading() as client:
        error = refusal(client, option="call", take_profit_price=207.0)

    assert error == "A Take profit price is for shares only: this is an Open of options"
    assert ib.placed == []


def test_without_a_typed_take_profit_the_preview_says_so(trading):
    with trading() as client:
        assert preview(client, quantity=5).json()["take_profit_price"] is None
