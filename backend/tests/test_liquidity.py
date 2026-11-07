"""The liquidity of the ticker loaded: the groups of its trades, over /ws."""

import asyncio
import time
from datetime import date, timedelta

import pytest
from conftest import NOW, until

from src.store import Store

HOURS = "20261022:0930-20261022:1600"


def at(seconds: float):
    """A time in the second of the clock's start, plus seconds."""
    return NOW + timedelta(seconds=seconds)


@pytest.fixture
def open_market(ib):
    # The clock is at 14:00 on the 22nd
    ib.liquid_hours["SPY"] = HOURS


def subscribe(client, ws, ib, symbol="SPY"):
    # Its liquidity is loaded first (spec 26): a ticker opened takes none
    client.put(f"/api/loaded/{symbol}/liquidity")
    ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": symbol, "interval": "5m"}]})
    client.portal.call(until, lambda: ib.bar_streams)


def trade(client, ib, *args, **kwargs):
    client.portal.call(lambda: ib.trade("SPY", *args, **kwargs))


def quote(client, ib, bid, ask):
    client.portal.call(lambda: ib.tick("SPY", bid=bid, ask=ask))


def recorded(client, count=1):
    """Wait for the groups sent so far to be written (in a thread)."""
    for _ in range(400):
        if len(client.get("/api/liquidity/SPY").json()["groups"]) >= count:
            return
        time.sleep(0.005)
    raise AssertionError("nothing was recorded")


def next_trades(ws) -> dict:
    """The next trades message, whatever else comes first."""
    message = ws.receive_json()
    while message["type"] != "trades":
        message = ws.receive_json()
    return message


