"""Opening shares from the app (spec 25, ticket 03): the preview and the order."""

import threading
import time

import pytest
from conftest import until
from ib_async import Stock

SPY = Stock("SPY", "SMART", "USD", conId=756733)
# 10 % of 2576.40 cash is 257.64: two shares at 100; a loss of 5 % of it is 128.82
TRADING = {
    "order_budget_percent": 10.0,
    "daily_loss_percent": 5.0,
    "order_sl_percent": 1.0,
    "order_tp_percent": 2.0,
}


def wait_for(condition, timeout: float = 5.0):
    """Poll from the test's thread (the app's own is busy serving)."""
    deadline = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < deadline, "timed out"
        time.sleep(0.01)


def account_of(client) -> dict:
    return client.get("/api/account").json()


def heard_pnl(ib, client, daily_pnl: float):
    client.portal.call(until, lambda: len(ib.account_log) == 2)
    client.portal.call(ib.set_daily_pnl, daily_pnl)
    wait_for(lambda: account_of(client).get("daily_pnl") == daily_pnl)


def paper_account(ib, net_liquidation: str | None = "2576.40", cash: str | None = "2576.40"):
    """IB has the paper account's balances (before the app connects) and SPY's prices."""
    if net_liquidation:
        ib.set_account_value("NetLiquidationByCurrency", net_liquidation)
    if cash:
        ib.set_account_value("CashBalance", cash)
    ib.snapshot_data["SPY"] = {"bid": 99.9, "ask": 100.0, "last": 99.95}


def with_trading(ib, client, daily_pnl: float = 0.0):
    """IB has sent the day's P&L."""
    heard_pnl(ib, client, daily_pnl)


def open_long(client, **body):
    return client.post("/api/orders", json={"symbol": "SPY", "side": "long", **body})


def preview(client, **body):
    return client.post("/api/orders/preview", json={"symbol": "SPY", "side": "long", **body})


def test_the_preview_sizes_a_long_open_from_the_budget_at_the_ask_and_sends_nothing(
    serve, ports, ib
):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = preview(client)

    assert response.status_code == 200
    assert response.json() == {
        "symbol": "SPY",
        "side": "long",
        "mode": "paper",
        "order_type": "LMT",
        "entry": 100.0,
        "quantity": 2,
        "cost": 200.0,
        "stop_loss": 99.0,
        "take_profit": 102.0,
        "stop_loss_percent": 1.0,
        "take_profit_percent": 2.0,
        "tick": 0.01,
        # Spec 51: no Stop price typed and no Risk set
        "stop_price": None,
        "take_profit_price": None,
        "take_profit_multiple": None,
        "loss_at_stop": 2.0,
        "risk": None,
        "sized_by": "budget",
        "cap": None,
        "caps": None,
        # Spec 66: in regular hours nothing changes
        "session": "open",
        "outside_rth_offset": None,
    }
    assert ib.placed == []


