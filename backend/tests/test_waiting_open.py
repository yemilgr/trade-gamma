"""An Open of shares or of an index future that waits at a drawn entry (spec 75,
ticket 02, ADR 0036), through the API."""

from datetime import datetime

import pytest
from conftest import make_trade
from ib_async import LimitOrder, Stock, StopOrder
from test_futures_open import quote, trading  # noqa: F401 - `trading` is a fixture
from test_orders import SPY, TRADING, account_of, paper_account, wait_for, with_trading

from src.models import ET

DRAWING = "8b2f9a34-5a3e-4f5e-9d1c-2a7b6e1f0c11"
OTHER = "0f0e9d8c-7b6a-4958-8776-655443322110"
REF = f"tk:entry:{DRAWING}"

# SPY at 99.90 / 100.00
LONG = {"side": "long", "entry_price": 98.0, "stop_price": 96.0, "take_profit_price": 104.0}
SHORT = {"side": "short", "entry_price": 102.0, "stop_price": 104.0, "take_profit_price": 96.0}


@pytest.fixture
def client(serve, ports, ib):
    paper_account(ib, "100000", "100000")
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        yield client


def body_of(drawing=DRAWING, **body):
    return {"symbol": "SPY", "drawing_id": drawing, "quantity": 10, **LONG, **body}


def preview(client, **body):
    return client.post("/api/orders/preview", json=body_of(**body))


def place(client, drawing=DRAWING, **body):
    """The Open sent as previewed, its side the one the preview gave."""
    seen = preview(client, drawing=drawing, **body)
    if seen.status_code != 200:
        return seen
    asked = body_of(drawing, **body)
    asked.setdefault("entry_side", seen.json()["entry_side"])
    return client.post("/api/orders", json=asked)


def refusal(response) -> str:
    assert response.status_code == 409, response.text
    return response.json()["error"]


def orders(ib):
    return [order for _, order in ib.placed]


# --- The order ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("drawn", "entry", "order_type", "side"),
    [
        # Long: a LMT with the price at the entry or over it, else a STP
        (LONG, 98.0, "LMT", "below"),
        (LONG, 100.0, "LMT", "below"),
        (LONG, 101.0, "STP", "above"),
        # Short, the other way round: the price is the bid, 99.90
        (SHORT, 102.0, "LMT", "above"),
        (SHORT, 99.9, "LMT", "above"),
        (SHORT, 99.0, "STP", "below"),
    ],
)
def test_the_entry_is_a_limit_or_a_stop_by_the_side_of_the_price(
    client, ib, drawn, entry, order_type, side
):
    body = drawn | {"entry_price": entry}

    response = place(client, **body)

    assert response.status_code == 200, response.text
    assert (response.json()["order_type"], response.json()["entry_side"]) == (order_type, side)
    parent, stop, target = orders(ib)
    at = parent.lmtPrice if order_type == "LMT" else parent.auxPrice
    assert (parent.orderType, at, parent.totalQuantity) == (order_type, entry, 10)
    assert parent.action == ("BUY" if body["side"] == "long" else "SELL")
    assert (stop.orderType, stop.auxPrice) == ("STP", body["stop_price"])
    assert (target.orderType, target.lmtPrice) == ("LMT", body["take_profit_price"])
    assert {stop.parentId, target.parentId} == {parent.orderId}


def test_the_entry_is_a_day_order_and_what_protects_it_gtc(client, ib):
    assert place(client).status_code == 200

    assert [o.tif for o in orders(ib)] == ["DAY", "GTC", "GTC"]
    assert [o.transmit for o in orders(ib)] == [False, False, True]
    assert orders(ib)[0].orderRef == REF


def test_the_preview_sends_nothing_and_says_the_price_now(client, ib):
    told = preview(client).json()

    assert (told["entry"], told["entry_price"], told["price"]) == (98.0, 98.0, 100.0)
    assert told["drawing_id"] == DRAWING
    assert ib.placed == []


def test_the_drawn_prices_are_put_on_the_tick(client, ib):
    assert place(client, entry_price=98.004, stop_price=96.001).status_code == 200

    assert orders(ib)[0].lmtPrice == 98.0
    assert orders(ib)[1].auxPrice == 96.0


# --- Sizing ---------------------------------------------------------------------


def test_the_risk_and_the_loss_are_worked_out_from_the_drawn_entry(serve, ports, ib):
    paper_account(ib, "100000", "100000")
    with serve(ports.listen(), **TRADING, order_risk_percent=0.1) as client:
        with_trading(ib, client)

        told = preview(client, quantity=None).json()

    # $100 of Risk over the $2 between the drawn entry and stop, not the $4 from the ask
    assert (told["quantity"], told["sized_by"], told["loss_at_stop"]) == (50, "risk", 100.0)
    assert told["cost"] == 4900.0


