"""The liquidity watchlist: tickers whose trades are recorded with no client."""

import asyncio

import pytest
from conftest import NOW, until, warnings
from test_liquidity import HOURS, at, next_trades, quote, recorded, subscribe, trade


@pytest.fixture
def open_market(ib):
    ib.liquid_hours["SPY"] = HOURS


def test_the_watchlist_records_its_trades_with_the_market_open_and_no_client(
    serve, ports, ib, open_market
):
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        quote(client, ib, 763.52, 763.53)
        trade(client, ib, at(0.1), 763.53, 100)
        trade(client, ib, at(1.2), 763.50, 50)
        recorded(client)

        assert client.get("/api/liquidity/SPY").json()["groups"][0]["volume"] == 100


def test_with_the_market_closed_the_watchlist_asks_for_nothing(serve, ports, ib):
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(asyncio.sleep, 0.2)

        assert ib.tick_by_tick_log == [] and ib.market_data_log == []


def test_the_watchlist_opens_with_the_market_and_closes_with_it(serve, ports, ib, clock):
    ib.liquid_hours["SPY"] = HOURS
    clock.at = NOW.replace(hour=8)
    with serve(ports.listen(), liq_watchlist=("SPY",), gex_cycle_seconds=0.05) as client:
        client.portal.call(asyncio.sleep, 0.2)
        assert ib.tick_by_tick_log == []

        clock.at = NOW
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)

        clock.at = NOW.replace(hour=16, minute=1)
        client.portal.call(until, lambda: ib.tick_by_tick == {} and ib.market_data == {})
        assert ib.tick_by_tick_log == ["+SPY", "-SPY"]


def test_a_client_of_a_watchlist_ticker_shares_its_flow_and_leaving_cancels_nothing(
    serve, ports, ib, open_market
):
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            subscribe(client, ws, ib)
            client.portal.call(until, lambda: "SPY" in ib.market_data)
            client.portal.call(asyncio.sleep, 0.2)
            assert ib.tick_by_tick_log == ["+SPY"]
            assert [m for m in ib.market_data_log if "AD-NYSE" not in m] == ["+SPY"]

            trade(client, ib, at(0.1), 763.50, 100)
            trade(client, ib, at(1.0), 763.50, 100)
            assert next_trades(ws)["groups"][0]["volume"] == 100
        client.portal.call(asyncio.sleep, 0.2)

        assert "SPY" in ib.tick_by_tick and "SPY" in ib.market_data
        assert ib.tick_by_tick_log == ["+SPY"] and [m for m in ib.market_data_log if "AD-NYSE" not in m] == ["+SPY"]


def test_a_client_of_a_ticker_not_loaded_opens_no_flow_and_a_loaded_one_stays_until_let_go_of(
    serve, ports, ib, open_market
):
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            ws.send_json(
                {"type": "subscribe", "subscriptions": [{"symbol": "AAPL", "interval": "5m"}]}
            )
            client.portal.call(until, lambda: "AAPL" in ib.market_data)
            client.portal.call(asyncio.sleep, 0.2)
            # Opened, not loaded: its spot and nothing of its liquidity
            assert "AAPL" not in ib.tick_by_tick and "AAPL" not in ib.depth

            assert client.put("/api/loaded/AAPL/liquidity").status_code == 204
            client.portal.call(until, lambda: "AAPL" in ib.tick_by_tick)
        client.portal.call(asyncio.sleep, 0.2)
        assert "AAPL" in ib.tick_by_tick

        assert client.delete("/api/loaded/AAPL/liquidity").status_code == 204
        client.portal.call(until, lambda: "AAPL" not in ib.tick_by_tick)

        assert "SPY" in ib.tick_by_tick


def test_a_watchlist_ticker_is_not_active_for_the_gex_cycle(serve, ports, ib, open_market):
    with serve(ports.listen(), liq_watchlist=("SPY",)) as client:
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)
        client.portal.call(asyncio.sleep, 0.2)

        # Only the flow's line: no snapshot (spot, options) was asked for
        assert ib.market_data_requests == ["SPY"]


def test_with_an_empty_watchlist_no_flow_opens_without_clients(serve, ports, ib, open_market):
    with serve(ports.listen(), liq_watchlist=()) as client:
        client.portal.call(asyncio.sleep, 0.2)

        assert ib.tick_by_tick_log == []


def test_an_index_in_the_watchlist_is_ignored_with_a_warning(
    serve, ports, ib, open_market, caplog
):
    with serve(ports.listen(), liq_watchlist=("SPX", "SPY")) as client:
        client.portal.call(until, lambda: "SPY" in ib.tick_by_tick)

        assert ib.tick_by_tick_log == ["+SPY"]
        assert any("SPX" in w for w in warnings(caplog))
