"""Every fill of the account reaches the page as one notice per order."""

import sqlite3
import time
from contextlib import closing
from datetime import UTC, datetime, timedelta

import pytest
from conftest import NOW, make_fill
from ib_async import BarData, Option, Order, Stock, decoder

from src.ib_conn import parse_execution_time
from src.protective import underlying_stop_order
from src.store import Store

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("QQQ", "20261106", 670, "C", "SMART", "100", "USD", conId=928276543)


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


def fill(api, ib, contract, order_id=41, perm_id=0, **kwargs):
    trade = ib.rest(contract, Order(action="BUY", totalQuantity=10, orderType="MKT", orderId=order_id, permId=perm_id))
    api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(contract, **kwargs))


def next_fill(ws):
    while (message := ws.receive_json())["type"] != "order_filled":
        pass
    return message


def test_a_fill_reaches_the_page(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill(api, ib, SPY, shares=10, price=598.5)

        notice = next_fill(ws)

    assert notice["symbol"] == "SPY"
    assert notice["action"] == "BUY"
    assert notice["shares"] == 10
    assert notice["price"] == 598.5
    assert notice["order_id"] == 41


def test_a_sell_of_an_option_says_its_contract(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill(api, ib, CALL, side="SLD", shares=1, price=1.73)

        notice = next_fill(ws)

    assert notice["action"] == "SELL"
    assert (notice["sec_type"], notice["expiry"], notice["strike"], notice["right"]) == (
        "OPT",
        "20261106",
        670,
        "C",
    )


def test_partial_fills_of_one_order_are_one_notice(api, ib):
    trade = ib.rest(SPY, Order(action="BUY", totalQuantity=10, orderType="MKT", orderId=7, permId=700))
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        pieces = [make_fill(SPY, shares=4, price=10.0), make_fill(SPY, shares=6, price=11.0)]
        # Together, as IB's pieces of one order come
        api.portal.call(lambda: [ib.execDetailsEvent.emit(trade, piece) for piece in pieces])

        notice = next_fill(ws)

    assert notice["shares"] == 10
    assert notice["price"] == pytest.approx(10.6)


def test_a_replayed_old_or_foreign_fill_is_not_told(api, ib):
    trade = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="MKT", orderId=8))
    seen = make_fill(SPY, exec_id="x.1")
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, account="DU999"))
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, time=NOW - timedelta(hours=3)))
        api.portal.call(ib.execDetailsEvent.emit, trade, seen)
        api.portal.call(ib.execDetailsEvent.emit, trade, seen)
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, shares=3, exec_id="x.2"))

        first = next_fill(ws)
        second = next_fill(ws)

    assert first["shares"] == 1
    assert second["shares"] == 3


def next_mark(ws):
    while (message := ws.receive_json())["type"] != "fill_mark":
        pass
    return message["mark"]


def test_a_fill_is_marked_for_the_chart(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill(api, ib, SPY, side="SLD", shares=4, price=598.5, perm_id=900)

        mark = next_mark(ws)

    assert mark["action"] == "SELL"
    assert (mark["symbol"], mark["con_id"], mark["shares"], mark["price"]) == ("SPY", 756733, 4, 598.5)
    assert mark["time"] == int(NOW.timestamp())
    assert api.get("/api/fill-marks").json()["marks"] == [mark]


def test_the_pieces_of_one_order_are_one_mark_that_grows(api, ib):
    trade = ib.rest(SPY, Order(action="BUY", totalQuantity=10, orderType="MKT", orderId=7, permId=700))
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, shares=4, price=10.0))
        assert next_mark(ws)["shares"] == 4
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, shares=6, price=11.0))
        grown = next_mark(ws)

    assert grown["shares"] == 10
    assert grown["price"] == pytest.approx(10.6)
    assert api.get("/api/fill-marks").json()["marks"] == [grown]


