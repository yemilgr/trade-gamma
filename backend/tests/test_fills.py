"""Every fill of the account reaches the page as one notice per order."""

from datetime import timedelta

import pytest
from conftest import NOW, make_fill
from ib_async import Option, Order, Stock

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("QQQ", "20261106", 670, "C", "SMART", "100", "USD", conId=928276543)
PORT = 7497


@pytest.fixture
def api(serve, ib):
    ib.accounts = ["DU815011"]
    with serve(PORT) as client:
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
