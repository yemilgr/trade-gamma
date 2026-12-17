"""The client's queue: orders go ahead of requests, within IB's 45 a second
(spec 52, ticket 02) and its throttling is logged (ticket 01)."""

import asyncio
import logging
from types import SimpleNamespace

import pytest
from ib_async import Client, Contract, LimitOrder

from src.ib_conn import PriorityClient


@pytest.fixture
def client():
    """A connected client whose socket keeps what it is sent, with a clock
    the test moves."""
    client = PriorityClient(SimpleNamespace())
    client.connState = Client.CONNECTED
    client._serverVersion = 178
    client.RequestsInterval = 0.1  # IB's 1 s, shortened: the same 45 per window
    client.sent: list[str] = []
    client.conn = SimpleNamespace(sendMsg=lambda data: client.sent.append(data[4:].decode()))
    return client


def kinds(client) -> list[str]:
    """The first field of each message that went out, in order."""
    return [m.split("\0")[0] for m in client.sent]


def data_request(n: int) -> str:
    return f"1\0{n}\0"


async def test_an_order_is_sent_before_the_requests_queued_earlier(client):
    for n in range(200):
        client.sendMsg(data_request(n))
    assert len(client.sent) == 45
    contract = Contract(conId=1, symbol="SPY", secType="STK", exchange="SMART", currency="USD")

    client.placeOrder(7, contract, LimitOrder("BUY", 1, 10))
    client.cancelOrder(8)
    await asyncio.sleep(0.15)

    assert kinds(client)[45:47] == ["3", "4"]
    assert kinds(client)[47] == "1"


async def test_never_more_than_45_messages_in_a_second(client):
    for n in range(100):
        client.sendMsg(data_request(n))
    client.sendMsg("3\0" "7\0")
    assert len(client.sent) == 45
    await asyncio.sleep(0.15)
    assert len(client.sent) == 90
    assert client.sent[45].startswith("3\0")


async def test_orders_keep_their_order_among_themselves(client):
    for n in range(60):
        client.sendMsg(data_request(n))
    for order_id in (1, 2, 3):
        client.sendMsg(f"3\0{order_id}\0")
    await asyncio.sleep(0.15)
    assert [m for m in client.sent if m.startswith("3\0")] == [f"3\0{n}\0" for n in (1, 2, 3)]
    assert [m.split("\0")[0] for m in client.sent[45:48]] == ["3", "3", "3"]


async def test_other_messages_keep_their_order(client):
    for n in range(60):
        client.sendMsg(data_request(n))
    client.sendMsg("3\0" "9\0")
    await asyncio.sleep(0.15)
    rest = [m for m in client.sent if m.startswith("1\0")]
    assert rest == [data_request(n) for n in range(60)]


async def test_a_real_place_order_is_an_order_message(client):
    contract = Contract(conId=1, symbol="SPY", secType="STK", exchange="SMART", currency="USD")
    client.placeOrder(5, contract, LimitOrder("BUY", 1, 10))
    client.cancelOrder(5)
    assert kinds(client) == ["3", "4"]


async def test_a_send_reports_the_queue_it_found_and_when_it_went(client):
    for n in range(100):
        client.sendMsg(data_request(n))
    client.sendMsg("3\0" "7\0")
    assert client.take_send(7) is None  # still queued
    await asyncio.sleep(0.15)

    record = client.take_send(7)

    assert record.queued == 55
    assert record.sent_at > 0
    assert client.take_send(7) is None


async def test_an_order_sent_at_once_reports_an_empty_queue(client):
    client.sendMsg("3\0" "7\0")
    assert client.take_send(7).queued == 0


async def test_throttling_is_logged_with_its_queue_and_duration(client, caplog):
    caplog.set_level(logging.INFO, logger="src.ib_conn")
    for n in range(50):
        client.sendMsg(data_request(n))
    await asyncio.sleep(0.15)

    messages = [r.getMessage() for r in caplog.records if r.name == "src.ib_conn"]
    assert messages[0] == "Throttling IB requests: 1 queued"
    assert messages[1].startswith("Stopped throttling after 0.")


def test_the_condition_of_a_live_order_changed_in_tws_reaches_the_order_kept():
    """ib_async keeps the first conditions it heard: the app would show the old
    price, and a changed quantity would send it back to IB (spec 69)."""
    from ib_async import Contract, MarketOrder, OrderState, PriceCondition

    from src.ib_conn import make_ib

    def heard(price, **changes):
        order = MarketOrder("SELL", 2, orderId=7, permId=70, clientId=0, **changes)
        order.conditions = [PriceCondition(isMore=False, price=price, conId=1, exch="SMART")]
        ib.wrapper.openOrder(7, Contract(conId=9), order, OrderState(status="PreSubmitted"))

    ib = make_ib()
    heard(655.5)
    [trade] = ib.trades()
    heard(655.0, conditionsIgnoreRth=True)

    assert ib.trades() == [trade]
    assert [c.price for c in trade.order.conditions] == [655.0]
    assert trade.order.conditionsIgnoreRth is True


def test_where_ib_has_trailed_a_stop_to_reaches_the_order_kept():
    """Else the account lists a trailing stop at the price it was sent with."""
    from ib_async import Contract, Order, OrderState

    from src.ib_conn import make_ib

    def heard(**prices):
        order = Order(orderId=7, permId=70, clientId=0, orderType="TRAIL", auxPrice=0.35, **prices)
        ib.wrapper.openOrder(7, Contract(conId=9), order, OrderState(status="PreSubmitted"))

    ib = make_ib()
    heard(trailStopPrice=0.88)
    heard(trailStopPrice=0.99)
    [trade] = ib.trades()
    assert trade.order.trailStopPrice == 0.99

    # One IB sends without it says nothing new
    heard()
    assert trade.order.trailStopPrice == 0.99


def test_make_ib_gives_the_ib_a_priority_client_that_still_ends_the_connection():
    from src.ib_conn import make_ib

    ib = make_ib()
    ended: list[bool] = []
    ib.disconnectedEvent += lambda: ended.append(True)

    ib.client.apiEnd.emit()

    assert isinstance(ib.client, PriorityClient)
    assert ended == [True]