def test_the_budget_buys_at_the_drawn_entry(client):
    # 10 % of $100,000 over $98
    assert preview(client, quantity=None).json()["quantity"] == 102


def test_the_settings_order_type_stop_and_take_profit_don_t_count(serve, ports, ib):
    paper_account(ib, "100000", "100000")
    with serve(
        ports.listen(), **TRADING, order_type="MKT", order_tp_r=3.0, order_risk_percent=None
    ) as client:
        with_trading(ib, client)

        told = place(client).json()

    assert (told["order_type"], told["stop_loss"], told["take_profit"]) == ("LMT", 96.0, 104.0)
    assert told["stop_loss_percent"] is None
    assert told["take_profit_multiple"] is None


# --- Refusals -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "words"),
    [
        ({"stop_price": None}, "a stop and a target"),
        ({"take_profit_price": None}, "a stop and a target"),
        ({"drawing_id": None}, "drawing"),
        ({"stop_price": 99.0}, "below the entry"),
        ({"take_profit_price": 97.0}, "above the entry"),
        ({"entry_price": -1.0}, "positive"),
        # The price, 100.00, is past the drawn target, then past the drawn stop
        ({"entry_price": 98.0, "take_profit_price": 99.0}, "past the target"),
        ({"entry_price": 103.0, "stop_price": 101.0}, "past the stop"),
    ],
)
def test_an_entry_that_can_t_wait_is_refused(client, ib, body, words):
    assert words in refusal(client.post("/api/orders/preview", json=body_of(**body)))
    assert ib.placed == []


def test_it_is_refused_if_the_price_crossed_the_entry_since_the_preview(client, ib):
    seen = preview(client, entry_price=99.5).json()
    assert seen["entry_side"] == "below"
    ib.snapshot_data["SPY"] = {"bid": 99.0, "ask": 99.1, "last": 99.05}

    response = client.post(
        "/api/orders", json=body_of(entry_price=99.5, entry_side=seen["entry_side"])
    )

    assert "crossed the entry" in refusal(response)
    assert ib.placed == []


def test_it_isn_t_sent_without_the_side_the_preview_gave(client, ib):
    assert "preview" in refusal(client.post("/api/orders", json=body_of()))
    assert ib.placed == []


def test_without_an_entry_price_the_open_is_as_before(client, ib):
    response = client.post("/api/orders", json={"symbol": "SPY", "side": "long", "quantity": 1})

    assert response.status_code == 200, response.text
    assert [o.tif for o in orders(ib)] == ["GTC"] * 3
    assert orders(ib)[0].orderRef == "tk:open"
    assert "entry_side" not in response.json()


# --- Sessions -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("at", "entry", "order_type"), [((8, 0), 98.0, "LMT"), ((17, 0), 101.0, "STP LMT")]
)
def test_shares_work_outside_regular_hours(serve, ports, ib, clock, at, entry, order_type):
    clock.at = datetime(2026, 10, 22, *at, tzinfo=ET)
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    ib.trading_hours["SPY"] = "20261022:0400-20261022:2000"
    paper_account(ib, "100000", "100000")
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)

        response = place(client, entry_price=entry)

    assert response.status_code == 200, response.text
    parent, stop, target = orders(ib)
    assert (parent.orderType, stop.orderType, target.orderType) == (order_type, "STP LMT", "LMT")
    assert all(o.outsideRth for o in orders(ib))
    assert [o.tif for o in orders(ib)] == ["DAY", "GTC", "GTC"]


def test_a_future_waits_as_shares_do_and_is_refused_while_closed(trading, ib, clock):
    drawn = {"symbol": "MNQ1!", "entry_price": 24950.0, "stop_price": 24900.0, "take_profit_price": 25100.0}
    with trading(order_type="MKT") as client:
        response = place(client, quantity=1, **drawn)
        assert response.status_code == 200, response.text
        parent, stop, _ = orders(ib)
        assert (parent.orderType, parent.lmtPrice, parent.tif, parent.orderRef) == (
            "LMT", 24950.0, "DAY", REF,
        )  # fmt: skip
        assert (stop.orderType, stop.tif, stop.outsideRth) == ("STP", "GTC", True)

        clock.at = datetime(2026, 10, 24, 12, 0, tzinfo=ET)  # a Saturday
        client.portal.call(ib.set_daily_pnl, 0.0)
        quote(ib)
        assert "is closed" in refusal(place(client, drawing=OTHER, quantity=1, **drawn))


def test_a_future_s_margin_and_loss_are_of_the_drawn_entry(trading, ib):
    ib.margins["MNQ"] = (2000.0, 0.62)
    drawn = {"symbol": "MNQ1!", "entry_price": 24950.0, "stop_price": 24900.0, "take_profit_price": 25100.0}
    with trading() as client:
        told = preview(client, quantity=2, **drawn).json()

    # 50 points at $2
    assert (told["entry"], told["loss_at_stop"], told["margin"]) == (24950.0, 200.0, 4000.0)


