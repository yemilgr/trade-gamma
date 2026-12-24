"""Opening an index future (spec 72, ticket 03), through the API."""

from datetime import datetime, timedelta

import pytest
from conftest import until
from ib_async import Stock
from test_orders import wait_for, with_trading

from src.models import ET

NOW = datetime(2026, 10, 22, 14, 0, tzinfo=ET)

TRADING = {"daily_loss_percent": 5.0, "fut_order_type": "LMT", "fut_sl_percent": None}


def quote(ib, root="MNQ", bid=24999.75, ask=25000.0, last=25000.0):
    ib.snapshot_data[root] = {"bid": bid, "ask": ask, "last": last}


@pytest.fixture
def trading(serve, ports, ib):
    """The app on a paper account of 50,000 with MNQ at 25,000."""
    from contextlib import contextmanager

    @contextmanager
    def opened(products=("MNQ",), **config):
        ib.set_account_value("NetLiquidationByCurrency", "50000")
        ib.set_account_value("CashBalance", "50000")
        for root in products:
            ib.add_future(root, tick=0.5 if root in ("NNQ", "NES") else 0.25)
        quote(ib)
        with serve(ports.listen(), **(TRADING | config)) as client:
            with_trading(ib, client)
            yield client

    return opened


def body_of(**body):
    return {"symbol": "MNQ1!", "side": "long", "quantity": 2, "stop_price": 24960.0, **body}


def preview(client, **body):
    return client.post("/api/orders/preview", json=body_of(**body))


def place(client, **body):
    return client.post("/api/orders", json=body_of(**body))


def refusal(client, **body) -> str:
    response = place(client, **body)
    assert response.status_code == 409, response.json()
    return response.json()["error"]


def orders(ib):
    return [order for _, order in ib.placed]


def test_the_open_goes_to_the_front_month_with_its_bracket_on_the_products_tick(trading, ib):
    with trading(fut_tp_r=2.0) as client:
        response = place(client, stop_price=24960.1)
        assert response.status_code == 200, response.json()

    contracts = {contract.secType for contract, _ in ib.placed}
    assert contracts == {"FUT"}
    assert {contract.localSymbol for contract, _ in ib.placed} == {"MNQZ6"}
    entry, stop, target = orders(ib)
    assert (entry.orderType, entry.action, entry.lmtPrice, entry.totalQuantity) == ("LMT", "BUY", 25000.0, 2)
    assert (stop.orderType, stop.auxPrice, stop.action) == ("STP", 24960.0, "SELL")
    # Twice the 40 points of the stop
    assert (target.orderType, target.lmtPrice) == ("LMT", 25080.0)
    assert [o.tif for o in orders(ib)] == ["GTC"] * 3
    # IB ignores the mark on a limit of a future and warns of it (2109)
    assert [o.outsideRth for o in orders(ib)] == [False, True, False]
    assert entry.orderRef == "tk:open"


def test_a_market_entry_goes_without_the_outside_mark_and_the_stop_stays_a_stop(trading, ib):
    with trading(fut_order_type="MKT") as client:
        assert place(client).status_code == 200

    entry, stop = orders(ib)
    assert (entry.orderType, entry.outsideRth) == ("MKT", False)
    assert (stop.orderType, stop.outsideRth) == ("STP", True)


def test_the_preview_says_the_month_the_notional_and_the_loss_with_the_multiplier(trading, ib):
    with trading(fut_tp_percent=0.3) as client:
        body = preview(client).json()

    assert body["symbol"] == "MNQ1!"
    assert body["future"] == {"root": "MNQ", "contract_month": "202612", "multiplier": 2.0}
    assert body["entry"] == 25000.0
    assert body["tick"] == 0.25
    assert body["notional"] == 100000.0
    assert body["loss_at_stop"] == 160.0
    assert body["take_profit"] == 25075.0
    assert ib.placed == []


def test_a_short_sells_at_the_bid_with_its_stop_above(trading, ib):
    with trading() as client:
        assert place(client, side="short", stop_price=25040.0).status_code == 200

    entry, stop = orders(ib)
    assert (entry.action, entry.lmtPrice) == ("SELL", 24999.75)
    assert (stop.action, stop.auxPrice) == ("BUY", 25040.0)