def test_a_replayed_fill_is_marked_once_and_an_old_session_or_foreign_account_not_at_all(api, ib):
    trade = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="MKT", orderId=8, permId=800))
    seen = make_fill(SPY, exec_id="x.1")
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, account="DU999"))
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, time=NOW - timedelta(days=1)))
        api.portal.call(ib.execDetailsEvent.emit, trade, seen)
        api.portal.call(ib.execDetailsEvent.emit, trade, seen)
        next_mark(ws)

    assert [m["shares"] for m in api.get("/api/fill-marks").json()["marks"]] == [1]


def wait_for(condition, timeout=2.0):
    end = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < end, "timed out"
        time.sleep(0.01)


def marks(api):
    return api.get("/api/fill-marks").json()["marks"]


def test_an_earlier_sessions_fill_is_marked_while_its_contract_is_held_and_dropped_once_closed(api, ib):
    api.portal.call(lambda: ib.set_holding(SPY, 10, market_price=600, average_cost=598))
    wait_for(lambda: (r := api.get("/api/account")).status_code == 200 and r.json()["positions"])
    yesterday = NOW - timedelta(days=1)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill(api, ib, SPY, shares=10, price=598.5, perm_id=900, time=yesterday)
        mark = next_mark(ws)
        assert mark["time"] == int(yesterday.timestamp())
        assert marks(api) == [mark]

        api.portal.call(lambda: ib.set_holding(SPY, 0))
        wait_for(lambda: marks(api) == [])


def test_nothing_is_dropped_while_the_holdings_are_unknown(api, ib):
    api.portal.call(lambda: ib.set_holding(SPY, 10, market_price=600, average_cost=598))
    wait_for(lambda: (r := api.get("/api/account")).status_code == 200 and r.json()["positions"])
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill(api, ib, SPY, shares=10, perm_id=900, time=NOW - timedelta(days=1))
        next_mark(ws)
        api.portal.call(ib.drop)
        time.sleep(0.2)

    assert len(marks(api)) == 1


def test_a_mark_says_whether_its_order_opens_a_position(api, ib):
    opening = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="MKT", orderId=9, permId=901, orderRef="tk:open"))
    closing = ib.rest(SPY, Order(action="SELL", totalQuantity=1, orderType="MKT", orderId=10, permId=902))
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, opening, make_fill(SPY, exec_id="o.1"))
        assert next_mark(ws)["opens"] is True
        api.portal.call(ib.execDetailsEvent.emit, closing, make_fill(SPY, exec_id="c.1", side="SLD"))
        assert next_mark(ws)["opens"] is False


# What TWS or another client filled, or what happened with the backend off, only
# comes as an answer to reqExecutions: ib_async keeps it and emits no event


def test_a_fill_ib_only_answers_with_is_marked_with_no_popup(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        ib.kept_fills = [make_fill(SPY, shares=10, price=598.5, exec_id="r.1", time=NOW - timedelta(hours=1))]

        seen = []
        while not seen or seen[-1]["type"] != "fill_mark":
            seen.append(ws.receive_json())

    assert not [m for m in seen if m["type"] == "order_filled"]
    assert marks(api) == [seen[-1]["mark"]]
    assert (seen[-1]["mark"]["action"], seen[-1]["mark"]["shares"]) == ("BUY", 10)


def test_an_answered_fill_is_kept_once_and_a_foreign_accounts_not_at_all(api, ib):
    trade = ib.rest(SPY, Order(action="BUY", totalQuantity=3, orderType="MKT", orderId=8, permId=800))
    live = make_fill(SPY, shares=1, exec_id="r.1")
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, trade, live)
        next_mark(ws)
        ib.kept_fills = [live, make_fill(SPY, account="DU999"), make_fill(SPY, shares=2, exec_id="r.2")]
        next_mark(ws)
    time.sleep(0.2)

    assert sum(m["shares"] for m in marks(api)) == 3


def test_an_answered_fill_of_an_open_says_it_opens(api, ib):
    opening = make_fill(SPY, exec_id="r.1")
    opening.execution.orderRef = "tk:open"
    ib.kept_fills = [opening]

    wait_for(lambda: marks(api))

    assert marks(api)[0]["opens"] is True


