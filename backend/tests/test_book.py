"""The book of the ticker loaded, sampled over /ws."""

import asyncio
import time
from datetime import timedelta

import pytest
from conftest import NOW, until

HOURS = "20261022:0930-20261022:1600"


@pytest.fixture
def open_market(ib):
    # The clock is at 14:00 on the 22nd
    ib.liquid_hours["SPY"] = HOURS


def subscribe(client, ws, ib, symbol="SPY"):
    # Its liquidity is loaded first (spec 26): a ticker opened takes none
    client.put(f"/api/loaded/{symbol}/liquidity")
    ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": symbol, "interval": "5m"}]})
    client.portal.call(until, lambda: ib.bar_streams)


def put(client, ib, bids, asks):
    client.portal.call(lambda: ib.book("SPY", bids, asks))


def next_book(ws) -> dict:
    """The next book message, whatever else comes first."""
    message = ws.receive_json()
    while message["type"] != "book":
        message = ws.receive_json()
    return message


def test_a_sample_is_the_book_as_it_is_every_sample_interval(serve, ports, ib, clock, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.depth)

        put(client, ib, [(763.52, 1200), (763.51, 3400)], [(763.53, 800), (763.54, 2100)])
        first = next_book(ws)

        assert first == {
            "type": "book",
            "symbol": "SPY",
            "sample": {
                "time": int(NOW.timestamp()),
                "bids": [[763.52, 1200], [763.51, 3400]],
                "asks": [[763.53, 800], [763.54, 2100]],
            },
        }

        # The book changes, but the next sample is not due yet
        put(client, ib, [(763.52, 50)], [(763.53, 60)])
        clock.advance(2)
        second = next_book(ws)["sample"]
        assert second == {
            "time": int(NOW.timestamp()) + 2,
            "bids": [[763.52, 50]],
            "asks": [[763.53, 60]],
        }


def test_the_book_is_asked_for_the_rows_in_the_settings(serve, ports, ib, open_market):
    with serve(ports.listen(), liq_depth_rows=100) as client:
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            subscribe(client, ws, ib)
            client.portal.call(until, lambda: "SPY" in ib.depth)
            assert ib.depth_log == ["+SPY 100"]


def test_a_reset_empties_the_book_and_it_fills_again_with_what_comes_after(
    serve, ports, ib, clock, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.depth)
        put(client, ib, [(763.52, 1200)], [(763.53, 800)])
        next_book(ws)

        client.portal.call(ib.reset_book, "SPY")
        clock.advance(2)
        client.portal.call(asyncio.sleep, 0.5)  # a sample would be sent by now
        put(client, ib, [(763.50, 70)], [])
        clock.advance(2)

        assert next_book(ws)["sample"]["bids"] == [[763.50, 70]]


def test_with_no_book_there_is_no_sample(serve, ports, ib, clock, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.depth)
        clock.advance(10)
        client.portal.call(asyncio.sleep, 0.5)
        put(client, ib, [(763.52, 1200)], [])

        # The first message of its kind is the one the book makes
        assert next_book(ws)["sample"]["time"] == int(NOW.timestamp()) + 10


def test_clients_on_the_same_ticker_share_one_book_cancelled_once_let_go_of(
    serve, ports, ib, open_market
):
    with serve(ports.listen()) as client:
        with (
            client.websocket_connect("/ws") as first,
            client.websocket_connect("/ws") as second,
        ):
            first.receive_json()
            second.receive_json()
            subscribe(client, first, ib)
            subscribe(client, second, ib)
            client.portal.call(until, lambda: "SPY" in ib.depth)
            client.portal.call(asyncio.sleep, 0.2)
            assert ib.depth_log == ["+SPY 50"]

            put(client, ib, [(763.52, 1200)], [(763.53, 800)])
            assert next_book(first) == next_book(second)

            first.close()
            client.portal.call(asyncio.sleep, 0.2)
            assert "SPY" in ib.depth

        # Loaded, it stays open with no client, until it's let go of
        client.portal.call(asyncio.sleep, 0.2)
        assert "SPY" in ib.depth
        client.delete("/api/loaded/SPY/liquidity")
        client.portal.call(until, lambda: ib.depth == {})
        assert ib.depth_log == ["+SPY 50", "-SPY"]


def test_an_index_asks_for_no_book(serve, ports, ib, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPX", "interval": "5m"}]})
        client.portal.call(until, lambda: ib.bar_streams)
        client.portal.call(until, lambda: "SPX" in ib.market_data)

        assert ib.depth_log == []


def test_with_the_market_closed_no_book_is_asked_for(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.market_data)

        assert ib.depth_log == []


def test_the_book_is_asked_for_once_the_market_opens_and_cancelled_when_it_closes(
    serve, ports, ib, clock
):
    ib.liquid_hours["SPY"] = HOURS
    clock.at = NOW.replace(hour=8)
    with (
        serve(ports.listen(), gex_cycle_seconds=0.05) as client,
        client.websocket_connect("/ws") as ws,
    ):
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.market_data)
        assert ib.depth_log == []

        clock.at = NOW
        client.portal.call(until, lambda: "SPY" in ib.depth)

        clock.at = NOW.replace(hour=16, minute=1)
        client.portal.call(until, lambda: ib.depth == {})


def test_the_book_is_asked_for_again_when_ib_comes_back(serve, ports, ib, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.depth)

        client.portal.call(ib.drop)
        statuses = []
        while len(statuses) < 2:
            message = ws.receive_json()
            if message["type"] == "status":
                statuses.append(message["ib"])
        client.portal.call(until, lambda: "SPY" in ib.depth)

        assert statuses == ["disconnected", "connected"]
        # Nothing cancelled of the connection that dropped
        assert ib.depth_log == ["+SPY 50", "+SPY 50"]
        put(client, ib, [(763.52, 1200)], [])
        assert next_book(ws)["sample"]["bids"] == [[763.52, 1200]]


def test_a_watchlist_ticker_has_its_book_with_no_client_and_a_client_shares_it(
    serve, ports, ib, open_market
):
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(until, lambda: "SPY" in ib.depth)
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            subscribe(client, ws, ib)
            client.portal.call(asyncio.sleep, 0.2)
            put(client, ib, [(763.52, 1200)], [])
            assert next_book(ws)["sample"]["bids"] == [[763.52, 1200]]

        client.portal.call(asyncio.sleep, 0.2)
        # Leaving cancels nothing: the watchlist holds it
        assert ib.depth_log == ["+SPY 50"]


def test_each_sample_is_recorded_and_served_by_the_api_even_with_ib_down(
    serve, ports, ib, clock, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.depth)
        put(client, ib, [(763.52, 1200)], [(763.53, 800)])
        first = next_book(ws)["sample"]
        clock.at = clock.at + timedelta(seconds=2)
        put(client, ib, [(763.51, 10)], [(763.54, 20)])
        second = next_book(ws)["sample"]
        for _ in range(400):
            if len(client.get("/api/liquidity/SPY").json()["samples"]) == 2:
                break
            time.sleep(0.005)
        client.portal.call(ib.drop)

        body = client.get("/api/liquidity/SPY").json()

        assert body["samples"] == [first, second]
        assert body["groups"] == []
