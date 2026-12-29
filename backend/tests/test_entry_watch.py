"""The backend cancels a waiting entry whose plan is spoiled, with no page open
(spec 75, ticket 05, ADR 0036)."""

import time

import pytest
from ib_async import LimitOrder, StopOrder
from test_futures_open import trading  # noqa: F401 - `trading` is a fixture
from test_orders import SPY, TRADING, paper_account, wait_for, with_trading
from test_waiting_open import LONG, SHORT, place
from test_waiting_option import CALL, PUT, ready
from test_waiting_option import TRADING as OPTION_TRADING
from test_waiting_option import place as place_option


@pytest.fixture
def client(serve, ports, ib):
    paper_account(ib, "100000", "100000")
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        yield client


def watched(ib, key="SPY"):
    """The watcher holds the underlying's line: prices sent now are seen."""
    wait_for(lambda: key in ib.market_data)


def price(client, ib, value, key="SPY"):
    client.portal.call(lambda: ib.tick(key, last=value, bid=value, ask=value))


def entry(ib):
    return ib.my_trades[0]


def cancelled(ib):
    return [order.orderId for order in ib.cancelled]


def settled():
    """Long enough for the watcher to have judged, when nothing should happen."""
    time.sleep(0.2)


def next_notice(ws):
    while (message := ws.receive_json())["type"] != "entry_cancelled":
        assert message["type"] != "order_rejected", message
    return message


@pytest.mark.parametrize(
    ("drawn", "at", "reason"),
    [
        (LONG, 96.0, "stop"),
        (LONG, 104.0, "target"),
        (SHORT, 104.5, "stop"),
        (SHORT, 96.0, "target"),
    ],
)
def test_it_is_cancelled_when_the_price_reaches_its_stop_or_target(client, ib, drawn, at, reason):
    assert place(client, **drawn).status_code == 200
    watched(ib)

    with client.websocket_connect("/ws") as ws:
        price(client, ib, at)
        notice = next_notice(ws)

    assert cancelled(ib) == [entry(ib).order.orderId]
    assert (notice["symbol"], notice["reason"]) == ("SPY", reason)
    assert f"reached its {reason}" in notice["text"]


@pytest.mark.parametrize("at", [96.01, 97.0, 103.99])
def test_it_stays_while_the_price_is_between_them(client, ib, at):
    assert place(client).status_code == 200
    watched(ib)

    price(client, ib, at)
    settled()

    assert ib.cancelled == []


def test_the_line_is_held_only_while_an_entry_waits(client, ib):
    settled()
    assert "SPY" not in ib.market_data

    assert place(client).status_code == 200
    watched(ib)
    entry(ib).orderStatus.status = "Cancelled"  # it expired

    wait_for(lambda: "SPY" not in ib.market_data)
    assert ib.leaked_lines() == {}


def test_a_dragged_leg_counts_at_its_new_price(client, ib):
    assert place(client).status_code == 200
    watched(ib)
    ib.my_trades[1].order.auxPrice = 97.0  # the stop, dragged up

    price(client, ib, 96.9)

    wait_for(lambda: ib.cancelled)


@pytest.mark.parametrize("filled", [1, 9])
def test_an_entry_partly_filled_is_never_cancelled(client, ib, filled):
    assert place(client).status_code == 200
    watched(ib)
    entry(ib).orderStatus.filled = filled

    price(client, ib, 95.0)
    client.portal.call(ib.set_daily_pnl, -10000.0)
    settled()

    assert ib.cancelled == []


def test_one_that_fills_while_being_cancelled_is_no_error(client, ib):
    assert place(client).status_code == 200
    watched(ib)
    ib.ignores_cancels = True
    order_id = entry(ib).order.orderId

    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        price(client, ib, 95.0)
        wait_for(lambda: ib.cancelled)
        entry(ib).orderStatus.status = "Filled"
        entry(ib).orderStatus.filled = 10
        client.portal.call(
            ib.errorEvent.emit,
            order_id, 10148, "OrderId that needs to be cancelled cannot be cancelled", SPY,
        )  # fmt: skip
        client.portal.call(ib.errorEvent.emit, order_id, 201, "marker", SPY)
        while (message := ws.receive_json())["type"] != "order_rejected":
            assert message["type"] != "entry_cancelled"

    assert message["message"] == "marker"
    assert len(ib.cancelled) == 1


def test_an_entry_that_expires_isn_t_shown_as_a_rejection(client, ib):
    assert place(client).status_code == 200
    order_id = entry(ib).order.orderId

    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        entry(ib).orderStatus.status = "Cancelled"
        client.portal.call(ib.errorEvent.emit, order_id, 202, "Order Canceled - reason:", SPY)
        client.portal.call(ib.errorEvent.emit, order_id, 201, "marker", SPY)
        while (message := ws.receive_json())["type"] not in ("order_rejected", "entry_cancelled"):
            pass

    assert message["message"] == "marker"


# --- The Daily Loss Limit -------------------------------------------------------