def test_an_earlier_days_answered_fill_is_marked_once_its_contract_is_held(api, ib):
    ib.kept_fills = [make_fill(SPY, shares=10, exec_id="r.1", time=NOW - timedelta(days=1))]
    time.sleep(0.2)
    assert marks(api) == []

    api.portal.call(lambda: ib.set_holding(SPY, 10, market_price=600, average_cost=598))

    wait_for(lambda: marks(api))


def trade_at(seconds_before, price):
    return BarData(date=NOW - timedelta(seconds=seconds_before), close=price)


def open_call(ib, order_id=9, perm_id=901, ref="tk:open"):
    order = Order(action="BUY", totalQuantity=2, orderType="MKT", orderId=order_id, permId=perm_id, orderRef=ref)
    return ib.rest(CALL, order)


def second_requests(ib):
    return [r for r in ib.historical_requests if r.barSizeSetting == "1 secs"]


def test_a_mark_is_timed_when_ib_executed_it_not_when_it_arrived(api, ib):
    late = make_fill(SPY, time=NOW)
    late.execution.time = NOW - timedelta(seconds=7)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, open_call(ib), late)

        assert next_mark(ws)["time"] == int(NOW.timestamp()) - 7


def test_an_options_open_says_what_the_underlying_was_worth_in_that_second(api, ib):
    ib.session_bars = [trade_at(30, 668.0), trade_at(3, 669.25), trade_at(-1, 671.0)]
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        trade = open_call(ib)
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(CALL, exec_id="o.1"))
        assert next_mark(ws)["underlying"] == 669.25
        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(CALL, exec_id="o.2"))
        assert next_mark(ws)["underlying"] == 669.25

    assert {r.contract.symbol for r in second_requests(ib)} == {"QQQ"}


def test_a_mark_says_which_drawing_its_order_was_entered_from(api, ib):
    drawing = "0b8f7a52-6d0e-4c55-9a35-0d6a3c1f2e11"
    drawn = open_call(ib, ref=f"tk:entry:{drawing}")
    plain = open_call(ib, order_id=10, perm_id=902)
    closing = open_call(ib, order_id=11, perm_id=903, ref="")
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, drawn, make_fill(CALL, exec_id="d.1"))
        mark = next_mark(ws)
        assert (mark["opens"], mark["drawing_id"]) == (True, drawing)
        assert marks(api) == [mark]
        api.portal.call(ib.execDetailsEvent.emit, plain, make_fill(CALL, exec_id="p.1"))
        mark = next_mark(ws)
        assert (mark["opens"], mark["drawing_id"]) == (True, None)
        api.portal.call(ib.execDetailsEvent.emit, closing, make_fill(CALL, exec_id="c.1", side="SLD"))
        mark = next_mark(ws)
        assert (mark["opens"], mark["drawing_id"]) == (False, None)


QQQ = Stock("QQQ", "SMART", "USD", conId=320227571)
PUT = Option("QQQ", "20261106", 660, "P", "SMART", "100", "USD", conId=928276544)


def leg(ib, entry, stop, target=None, contract=CALL):
    """The order that waits for the underlying, hung from an Open."""
    order = underlying_stop_order("SELL", 2, stop, QQQ, contract.right == "P", target)
    order.parentId = entry.order.orderId
    return ib.rest(contract, order, "PreSubmitted")


def levels(mark):
    return mark["underlying_stop"], mark["underlying_target"]


@pytest.mark.parametrize(
    ("contract", "stop", "target"), [(CALL, 665.0, 680.0), (PUT, 675.0, 655.0), (CALL, 665.0, None)]
)
def test_an_options_open_says_the_levels_of_the_underlying_it_was_sent_with(api, ib, contract, stop, target):
    entry = open_call(ib)
    leg(ib, entry, stop, target, contract)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, entry, make_fill(contract, exec_id="l.1"))
        mark = next_mark(ws)

    assert levels(mark) == (stop, target)
    assert marks(api) == [mark]