# --- A second one, and the other way --------------------------------------------


def test_the_drawing_s_entry_waits_only_once(client, ib):
    assert place(client).status_code == 200
    sent = len(ib.placed)

    assert "already waiting" in refusal(place(client))
    assert len(ib.placed) == sent
    # Another drawing's, the same way, is fine
    assert place(client, drawing=OTHER).status_code == 200


def test_fills_still_mark_it_as_an_open(client, ib):
    from src.orders import opens

    assert opens(REF) and opens("tk:open")
    assert not opens("tk:close") and not opens(None)


@pytest.mark.parametrize(
    "open_",
    [
        {"side": "short", "stop_price": 104.0, "quantity": 1},  # the dialog's and the shortcuts'
        {"drawing_id": OTHER, **SHORT, "entry_side": "above", "quantity": 1},
        {"option": "put", "quantity": 1},
    ],
)
def test_a_waiting_entry_counts_as_its_holding_the_other_way(client, ib, open_):
    assert place(client).status_code == 200
    sent = len(ib.placed)

    error = refusal(client.post("/api/orders", json={"symbol": "SPY", **open_}))

    assert "an entry to go long 10 is waiting" in error
    assert len(ib.placed) == sent


def test_a_waiting_entry_of_a_future_counts_too(trading, ib):
    drawn = {"symbol": "MNQ1!", "entry_price": 24950.0, "stop_price": 24900.0, "take_profit_price": 25100.0}
    with trading() as client:
        assert place(client, quantity=1, **drawn).status_code == 200

        error = refusal(client.post("/api/orders", json={"symbol": "MNQ1!", "side": "short", "quantity": 1, "stop_price": 25100.0}))

    assert "an entry to go long 1 is waiting" in error


def test_an_order_of_another_kind_doesn_t_count(client, ib):
    resting = LimitOrder("BUY", 5, 90.0)
    resting.orderRef = "tk:open"
    ib.rest(SPY, resting)

    response = client.post("/api/orders/preview", json={"symbol": "SPY", "side": "short", "stop_price": 104.0})

    assert response.status_code == 200, response.text


# --- The account ----------------------------------------------------------------


def test_the_account_s_rows_say_which_drawing_waits(client, ib):
    assert place(client).status_code == 200
    ib.open_orders = list(ib.my_trades)
    client.portal.call(ib.orderStatusEvent.emit, ib.my_trades[0])

    rows = lambda: {row["type"] + row["side"]: row for row in account_of(client)["orders"]}  # noqa: E731
    wait_for(lambda: "LMTBUY" in rows())

    assert rows()["LMTBUY"]["drawing_id"] == DRAWING
    assert rows()["STPSELL"]["drawing_id"] is None


# --- Closing a holding beside a waiting entry -----------------------------------

STAYS = "The waiting entry to buy 10 SPY stays"


def held_with_stop(ib, client, quantity=100):
    """Shares held with their stop, and a waiting entry adding to them."""
    assert place(client).status_code == 200
    entry, *legs = ib.my_trades
    spy = entry.contract
    ib.set_holding(spy, quantity, market_price=100.0, average_cost=95.0)
    stop = ib.rest(spy, StopOrder("SELL", quantity, 94.0, tif="GTC"))
    return stop, entry, legs


def close(client, ib, quantity=100, **body):
    con_id = ib.my_trades[0].contract.conId
    response = client.post(f"/api/close/{con_id}", json={"quantity": quantity, **body})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("body", [{}, {"half": True}])
def test_a_close_leaves_a_waiting_entry_and_says_so(client, ib, body):
    stop, entry, legs = held_with_stop(ib, client)

    done = close(client, ib, **body)

    assert done["notice"] == STAYS
    assert not any(trade.isDone() for trade in (entry, *legs))
    assert [o.orderId for o in ib.cancelled] == ([] if body else [stop.order.orderId])
    assert [o.totalQuantity for o in (entry.order, *(leg.order for leg in legs))] == [10, 10, 10]


def test_one_partly_filled_is_cancelled_with_the_holding(client, ib):
    stop, entry, legs = held_with_stop(ib, client)
    entry.orderStatus.filled = 4

    done = close(client, ib)

    assert done.get("notice") is None
    assert all(trade.isDone() for trade in (stop, entry, *legs))


def test_a_close_with_no_waiting_entry_has_no_notice(client, ib):
    ib.set_holding(SPY, 100, market_price=100.0, average_cost=95.0)

    response = client.post(f"/api/close/{SPY.conId}", json={"quantity": 100})

    assert response.json().get("notice") is None
