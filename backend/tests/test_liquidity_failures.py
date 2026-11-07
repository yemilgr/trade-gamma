"""What the trades of a ticker do when IB refuses, limits or loses them, as the
client of /ws sees it: the liquidity message, and the requests IB gets."""

import asyncio
from datetime import timedelta

import pytest
from conftest import NOW, until
from test_liquidity import (
    HOURS,
    at,
    next_trades,
    open_market,  # noqa: F401 (a fixture)
    quote,
    subscribe,
    trade,
)

# What IB answers a tick-by-tick request it rejects with (spec 09, fact 2:
# to be checked against TWS)
NO_SUBSCRIPTION = 10089
LIMIT = 10190


def liquidity(ws) -> dict:
    message = ws.receive_json()
    while message["type"] != "liquidity":
        message = ws.receive_json()
    return message


def test_a_client_is_told_the_trades_are_taken_when_the_market_is_open(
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


def test_a_client_is_told_there_are_no_trades_with_the_market_closed(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)

        assert liquidity(ws)["trades"] == "off"


def test_a_client_is_told_there_are_no_trades_of_an_index(serve, ports, ib):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPX", "interval": "5m"}]})

        assert liquidity(ws) == {
            "type": "liquidity",
            "symbol": "SPX",
            "book": "off",
            "trades": "off",
        }


def test_the_state_is_sent_again_when_the_market_opens_and_closes(serve, ports, ib, clock):
    ib.liquid_hours["SPY"] = HOURS
    clock.at = NOW.replace(hour=8)
    with (
        serve(ports.listen(), gex_cycle_seconds=0.05) as client,
        client.websocket_connect("/ws") as ws,
    ):
        ws.receive_json()
        subscribe(client, ws, ib)
        assert liquidity(ws)["trades"] == "off"

        clock.at = NOW
        assert liquidity(ws)["trades"] == "ok"

        clock.at = NOW.replace(hour=16, minute=1)
        # The book's own message may come first
        assert liquidity_until(ws, "off")


def test_a_rejection_for_lack_of_subscription_is_told_and_not_asked_again(
    serve, ports, ib, open_market
):
    ib.tick_by_tick_rejections["SPY"] = NO_SUBSCRIPTION
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe_unaccepted(client, ws)

        assert liquidity_until(ws, "no-subscription")
        # However long it takes, it's not asked for again
        client.portal.call(asyncio.sleep, 0.3)
        assert ib.tick_by_tick_log == ["+SPY"]


def liquidity_until(ws, trades: str) -> bool:
    """Whether the trades' state comes to be trades, among those sent."""
    for _ in range(4):
        if liquidity(ws)["trades"] == trades:
            return True
    return False


def subscribe_unaccepted(client, ws):
    """Subscribe to SPY, whose trades IB rejects: no line opens."""
    client.put("/api/loaded/SPY/liquidity")
    ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})


def test_a_rejection_for_the_limit_is_asked_again_each_minute_until_it_enters(
    serve, ports, ib, open_market
):
    ib.tick_by_tick_rejections["SPY"] = LIMIT
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe_unaccepted(client, ws)
        assert liquidity_until(ws, "limit")

        client.portal.call(until, lambda: len(ib.tick_by_tick_requests) >= 3)
        del ib.tick_by_tick_rejections["SPY"]
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        times = [time for _, time in ib.tick_by_tick_requests]
        assert all(b - a >= timedelta(seconds=60) for a, b in zip(times, times[1:]))

        quote(client, ib, 763.52, 763.53)
        trade(client, ib, at(1000), 763.53, 100)
        assert liquidity(ws)["trades"] == "ok"
        trade(client, ib, at(1001), 763.53, 50)
        assert next_trades(ws)["groups"][0]["volume"] == 100


def test_a_request_repeated_within_15_seconds_waits_for_them(serve, ports, ib, open_market):
    with serve(ports.listen()) as client:
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            subscribe(client, ws, ib)
            client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        client.delete("/api/loaded/SPY/liquidity")
        client.portal.call(until, lambda: ib.tick_by_tick == {})

        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            subscribe(client, ws, ib)
            client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)

        (_, first), (_, second) = ib.tick_by_tick_requests
        assert second - first >= timedelta(seconds=15)


def test_ib_coming_back_asks_for_the_trades_again_cancelling_nothing_of_the_old_connection(
    serve, ports, ib, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        trade(client, ib, at(0.1), 763.53, 100)

        client.portal.call(ib.drop)
        # The group that was open closes with the drop
        assert next_trades(ws)["groups"][0]["volume"] == 100

        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        assert ib.tick_by_tick_log == ["+SPY", "+SPY"]
        (_, first), (_, second) = ib.tick_by_tick_requests
        assert second - first >= timedelta(seconds=15)


def test_the_open_groups_close_at_once_when_ib_drops(serve, ports, ib, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        trade(client, ib, at(0.1), 763.53, 100)

        # Not a second after its own: the clock stands still
        client.portal.call(ib.drop)
        assert next_trades(ws)["groups"][0]["volume"] == 100