def test_the_settings_stop_is_on_the_tick(trading, ib):
    with trading(fut_sl_percent=0.15) as client:
        assert place(client, stop_price=None).status_code == 200

    assert orders(ib)[1].auxPrice == 24962.5


@pytest.mark.parametrize("symbol", ["CL1!", "GC1!", "ZN1!"])
def test_a_future_that_is_not_an_index_is_charted_only(trading, ib, symbol):
    with trading() as client:
        error = refusal(client, symbol=symbol)

    assert error == (
        f"{symbol} is charted only: the app trades index futures "
        "(ES, NQ, RTY, YM, their micros and nanos)"
    )
    assert ib.placed == []


@pytest.mark.parametrize("extra", [{"option": "call"}, {"option": "put"}])
def test_options_on_a_future_are_not_supported(trading, ib, extra):
    with trading() as client:
        error = refusal(client, stop_price=None, **extra)
        chain = client.post("/api/orders/chain", json=body_of(stop_price=None, **extra))

    assert "Options on futures aren't supported" in error
    assert chain.status_code == 409 and ib.placed == []


def test_an_underlying_stop_is_refused_on_a_future(trading, ib):
    with trading() as client:
        assert "Options on futures" in refusal(client, stop_price=None, underlying_stop=100.0)


@pytest.mark.parametrize("quantity", [2, None])
def test_without_a_stop_nothing_is_opened(trading, ib, quantity):
    with trading(fut_budget_percent=20.0) as client:
        error = refusal(client, stop_price=None, quantity=quantity)

    assert error == (
        "An Open of a future needs a stop: type a Stop price or set Stop loss % "
        "in Settings, Trading, Futures"
    )
    assert ib.placed == []


def test_the_stop_loss_of_shares_is_not_the_futures(trading, ib):
    with trading(order_sl_percent=2.0, order_tp_percent=4.0) as client:
        assert "needs a stop" in refusal(client, stop_price=None)


@pytest.mark.parametrize(
    "side, stop, word", [("long", 25000.0, "below"), ("short", 24999.5, "above")]
)
def test_the_stop_is_on_its_side_of_the_entry(trading, ib, side, stop, word):
    with trading() as client:
        assert f"must be {word} the entry" in refusal(client, side=side, stop_price=stop)


def test_a_typed_quantity_that_is_not_positive_is_refused(trading, ib):
    with trading() as client:
        assert refusal(client, quantity=0) == "Quantity must be positive (got 0)"


def test_the_daily_loss_limit_stops_a_future(trading, ib):
    with trading() as client:
        client.portal.call(ib.set_daily_pnl, -3000.0)
        wait_for(lambda: client.get("/api/account").json()["daily_pnl"] == -3000.0)
        assert "Daily Loss Limit reached" in refusal(client)


def holds(ib, root, quantity, month=0):
    ib.set_holding(ib.future_month(root, month), quantity, market_price=25000.0, average_cost=50000.0)


def test_a_holding_the_other_way_in_any_month_is_not_reduced_by_an_open(trading, ib):
    with trading() as client:
        client.portal.call(holds, ib, "MNQ", -2, 1)
        wait_for(lambda: client.get("/api/account").json()["positions"])
        error = refusal(client)

    assert error == "MNQ1!: already short 2 MNQ Mar27; close it before opening long"
    assert ib.placed == []


def test_adding_the_same_way_and_hedging_another_product_are_allowed(trading, ib):
    with trading(products=("MNQ", "NQ")) as client:
        client.portal.call(holds, ib, "MNQ", 1, 1)
        client.portal.call(holds, ib, "NQ", -1)
        client.portal.call(
            lambda: ib.set_holding(Stock("MNQ", "SMART", "USD", conId=42), -5, market_price=10.0)
        )
        wait_for(lambda: len(client.get("/api/account").json()["positions"]) == 3)
        assert place(client).status_code == 200


