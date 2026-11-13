"""A contract's candles by conId (spec 31): GET /api/candles/contract/{con_id}
and its live price over /ws."""

import asyncio
from datetime import date

import pytest
from conftest import until, warnings
from ib_async import BarData, Option
from test_api import sessions_of, weekday_bars

CON_ID = 712345
LOCAL = "SPY   261121C00600000"


@pytest.fixture
def option(ib) -> Option:
    """An option IB knows by its conId alone (a position row's id)."""
    contract = Option(
        "SPY", "20261121", 600, "C", "SMART", "100", "USD", localSymbol=LOCAL, conId=CON_ID
    )
    ib.known_contracts[CON_ID] = contract
    return contract


def get(client, con_id=CON_ID, interval="5m"):
    return client.get(f"/api/candles/contract/{con_id}", params={"interval": interval})


def test_the_candles_of_a_contract_come_from_trades_by_its_con_id(serve, ports, ib, option):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        response = get(client)

    [request] = ib.historical_requests
    assert response.status_code == 200
    assert response.headers["X-Candles-Source"] == "TRADES"
    assert (request.contract.conId, request.whatToShow, request.barSizeSetting, request.useRTH) == (
        CON_ID,
        "TRADES",
        "5 mins",
        True,
    )
    candles = response.json()
    assert len(sessions_of(candles)) == 20
    assert set(candles[0]) == {"time", "open", "high", "low", "close", "volume"}
    assert candles[0]["volume"] == 1000