def test_the_levels_are_those_of_the_first_piece(api, ib):
    entry = open_call(ib)
    child = leg(ib, entry, 665.0)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, entry, make_fill(CALL, exec_id="l.1"))
        next_mark(ws)
        child.order = underlying_stop_order("SELL", 2, 668.0, QQQ, False, 690.0)
        child.order.parentId, child.order.clientId = entry.order.orderId, entry.order.clientId
        api.portal.call(ib.execDetailsEvent.emit, entry, make_fill(CALL, exec_id="l.2"))

        # Not the first's stop with the second's target
        assert levels(next_mark(ws)) == (665.0, None)


def test_a_stop_on_the_premium_or_of_another_client_gives_no_levels(api, ib):
    entry = open_call(ib)
    premium = Order(action="SELL", totalQuantity=2, orderType="STP", auxPrice=0.8, parentId=entry.order.orderId)
    ib.rest(CALL, premium)
    leg(ib, entry, 665.0, 680.0).order.clientId = 99
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, entry, make_fill(CALL, exec_id="l.1"))

        assert levels(next_mark(ws)) == (None, None)


def test_an_answered_fill_of_an_option_has_its_levels_too(api, ib):
    entry = open_call(ib)
    leg(ib, entry, 665.0, 680.0)
    late = make_fill(CALL, exec_id="r.9")
    late.execution.orderRef = "tk:open"
    late.execution.orderId, late.execution.clientId = entry.order.orderId, entry.order.clientId
    ib.kept_fills = [late]

    wait_for(lambda: marks(api))

    assert levels(marks(api)[0]) == (665.0, 680.0)


async def test_a_database_from_before_the_levels_keeps_its_fills(tmp_path):
    path = tmp_path / "old.sqlite"
    row = {
        "exec_id": "a", "order_key": "9", "time": int(NOW.timestamp()), "con_id": 1, "symbol": "QQQ",
        "sec_type": "OPT", "expiry": "20261106", "strike": 670, "right": "C", "action": "BUY",
        "shares": 1, "price": 1.5, "order_ref": "tk:open", "underlying_price": 669.0,
    }  # fmt: skip
    await Store(path).save_fill(NOW.date(), row)
    with closing(sqlite3.connect(path)) as db, db:
        for column in ("underlying_target", "underlying_stop"):
            db.execute(f"ALTER TABLE fill DROP COLUMN {column}")

    store = Store(path)
    [old] = await store.fill_marks(NOW.date())
    assert (old["underlying"], *levels(old)) == (669.0, None, None)

    await store.save_fill(
        NOW.date(), row | {"exec_id": "b", "order_key": "10", "underlying_stop": 665.0, "underlying_target": 680.0}
    )
    assert levels((await store.fill_marks(NOW.date(), "10"))[0]) == (665.0, 680.0)


def test_without_the_price_the_mark_goes_without_it(api, ib):
    ib.history_error = ConnectionError("no data")
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.execDetailsEvent.emit, open_call(ib), make_fill(CALL))

        assert next_mark(ws)["underlying"] is None


def test_shares_and_closes_ask_for_no_price(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill(api, ib, SPY, perm_id=900)
        next_mark(ws)
        api.portal.call(ib.execDetailsEvent.emit, open_call(ib, ref=""), make_fill(CALL, side="SLD"))
        next_mark(ws)

    assert second_requests(ib) == []


@pytest.fixture
def madrid(monkeypatch):
    monkeypatch.setenv("TZ", "Europe/Madrid")
    time.tzset()
    yield
    monkeypatch.undo()
    time.tzset()


@pytest.mark.parametrize("text", ["20261211-15:13:58", "20261211 10:13:58 US/Eastern", "20261211  16:13:58"])
def test_an_execution_time_is_the_instant_tws_means(madrid, text):
    # UTC with a dash, a named zone, and with neither the computer's own
    assert decoder.parseIBDatetime is parse_execution_time
    assert parse_execution_time(text).astimezone(UTC) == datetime(2026, 12, 11, 15, 13, 58, tzinfo=UTC)
