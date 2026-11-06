"""IB's later rejections of orders this app sent reach the page (spec 25, ticket 07)."""

import pytest
from ib_async import Order, Stock

SPY = Stock("SPY", "SMART", "USD", conId=756733)
PORT = 7497


@pytest.fixture
def api(serve, ib):
    ib.accounts = ["DU815011"]
    with serve(PORT) as client:
        yield client


def ours(ib, order_id: int = 41):
    return ib.rest(SPY, Order(action="BUY", totalQuantity=2, orderType="LMT", orderId=order_id))


def emit(client, ib, req_id: int, code: int, text: str):
    client.portal.call(ib.errorEvent.emit, req_id, code, text, SPY)


def next_notice(ws):
    while (message := ws.receive_json())["type"] != "order_rejected":
        pass
    return message


def test_an_error_for_an_order_this_app_sent_reaches_the_page(api, ib):
    ours(ib)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        emit(api, ib, 41, 201, "Order rejected - reason: Insufficient margin")

        notice = next_notice(ws)

    assert notice["symbol"] == "SPY"
    assert notice["code"] == 201
    assert notice["message"] == "Order rejected - reason: Insufficient margin"
    assert notice["order_id"] == 41


def test_an_error_for_another_applications_order_or_a_warning_is_not_sent(api, ib):
    ours(ib)
    other = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="MKT", orderId=77))
    other.order.clientId = 99
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        emit(api, ib, 77, 201, "not ours")
        emit(api, ib, 41, 2104, "Market data farm connection is OK")
        emit(api, ib, 41, 201, "ours")

        notice = next_notice(ws)

    assert notice["message"] == "ours"


@pytest.mark.parametrize("code", [399, 2104, 10167, 10349])
def test_ibs_order_warnings_are_not_rejections(api, ib, code):
    ours(ib)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        emit(api, ib, 41, code, "Order Message: warning")
        emit(api, ib, 41, 201, "ours")

        assert next_notice(ws)["message"] == "ours"