def test_candles_of_a_contract_at_another_interval_ask_ib_for_that_bar_size(
    serve, ports, ib, option
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        get(client, interval="1h")

    assert ib.historical_requests[0].barSizeSetting == "1 hour"


def test_with_no_trades_the_candles_of_a_contract_come_from_midpoint_without_volume(
    serve, ports, ib, option
):
    ib.midpoint_bars = [
        BarData(date=b.date, open=b.open, high=b.high, low=b.low, close=b.close, volume=-1)
        for b in weekday_bars(date(2026, 10, 22), 3)
    ]
    with serve(ports.listen()) as client:
        response = get(client)

    assert [r.whatToShow for r in ib.historical_requests] == ["TRADES", "MIDPOINT"]
    assert response.headers["X-Candles-Source"] == "MIDPOINT"
    assert len(response.json()) == 6
    assert {c["volume"] for c in response.json()} == {None}


def test_the_same_contract_and_interval_asked_again_within_seconds_is_not_asked_of_ib_again(
    serve, ports, ib, option, clock
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 3)
    with serve(ports.listen()) as client:
        first = get(client)
        second = get(client)
        get(client, interval="1h")
        assert len(ib.historical_requests) == 2
        clock.advance(60)
        third = get(client)

    assert second.json() == first.json() == third.json()
    assert second.headers["X-Candles-Source"] == "TRADES"
    assert len(ib.historical_requests) == 3


def test_a_contract_with_no_candles_of_either_kind_is_a_404_with_the_reason(
    serve, ports, ib, option
):
    with serve(ports.listen()) as client:
        response = get(client)

    assert response.status_code == 404
    assert response.json() == {"error": f"IB has no candles for contract {CON_ID}"}


def test_a_contract_ib_does_not_recognise_is_a_404_and_no_history_is_asked(serve, ports, ib):
    with serve(ports.listen()) as client:
        response = get(client, con_id=424242)

    assert response.status_code == 404
    assert response.json() == {"error": "contract 424242 is not one IB recognises"}
    assert ib.historical_requests == []


def test_a_request_ib_never_answers_ends_in_a_503(serve, ports, ib, option, quick_answers):
    ib.history_answer = asyncio.Event()
    with serve(ports.listen()) as client:
        response = get(client)

    assert response.status_code == 503
    assert "didn't answer" in response.json()["error"]


def test_with_ib_down_the_candles_of_a_contract_are_a_503_not_a_404(serve, ports, ib, option):
    # Without IB, whether the contract exists can't be told
    ib.connected = False
    with serve(ports.free()) as client:
        response = get(client)

    assert response.status_code == 503


def test_a_bad_interval_is_a_422(serve, ports, ib, option):
    with serve(ports.listen()) as client:
        assert get(client, interval="7m").status_code == 422


def subscribe(ws, *entries):
    ws.send_json({"type": "subscribe", "subscriptions": list(entries)})


def test_ws_streams_the_price_of_a_contract_subscribed_to_by_con_id(serve, ports, ib, option):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        subscribe(ws, {"con_id": CON_ID})
        client.portal.call(until, lambda: ib.market_data)
        client.portal.call(lambda: ib.tick(LOCAL, last=4.2))

        message = ws.receive_json()
        assert message["type"] == "contract_spot"
        assert (message["con_id"], message["price"]) == (CON_ID, 4.2)
        assert "symbol" not in message
        # One line, and no candle stream: the history is the HTTP endpoint's
        assert ib.market_data_log == [f"+{LOCAL}"]
        assert ib.bar_streams == []


def test_ws_contract_price_carries_the_greeks_and_a_greeks_only_change_is_sent(
    serve, ports, ib, option
):
    from ib_async import OptionComputation

    def model(delta, iv=0.2):
        return OptionComputation(
            tickAttrib=0, impliedVol=iv, delta=delta, gamma=0.0123, theta=-0.087, vega=float("nan")
        )

    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(ws, {"con_id": CON_ID})
        client.portal.call(until, lambda: ib.market_data)
        client.portal.call(lambda: ib.tick(LOCAL, last=4.2))
        assert ws.receive_json()["greeks"] == dict.fromkeys(
            ("delta", "gamma", "theta", "vega", "iv")
        )

        # Same price, new greeks: still sent; a NaN is null
        client.portal.call(lambda: ib.tick(LOCAL, last=4.2, modelGreeks=model(0.45)))
        assert ws.receive_json()["greeks"] == {
            "delta": 0.45,
            "gamma": 0.0123,
            "theta": -0.087,
            "vega": None,
            "iv": 0.2,
        }


def test_the_line_of_a_contract_is_shared_and_cancelled_with_its_last_client(
    serve, ports, ib, option
):
    with serve(ports.listen()) as client:
        with client.websocket_connect("/ws") as one, client.websocket_connect("/ws") as two:
            one.receive_json(), two.receive_json()
            subscribe(one, {"con_id": CON_ID})
            subscribe(two, {"con_id": CON_ID})
            client.portal.call(until, lambda: ib.market_data)
            subscribe(one)
            # Still held by the second client
            assert ib.market_data_log == [f"+{LOCAL}"]
        client.portal.call(until, lambda: not ib.market_data)

    assert ib.market_data_log == [f"+{LOCAL}", f"-{LOCAL}"]


def test_a_contract_and_its_underlying_subscribe_together_each_with_its_own_line(
    serve, ports, ib, option
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        subscribe(ws, {"symbol": "SPY", "interval": "5m"}, {"con_id": CON_ID})
        client.portal.call(until, lambda: len(ib.market_data) == 2)
        assert sorted(ib.market_data) == sorted(["SPY", LOCAL])
        assert len(ib.bar_streams) == 1


def test_an_unknown_or_invalid_contract_is_left_out_and_the_rest_subscribed(
    serve, ports, ib, option, caplog
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        subscribe(
            ws,
            {"con_id": 424242},
            {"con_id": "x"},
            {"con_id": True},
            {"symbol": "SPY", "interval": "5m"},
        )
        client.portal.call(until, lambda: ib.bar_streams)
        assert list(ib.market_data) == ["SPY"]

    assert any("424242" in w for w in warnings(caplog))
    assert sum("Ignoring an invalid subscription" in w for w in warnings(caplog)) == 2


def test_the_total_of_subscriptions_is_six(serve, ports, ib, option):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        subscribe(
            ws,
            *[{"symbol": s, "interval": "5m"} for s in ("SPY", "QQQ", "IWM", "AAPL", "MSFT")],
            {"con_id": CON_ID},
            {"symbol": "DIA", "interval": "5m"},
        )
        client.portal.call(until, lambda: len(ib.bar_streams) == 5)
        assert len(ib.market_data) == 6
        assert "DIA" not in ib.market_data


def test_a_contract_line_comes_back_when_ib_drops_and_returns(serve, ports, ib, option):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(ws, {"con_id": CON_ID})
        client.portal.call(until, lambda: ib.market_data)

        ib.drop()
        client.portal.call(until, lambda: ib.market_data_log.count(f"+{LOCAL}") == 2)
        client.portal.call(lambda: ib.tick(LOCAL, last=5.0))

        seen = []
        while not seen or seen[-1].get("price") != 5.0:
            seen.append(ws.receive_json())
        assert seen[-1]["con_id"] == CON_ID
