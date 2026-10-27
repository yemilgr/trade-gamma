"""What the book of a ticker does when IB refuses or limits it, as the client
of /ws sees it: the book of the liquidity message, and the requests IB gets."""

import asyncio
from datetime import timedelta

from conftest import until
from test_liquidity import (
    at,
    next_trades,
    open_market,  # noqa: F401 (a fixture)
    quote,
    subscribe,
    trade,
)

# What IB answers a market depth request it rejects with (spec 09, fact 2:
# to be checked against TWS)
NO_SUBSCRIPTION = 10092
LIMIT = 309


def liquidity(ws) -> dict:
    message = ws.receive_json()
    while message["type"] != "liquidity":
        message = ws.receive_json()
    return message


def liquidity_until(ws, book: str) -> bool:
    """Whether the book's state comes to be book, among those sent."""
    for _ in range(6):
        if liquidity(ws)["book"] == book:
            return True
    return False


def test_a_client_is_told_the_book_is_taken_when_the_market_is_open(
    serve, ports, ib, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)

        assert liquidity(ws) == {
            "type": "liquidity",
            "symbol": "SPY",
            "book": "ok",
            "trades": "ok",
        }


def test_a_book_rejected_for_lack_of_subscription_is_told_not_asked_again_and_trades_go_on(
    serve, ports, ib, open_market
):
    ib.depth_rejections["SPY"] = NO_SUBSCRIPTION
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)

        assert liquidity_until(ws, "no-subscription")
        client.portal.call(asyncio.sleep, 0.3)
        assert ib.depth_log == ["+SPY 50"]

        quote(client, ib, 763.52, 763.53)
        trade(client, ib, at(1000), 763.53, 100)
        trade(client, ib, at(1001), 763.53, 50)
        assert next_trades(ws)["groups"][0]["volume"] == 100


def test_a_book_rejected_for_the_limit_is_asked_again_each_minute_until_it_enters(
    serve, ports, ib, open_market
):
    ib.depth_rejections["SPY"] = LIMIT
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        assert liquidity_until(ws, "limit")

        client.portal.call(until, lambda: len(ib.depth_requests) >= 3)
        times = [time for _, time in ib.depth_requests]
        assert all(b - a >= timedelta(seconds=60) for a, b in zip(times, times[1:]))

        del ib.depth_rejections["SPY"]
        assert liquidity_until(ws, "ok")
        client.portal.call(until, lambda: "SPY" in ib.depth)
        client.portal.call(lambda: ib.book("SPY", [(763.52, 1200)], [(763.53, 800)]))
        message = ws.receive_json()
        while message["type"] != "book":
            message = ws.receive_json()
        assert message["sample"]["bids"] == [[763.52, 1200]]


def test_a_rejected_book_is_told_to_a_client_that_comes_later(serve, ports, ib, open_market):
    ib.depth_rejections["SPY"] = NO_SUBSCRIPTION
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(until, lambda: ib.depth_log)
        client.portal.call(asyncio.sleep, 0.2)
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            subscribe(client, ws, ib)
            assert liquidity(ws)["book"] == "no-subscription"