def test_the_stock_es_is_not_the_opposite_of_es1(trading, ib):
    with trading(products=("ES",)) as client:
        quote(ib, "ES")
        client.portal.call(
            lambda: ib.set_holding(Stock("ES", "SMART", "USD", conId=42), -5, market_price=60.0)
        )
        wait_for(lambda: client.get("/api/account").json()["positions"])
        assert place(client, symbol="ES1!").status_code == 200


@pytest.mark.parametrize(
    "at, opens",
    [
        (datetime(2026, 10, 22, 17, 30, tzinfo=ET), "Oct 22, 18:00 ET"),
        (datetime(2026, 10, 24, 12, 0, tzinfo=ET), "Oct 25, 18:00 ET"),
    ],
)
def test_a_closed_future_is_not_opened(trading, ib, clock, at, opens):
    clock.at = at
    with trading() as client:
        error = refusal(client)

    assert error == f"MNQ1! is closed: it opens {opens}"
    assert ib.placed == []


def test_at_20_00_et_it_is_sent_as_the_setting_says(trading, ib, clock):
    clock.at = datetime(2026, 10, 22, 20, 0, tzinfo=ET)
    with trading(fut_order_type="MKT") as client:
        assert place(client).status_code == 200

    assert [o.orderType for o in orders(ib)] == ["MKT", "STP"]




def test_a_recent_tick_of_the_open_line_is_the_price(trading, ib, clock):
    with trading() as client, client.websocket_connect("/ws") as socket:
        socket.send_json({"type": "watch_entry_quote", "symbol": "MNQ1!", "con_id": None})
        socket.receive_json()
        client.portal.call(lambda: ib.tick("MNQZ6", at=clock.now(), bid=25009.75, ask=25010.0))
        ib.snapshot_requests.clear()
        assert preview(client).json()["entry"] == 25010.0
        assert ib.snapshot_requests == []


def test_a_stale_line_is_not_the_price_even_overnight(trading, ib, clock):
    clock.at = datetime(2026, 10, 22, 20, 0, tzinfo=ET)
    with trading() as client, client.websocket_connect("/ws") as socket:
        socket.send_json({"type": "watch_entry_quote", "symbol": "MNQ1!", "con_id": None})
        socket.receive_json()
        stale = clock.now() - timedelta(seconds=31)
        client.portal.call(lambda: ib.tick("MNQZ6", at=stale, bid=25009.75, ask=25010.0))
        assert preview(client).json()["entry"] == 25000.0

        fresh = clock.now() - timedelta(seconds=29)
        client.portal.call(lambda: ib.tick("MNQZ6", at=fresh, bid=25009.75, ask=25010.0))
        assert preview(client).json()["entry"] == 25010.0


def test_with_no_quote_the_reason_ib_gives_is_shown(trading, ib):
    with trading(products=("YM",)) as client:
        ib.not_subscribed.add("YM")
        error = refusal(client, symbol="YM1!", stop_price=40000.0)

    assert error.startswith("No price available for YM1!; order not sent: ")
    assert "not subscribed" in error
    assert ib.placed == []


def test_a_blank_quantity_needs_something_to_size_it(trading, ib):
    with trading() as client:
        assert "type a quantity" in refusal(client, quantity=None)


def test_a_snapshot_that_brings_nothing_new_does_not_give_the_old_price(trading, ib, clock, monkeypatch):
    """ib_async hands a snapshot the line's own Ticker without clearing it: with
    no new quote it still holds the old one."""
    with trading() as client, client.websocket_connect("/ws") as socket:
        socket.send_json({"type": "watch_entry_quote", "symbol": "MNQ1!", "con_id": None})
        socket.receive_json()
        stale = clock.now() - timedelta(seconds=31)
        client.portal.call(lambda: ib.tick("MNQZ6", at=stale, bid=25009.75, ask=25010.0))

        async def silent(*contracts):
            return [ib.market_data["MNQZ6"]]

        monkeypatch.setattr(ib, "reqTickersAsync", silent)
        assert refusal(client) == "No price available for MNQ1!; order not sent"
    assert ib.placed == []