def test_the_daily_loss_limit_cancels_every_waiting_entry_and_no_protection(client, ib):
    assert place(client).status_code == 200
    assert place(client, drawing="0f0e9d8c-7b6a-4958-8776-655443322110").status_code == 200
    stop = ib.rest(SPY, StopOrder("SELL", 100, 94.0, tif="GTC"))
    target = ib.rest(SPY, LimitOrder("SELL", 100, 120.0, tif="GTC"))
    entries = [t for t in ib.my_trades if t.order.orderRef.startswith("tk:entry:")]

    with client.websocket_connect("/ws") as ws:
        client.portal.call(ib.set_daily_pnl, -5000.0)
        notices = [next_notice(ws), next_notice(ws)]

    assert sorted(cancelled(ib)) == sorted(t.order.orderId for t in entries)
    assert not stop.isDone() and not target.isDone()
    assert {n["reason"] for n in notices} == {"daily_loss"}
    assert "Daily Loss Limit" in notices[0]["text"]


def test_short_of_the_limit_it_stays(client, ib):
    assert place(client).status_code == 200
    watched(ib)

    client.portal.call(ib.set_daily_pnl, -4999.0)
    settled()

    assert ib.cancelled == []


# --- After a restart or a reconnection -------------------------------------------


def waiting_at_ib(ib, client_id=11, account=None):
    """An entry and its legs as IB lists them after a restart."""
    ib.client_id = client_id
    parent = LimitOrder("BUY", 10, 98.0, orderRef="tk:entry:abc", tif="DAY", account=account or "")
    ib.rest(SPY, parent)
    ib.rest(SPY, StopOrder("SELL", 10, 96.0, parentId=parent.orderId, tif="GTC"))
    ib.rest(SPY, LimitOrder("SELL", 10, 104.0, parentId=parent.orderId, tif="GTC"))
    return parent


def test_after_a_restart_it_goes_on_by_the_price_then(serve, ports, ib):
    paper_account(ib, "100000", "100000")
    parent = waiting_at_ib(ib)

    with serve(ports.listen(), **TRADING) as client:
        watched(ib)
        price(client, ib, 95.0)

        wait_for(lambda: cancelled(ib) == [parent.orderId])


def test_after_a_reconnection_it_goes_on(client, ib):
    assert place(client).status_code == 200
    watched(ib)

    client.portal.call(ib.drop)
    wait_for(lambda: "SPY" in ib.market_data)
    price(client, ib, 95.0)

    wait_for(lambda: ib.cancelled)


@pytest.mark.parametrize("other", ["client", "account", "no mark"])
def test_only_the_app_s_own_entries_of_the_connected_account(serve, ports, ib, other):
    paper_account(ib, "100000", "100000")
    parent = waiting_at_ib(ib, account="DU999999" if other == "account" else None)
    if other == "client":
        parent.clientId = 99
    if other == "no mark":
        parent.orderRef = "tk:open"

    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        settled()

        assert "SPY" not in ib.market_data
        assert ib.cancelled == []


# --- Options and futures ---------------------------------------------------------


@pytest.mark.parametrize(
    ("drawn", "at", "reason"),
    [(CALL, 395.5, "stop"), (CALL, 402.0, "target"), (PUT, 400.5, "stop"), (PUT, 394.0, "target")],
)
def test_an_option_is_cancelled_at_its_underlying_s_stop_or_target(serve, ports, ib, drawn, at, reason):
    with serve(ports.listen(), **OPTION_TRADING) as client:
        ready(ib, client)
        assert place_option(client, drawn).status_code == 200
        watched(ib, "TSLA")

        with client.websocket_connect("/ws") as ws:
            price(client, ib, at, "TSLA")
            notice = next_notice(ws)

    assert cancelled(ib) == [entry(ib).order.orderId]
    assert (notice["symbol"], notice["reason"]) == ("TSLA", reason)


def test_a_future_is_cancelled_by_its_month_s_price(trading, ib):
    drawn = {"symbol": "MNQ1!", "entry_price": 24950.0, "stop_price": 24900.0, "take_profit_price": 25100.0}
    with trading() as client:
        assert place(client, quantity=1, **drawn).status_code == 200
        month = entry(ib).contract.localSymbol
        watched(ib, month)

        price(client, ib, 24900.0, month)

        wait_for(lambda: ib.cancelled)


# --- What isn't a cancel, nor a price --------------------------------------------


def test_a_cancel_ib_refuses_isn_t_told_as_made(client, ib):
    assert place(client).status_code == 200
    watched(ib)
    ib.ignores_cancels = True
    order_id = entry(ib).order.orderId

    def refused():  # as ib_async does with any error of a live order
        entry(ib).orderStatus.status = "Cancelled"
        ib.errorEvent.emit(order_id, 10148, "cannot be cancelled, state: Filled", SPY)

    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        price(client, ib, 95.0)
        wait_for(lambda: ib.cancelled)
        client.portal.call(refused)
        settled()
        client.portal.call(ib.errorEvent.emit, order_id, 201, "marker", SPY)
        while (message := ws.receive_json())["type"] != "order_rejected":
            assert message["type"] != "entry_cancelled"


def test_an_old_last_outside_the_quote_cancels_nothing(client, ib):
    assert place(client).status_code == 200
    watched(ib)

    # The line's first ticks: a previous session's last, then the quote
    client.portal.call(lambda: ib.tick("SPY", last=95.0))
    settled()
    client.portal.call(lambda: ib.tick("SPY", bid=99.9, ask=100.0))
    settled()

    assert ib.cancelled == []