def test_trades_of_the_same_second_side_and_venue_are_one_group(
    serve, ports, ib, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        quote(client, ib, 763.52, 763.53)

        trade(client, ib, at(0.1), 763.53, 100)
        trade(client, ib, at(0.4), 763.55, 300)
        # The next second closes the group
        trade(client, ib, at(1.2), 763.53, 50)

        message = next_trades(ws)
        assert message["symbol"] == "SPY"
        [group] = message["groups"]
        assert group["time"] == int(NOW.timestamp())
        assert (group["side"], group["venue"]) == ("buy", "exchange")
        assert group["price"] == pytest.approx((763.53 * 100 + 763.55 * 300) / 400)
        assert (group["volume"], group["prints"]) == (400, 2)


def test_trades_of_another_side_in_the_same_second_are_another_group(
    serve, ports, ib, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        quote(client, ib, 763.52, 763.53)

        trade(client, ib, at(0.1), 763.53, 100)
        trade(client, ib, at(0.2), 763.52, 200)
        trade(client, ib, at(1.0), 763.53, 50)

        groups = sorted(next_trades(ws)["groups"], key=lambda g: g["side"])
        assert [(g["side"], g["volume"], g["prints"]) for g in groups] == [
            ("buy", 100, 1),
            ("sell", 200, 1),
        ]


@pytest.mark.parametrize(
    ("bid", "ask", "price", "side"),
    [
        (763.52, 763.53, 763.53, "buy"),
        (763.52, 763.53, 763.54, "buy"),
        (763.52, 763.53, 763.52, "sell"),
        (763.52, 763.53, 763.51, "sell"),
        (763.50, 763.54, 763.52, "mid"),
        (None, None, 763.52, "mid"),
    ],
)
def test_the_side_is_by_the_bid_and_ask_when_the_trade_comes(
    serve, ports, ib, open_market, bid, ask, price, side
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        if bid is not None:
            quote(client, ib, bid, ask)

        trade(client, ib, at(0), price, 100)
        trade(client, ib, at(1), price, 100)

        [group] = next_trades(ws)["groups"]
        assert group["side"] == side


def test_a_trade_off_exchange_is_its_own_group_with_no_side(serve, ports, ib, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        quote(client, ib, 763.52, 763.53)

        trade(client, ib, at(0.1), 763.53, 100)
        trade(client, ib, at(0.2), 763.53, 250000, exchange="D")
        trade(client, ib, at(1.0), 763.53, 50)

        groups = sorted(next_trades(ws)["groups"], key=lambda g: g["venue"])
        assert [(g["venue"], g["side"], g["volume"]) for g in groups] == [
            ("exchange", "buy", 100),
            ("off", None, 250000),
        ]


def test_a_trade_of_size_0_and_an_auction_are_in_no_group(serve, ports, ib, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)

        trade(client, ib, at(0.1), 763.50, 0)
        trade(client, ib, at(0.2), 763.50, 900000, conditions="Opening Trade Detail")
        trade(client, ib, at(0.3), 763.50, 900000, conditions="Market Center Official Close")
        trade(client, ib, at(0.4), 763.50, 100)
        trade(client, ib, at(1.0), 763.50, 50)

        [group] = next_trades(ws)["groups"]
        assert (group["volume"], group["prints"]) == (100, 1)


def test_a_group_closes_a_second_after_its_own_with_no_more_trades(
    serve, ports, ib, clock, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)

        trade(client, ib, at(0.1), 763.50, 100)
        clock.at = at(2)

        [group] = next_trades(ws)["groups"]
        assert group["volume"] == 100


def test_clients_on_the_same_ticker_share_one_subscription_cancelled_once_let_go_of(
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
            client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
            client.portal.call(asyncio.sleep, 0.2)  # for the second to be subscribed
            assert ib.tick_by_tick_log == ["+SPY"]

            trade(client, ib, at(0.1), 763.50, 100)
            trade(client, ib, at(1.0), 763.50, 100)
            # Both hear it
            assert next_trades(first)["groups"] == next_trades(second)["groups"]

            first.close()
            client.portal.call(asyncio.sleep, 0.2)
            assert "SPY" in ib.tick_by_tick

        # Loaded, it stays open with no client, until it's let go of
        client.portal.call(asyncio.sleep, 0.2)
        assert "SPY" in ib.tick_by_tick
        client.delete("/api/loaded/SPY/liquidity")
        client.portal.call(until, lambda: ib.tick_by_tick == {} and ib.market_data == {})
        assert ib.tick_by_tick_log == ["+SPY", "-SPY"]


def test_an_index_asks_for_no_trades(serve, ports, ib):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPX", "interval": "5m"}]})
        client.portal.call(until, lambda: ib.bar_streams)
        client.portal.call(until, lambda: "SPX" in ib.market_data)

        assert ib.tick_by_tick_log == []


def test_with_the_market_closed_no_trades_are_asked_for(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.market_data)

        assert ib.tick_by_tick_log == []


def test_trades_are_asked_for_once_the_market_opens_and_cancelled_when_it_closes(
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
        assert ib.tick_by_tick_log == []

        clock.at = NOW
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)

        clock.at = NOW.replace(hour=16, minute=1)
        client.portal.call(until, lambda: ib.tick_by_tick == {})


def test_the_groups_sent_over_ws_are_read_later_from_the_api_even_with_ib_down(
    serve, ports, ib, clock, open_market
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        quote(client, ib, 763.52, 763.53)
        trade(client, ib, at(0.1), 763.53, 100)
        trade(client, ib, at(0.4), 763.55, 300)
        trade(client, ib, at(1.2), 763.50, 50)
        sent = next_trades(ws)["groups"]
        clock.at = at(3)
        sent += next_trades(ws)["groups"]
        # The writes are made in a thread
        recorded(client, len(sent))
        client.portal.call(ib.drop)

        response = client.get("/api/liquidity/spy")

        assert response.status_code == 200
        assert response.json() == {
            "symbol": "SPY",
            "session_date": "2026-10-22",
            "samples": [],
            "groups": sent,
        }


def test_the_date_chooses_the_session_and_none_is_today(serve, ports, ib, clock, open_market):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws, ib)
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        trade(client, ib, at(0.1), 763.53, 100)
        clock.at = at(2)
        next_trades(ws)
        recorded(client)

        today = client.get("/api/liquidity/SPY", params={"date": "2026-10-22"}).json()
        other = client.get("/api/liquidity/SPY", params={"date": "2026-10-21"}).json()

        assert len(today["groups"]) == 1
        assert (other["session_date"], other["groups"]) == ("2026-10-21", [])


def test_with_nothing_recorded_the_lists_are_empty(serve, ports):
    with serve(ports.listen()) as client:
        for symbol in ("SPY", "SPX"):
            response = client.get(f"/api/liquidity/{symbol}")
            assert response.status_code == 200
            assert response.json()["samples"] == [] == response.json()["groups"]


def test_an_invalid_date_is_a_400(serve, ports):
    with serve(ports.listen()) as client:
        assert client.get("/api/liquidity/SPY", params={"date": "soon"}).status_code == 400


def test_the_response_is_gzipped(serve, ports, db_path):
    groups = [
        {
            "time": 1792698900 + n,
            "side": "buy",
            "venue": "exchange",
            "price": 763.5,
            "volume": 100,
            "prints": 1,
        }
        for n in range(50)
    ]
    asyncio.run(Store(db_path).save_trade_groups("SPY", date(2026, 10, 22), groups))
    with serve(ports.listen()) as client:
        response = client.get("/api/liquidity/SPY", headers={"Accept-Encoding": "gzip"})
        assert response.headers["content-encoding"] == "gzip"
        assert len(response.json()["groups"]) == 50