def test_a_short_open_is_priced_at_the_bid_with_its_legs_the_other_way(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        body = preview(client, side="short").json()

    # 257.64 // 99.9 = 2
    assert (body["entry"], body["quantity"], body["stop_loss"], body["take_profit"]) == (
        99.9,
        2,
        100.9,
        97.9,
    )


def test_the_entry_is_the_last_price_when_the_side_has_none(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        ib.snapshot_data["SPY"] = {"last": 99.95}

        assert preview(client).json()["entry"] == 99.95


def test_confirming_places_the_open_with_its_legs_transmitting_only_the_last(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = open_long(client)

    assert response.status_code == 200
    assert response.json()["quantity"] == 2
    [(contract, parent), (_, stop), (_, target)] = ib.placed
    assert contract.symbol == "SPY"
    assert (parent.action, parent.orderType, parent.totalQuantity, parent.lmtPrice) == (
        "BUY",
        "LMT",
        2,
        100.0,
    )
    assert (stop.action, stop.orderType, stop.auxPrice) == ("SELL", "STP", 99.0)
    assert (target.action, target.orderType, target.lmtPrice) == ("SELL", "LMT", 102.0)
    assert stop.parentId == target.parentId == parent.orderId
    assert [o.transmit for o in (parent, stop, target)] == [False, False, True]


def test_a_short_open_sells_and_its_legs_buy(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        open_long(client, side="short")

    [(_, parent), (_, stop), (_, target)] = ib.placed
    assert (parent.action, stop.action, target.action) == ("SELL", "BUY", "BUY")
    assert (stop.auxPrice, target.lmtPrice) == (100.9, 97.9)


def test_a_market_order_has_no_limit_and_no_legs_without_percentages(serve, ports, ib):
    config = TRADING | {"order_type": "MKT", "order_sl_percent": None, "order_tp_percent": None}
    paper_account(ib)
    with serve(ports.listen(), **config) as client:
        with_trading(ib, client)

        open_long(client)

    [(_, parent)] = ib.placed
    assert (parent.orderType, parent.transmit) == ("MKT", True)


def test_a_typed_quantity_replaces_the_budgets(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        body = open_long(client, quantity=1).json()

    assert (body["quantity"], body["cost"]) == (1, 100.0)
    assert ib.placed[0][1].totalQuantity == 1


@pytest.mark.parametrize("quantity", [0, -3])
def test_a_quantity_that_is_not_positive_is_refused(serve, ports, ib, quantity):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = open_long(client, quantity=quantity)

    assert response.status_code == 409
    assert "Quantity" in response.json()["error"]
    assert ib.placed == []


def refusal(client, **body) -> str:
    response = open_long(client, **body)
    assert response.status_code == 409, response.text
    return response.json()["error"]


def test_nothing_opens_without_a_daily_loss_limit(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **(TRADING | {"daily_loss_percent": None})) as client:
        with_trading(ib, client)

        assert refusal(client) == "Daily Loss Limit is not set: set it in Settings, Trading"
    assert ib.placed == []


def test_nothing_opens_once_the_days_loss_reaches_the_limit(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client, daily_pnl=-128.82)

        assert refusal(client) == "Daily Loss Limit reached (day P&L -128.82 of -128.82)"
        assert preview(client).status_code == 409
    assert ib.placed == []


def test_a_loss_short_of_the_limit_still_opens(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client, daily_pnl=-128.0)

        assert open_long(client).status_code == 200


def test_the_limit_that_cannot_be_checked_refuses_like_one_reached(serve, ports, ib):
    paper_account(ib, net_liquidation=None)
    with serve(ports.listen(), **TRADING) as client:
        heard_pnl(ib, client, 0.0)

        assert refusal(client) == "Daily Loss Limit can't be checked: net liquidation is unknown"


def test_an_open_against_a_holding_the_other_way_is_refused(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        client.portal.call(ib.set_holding, SPY, -10, 100.0, 100.0)
        wait_for(lambda: account_of(client)["positions"])

        assert refusal(client) == "SPY: already short 10; close it before opening long"
        # The same way adds to it
        assert open_long(client, side="short").status_code == 200


def test_a_budget_that_cannot_buy_one_share_is_refused(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        ib.snapshot_data["SPY"] = {"ask": 300.0}

        assert refusal(client) == "Budget $257.64 can't afford one share of SPY at $300.00"
        # A typed quantity doesn't ask the Budget
        assert open_long(client, quantity=1).status_code == 200


def test_a_blank_quantity_needs_a_budget_setting(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **(TRADING | {"order_budget_percent": None})) as client:
        with_trading(ib, client)

        assert refusal(client) == "Budget is not set: type a quantity or set it in Settings, Trading"


def test_a_blank_quantity_with_no_cash_is_refused(serve, ports, ib):
    paper_account(ib, cash=None)
    with serve(ports.listen(), **TRADING) as client:
        heard_pnl(ib, client, 0.0)

        assert refusal(client) == "Account cash is unknown: no Budget to size the order"


def test_an_index_is_refused_shares(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        assert refusal(client, symbol="SPX") == "SPX is an index: it has no shares to open"


def test_an_unknown_ticker_is_a_404(serve, ports, ib):
    ib.unknown_symbols.add("ZZZZ")
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = open_long(client, symbol="ZZZZ")

    assert response.status_code == 404


def test_without_ib_it_is_a_503(serve, ports):
    with serve(ports.free(), **TRADING) as client:
        assert open_long(client).status_code == 503
        assert preview(client).status_code == 503


def test_without_the_account_it_is_a_503(serve, ports, ib):
    ib.account_unanswered = True
    with serve(ports.listen(), **TRADING) as client:
        response = open_long(client)

    assert response.status_code == 503
    assert response.json()["error"] == "no account data yet"


def test_a_bad_side_is_a_422(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        assert open_long(client, side="sideways").status_code == 422


def test_an_order_ib_turns_down_is_refused_with_its_reason(serve, ports, ib):
    ib.rejects_orders = True
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        assert refusal(client) == "IB did not accept the order (Inactive)"


def test_an_order_ib_never_answers_is_a_503(serve, ports, ib, quick_answers):
    ib.order_status = "PendingSubmit"
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = open_long(client)

    assert response.status_code == 503


def test_a_second_open_while_one_is_in_flight_is_refused(serve, ports, ib):
    ib.order_status = "PendingSubmit"
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        first = []
        thread = threading.Thread(target=lambda: first.append(open_long(client)))
        thread.start()
        wait_for(lambda: ib.placed)

        second = open_long(client)
        client.portal.call(ib.accept)
        thread.join(5)

    assert second.status_code == 409
    assert second.json()["error"] == "Another order is being sent: wait for IB to answer"
    assert first[0].status_code == 200
    # Only the first one's three legs, none of the second
    assert len(ib.placed) == 3


def held(client, ib, contract, qty):
    client.portal.call(ib.set_holding, contract, qty, 1.0, 1.0)
    wait_for(lambda: any(r["qty"] == qty for r in account_of(client)["positions"]))


def test_an_sl_of_100_percent_on_a_long_is_refused(serve, ports, ib):
    paper_account(ib)
    with serve(ports.listen(), **TRADING | {"order_sl_percent": 100.0}) as client:
        with_trading(ib, client)

        error = refusal(client)

    assert "Stop loss" in error
    assert ib.placed == []


def test_legs_are_on_the_ticks_tick():
    from src.config import Config
    from src.orders import leg_prices

    config = Config(order_sl_percent=1.0, order_tp_percent=2.0)

    assert leg_prices("long", 4.55, config, 0.05) == (4.5, 4.65)
    assert leg_prices("long", 4.55, config) == (4.5, 4.64)


def test_a_leg_under_one_tick_is_refused():
    from src.config import Config
    from src.orders import leg_prices
    from src.refused import Refused

    with pytest.raises(Refused, match="Stop loss"):
        leg_prices("long", 1.0, Config(order_sl_percent=100.0, order_tp_percent=None))


def test_an_open_against_a_holding_of_the_underlying_the_other_way_is_refused_for_options(
    serve, ports, ib
):
    from ib_async import Option

    put = Option("SPY", "20261106", 650, "P", "SMART", "100", "USD", conId=800651)
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        # Long shares and a long put bet the other way; so do a short put and short shares
        held(client, ib, SPY, 10)
        wait_for(lambda: account_of(client)["positions"])
        response = client.post(
            "/api/orders/preview", json={"symbol": "SPY", "side": "long", "option": "put"}
        )
        assert response.status_code == 409
        assert "SPY" in response.json()["error"] and "long 10" in response.json()["error"]
        client.portal.call(ib.set_holding, SPY, 0)
        held(client, ib, put, 1)
        response = open_long(client)
        assert response.status_code == 409
        assert "long 1 put" in response.json()["error"]


@pytest.mark.parametrize(
    "path, body",
    [
        ("/api/orders/preview", {}),
        ("/api/orders", {}),
        ("/api/orders/chain", {"option": "call"}),
        ("/api/orders/preview", {"option": "put"}),
    ],
)
def test_a_continuous_future_cannot_be_traded(serve, ports, ib, path, body):
    """Spec 71, ticket 08 (ADR 0030): trading futures is a spec of its own."""
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = client.post(path, json={"symbol": "MNQ1!", "side": "long", **body})

    assert response.status_code == 409
    assert response.json()["error"] == "MNQ1! is a future: trading futures isn't supported yet"
    assert ib.placed == []
