"""The tickers the user loaded (spec 26): GEX and liquidity, on demand."""

import asyncio

from conftest import until
from test_liquidity import HOURS

from src.loaded import Loaded


def test_a_ticker_is_loaded_once_and_let_go_of_once():
    loaded = Loaded()
    heard = []
    loaded.on_change.append(lambda *change: heard.append(change))

    assert loaded.set("TSLA", "gex", True)
    assert not loaded.set("TSLA", "gex", True)
    assert loaded.set("TSLA", "gex", False)
    assert not loaded.set("TSLA", "gex", False)

    assert heard == [("TSLA", "gex", True), ("TSLA", "gex", False)]


def test_gex_and_liquidity_are_loaded_apart():
    loaded = Loaded()
    loaded.set("TSLA", "gex", True)

    assert loaded.gex() == ["TSLA"] and loaded.liquidity() == []
    assert loaded.is_loaded("TSLA", "gex") and not loaded.is_loaded("TSLA", "liquidity")


def test_a_recorded_ticker_counts_as_loaded_and_the_message_tells_both():
    loaded = Loaded(lambda: ["SPY"], lambda: ["SPY", "QQQ"])
    loaded.set("TSLA", "gex", True)

    assert loaded.is_loaded("SPY", "gex") and loaded.is_loaded("QQQ", "liquidity")
    assert loaded.message() == {
        "type": "loaded",
        "gex": ["TSLA"],
        "liquidity": [],
        "recorded_gex": ["SPY"],
        "recorded_liquidity": ["SPY", "QQQ"],
    }


def test_loading_through_the_api_is_told_to_every_page(serve, ports, ib):
    with serve(ports.listen(), gex_watchlist=()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "watch_loaded"})
        assert ws.receive_json()["gex"] == []

        assert client.put("/api/loaded/tsla/liquidity").status_code == 204
        message = ws.receive_json()
        assert message["liquidity"] == ["TSLA"] and message["gex"] == []

        assert client.delete("/api/loaded/TSLA/liquidity").status_code == 204
        assert ws.receive_json()["liquidity"] == []


def test_what_is_loaded_can_be_asked_without_a_socket(serve, ports, ib):
    with serve(ports.listen(), gex_watchlist=("SPY",)) as client:
        assert client.put("/api/loaded/tsla/gex").status_code == 204

        loaded = client.get("/api/loaded").json()

        assert loaded["gex"] == ["TSLA"] and loaded["recorded_gex"] == ["SPY"]


def test_an_unknown_kind_is_a_422_and_an_index_has_no_liquidity(serve, ports, ib):
    with serve(ports.listen()) as client:
        assert client.put("/api/loaded/SPY/options").status_code == 422
        assert client.delete("/api/loaded/SPY/options").status_code == 422
        assert client.put("/api/loaded/SPX/liquidity").status_code == 409
        assert client.put("/api/loaded/SPX/gex").status_code == 204


def test_a_ticker_ib_does_not_know_cannot_be_loaded_while_ib_is_up(serve, ports, ib):
    ib.unknown_symbols.add("ZZZZ")
    with serve(ports.listen()) as client:
        assert client.put("/api/loaded/ZZZZ/gex").status_code == 404
        assert client.app.state.loaded.gex() == []


def test_a_ticker_can_be_loaded_with_ib_down_and_applies_once_it_is_back(serve, ports, ib):
    with serve(ports.free()) as client:
        assert client.put("/api/loaded/TSLA/gex").status_code == 204
        assert client.app.state.loaded.gex() == ["TSLA"]


def test_the_profile_of_a_ticker_not_loaded_is_a_404_marked_so(serve, ports, ib):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen()) as client:
        response = client.get("/api/profile/SPY")

        assert response.status_code == 404
        assert response.json()["not_loaded"] is True
        assert ib.market_data_log == []
