"""The pre-market candles through the API (spec 30): /api/candles with the
setting on, and the candles stream outside regular hours."""

import asyncio
from datetime import date

from conftest import bar
from test_api import cached_times, live, unix, wait_for, weekday_bars
from test_candles_premarket import with_extended_hours

from src.store import Store


def stocked(ib, sessions: int = 30):
    ib.session_bars = with_extended_hours(weekday_bars(date(2026, 10, 22), sessions))


def get(client, interval: str = "5m", **params):
    return client.get("/api/candles/SPY", params={"interval": interval, **params})


def streams_opened(ib) -> list[bool]:
    """The useRTH of each subscription (keepUpToDate request) made."""
    return [r.useRTH for r in ib.historical_requests if r.keepUpToDate]


def subscribe(client, ws, interval: str = "5m"):
    ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": interval}]})


# /api/candles


def test_the_premarket_candles_come_marked_and_the_regular_ones_unmarked(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen(), premarket_candles=True) as client:
        response = get(client)

    candles = response.json()
    assert "x-premarket-error" not in response.headers
    marked = [c for c in candles if "premarket" in c]
    assert len(marked) == 40 and all(c["premarket"] is True for c in marked)
    assert len(candles) == 80
    assert [c["time"] for c in candles] == sorted(c["time"] for c in candles)


def test_with_the_setting_off_the_answer_has_no_premarket_and_asks_ib_nothing_more(
    serve, ports, ib
):
    stocked(ib)
    with serve(ports.listen()) as client:
        candles = get(client).json()

    assert len(candles) == 40
    assert not any("premarket" in c for c in candles)
    assert [r.useRTH for r in ib.historical_requests] == [True]


def test_a_premarket_that_fails_sets_the_header_and_the_regular_candles_come(serve, ports, ib):
    stocked(ib)
    ib.extended_hours_error = ConnectionError("IB sent no pre-market")
    with serve(ports.listen(), premarket_candles=True) as client:
        response = get(client)

    assert response.status_code == 200
    assert response.headers["x-premarket-error"] == "IB sent no pre-market"
    assert len(response.json()) == 40


def test_the_earlier_stretch_has_the_premarket_too(serve, ports, ib):
    stocked(ib, 60)
    with serve(ports.listen(), premarket_candles=True) as client:
        first = get(client).json()
        response = get(client, before=first[0]["time"])

    earlier = response.json()
    assert len(earlier) == 80
    assert sum(1 for c in earlier if c.get("premarket")) == 40


def test_changing_the_setting_reloads_with_or_without_the_premarket(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen()) as client:
        assert len(get(client).json()) == 40

        client.put("/api/settings", json={"premarket_candles": True})
        assert len(get(client).json()) == 80

        client.put("/api/settings", json={"premarket_candles": False})
        assert len(get(client).json()) == 40


# The stream


def test_the_stream_asks_for_extended_hours_with_the_setting_on_but_not_at_20_minutes(
    serve, ports, ib
):
    with serve(ports.listen(), premarket_candles=True) as client, client.websocket_connect(
        "/ws"
    ) as ws:
        ws.receive_json()
        ws.send_json(
            {
                "type": "subscribe",
                "subscriptions": [
                    {"symbol": "SPY", "interval": "5m"},
                    {"symbol": "SPY", "interval": "20m"},
                ],
            }
        )
        wait_for(lambda: len(ib.bar_streams) == 2)

    # 5m has the premarket, 20m doesn't divide the open
    assert sorted(streams_opened(ib)) == [False, True]


def test_the_stream_stays_regular_with_the_setting_off(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws)
        wait_for(lambda: ib.bar_streams)

    assert streams_opened(ib) == [True]


def test_a_premarket_candle_is_sent_marked_and_an_after_hours_one_is_dropped(serve, ports, ib):
    with serve(ports.listen(), premarket_candles=True) as client, client.websocket_connect(
        "/ws"
    ) as ws:
        ws.receive_json()
        subscribe(client, ws)
        wait_for(lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"

        # 09:00 ET, then 16:05 ET, then 09:35... in time order for IB: 13:00Z, 13:30Z
        live(client, ib, bar("2026-10-22T13:00:00Z", 760, 761, 759, 760.5, volume=100))
        live(client, ib, bar("2026-10-22T13:30:00Z", 760.5, 762, 760, 761.5, volume=100))
        live(client, ib, bar("2026-10-22T20:05:00Z", 761, 762, 760, 761.5, volume=100))
        live(client, ib, bar("2026-10-22T20:10:00Z", 761, 762, 760, 761.5, volume=100))
        # A marker that tells the messages are over
        live(client, ib, bar("2026-10-22T13:30:00Z", 760.5, 762, 760, 999, volume=100))
        messages = []
        while not messages or messages[-1]["bar"]["close"] != 999:
            messages.append(ws.receive_json())

    bars = [m["bar"] for m in messages]
    assert [b.get("premarket") for b in bars[:2]] == [True, None]
    assert not any(b["time"] >= unix("2026-10-22T20:00:00Z") for b in bars)


def test_an_overnight_bar_before_04_00_is_dropped_from_the_stream(serve, ports, ib):
    with serve(ports.listen(), premarket_candles=True) as client, client.websocket_connect(
        "/ws"
    ) as ws:
        ws.receive_json()
        subscribe(client, ws)
        wait_for(lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"

        # 03:55 ET (07:55Z), then 04:00 ET, then the marker
        live(client, ib, bar("2026-10-22T07:55:00Z", 760, 761, 759, 760.5, volume=100))
        live(client, ib, bar("2026-10-22T08:00:00Z", 760.5, 762, 760, 761.5, volume=100))
        live(client, ib, bar("2026-10-22T13:30:00Z", 760.5, 762, 760, 999, volume=100))
        messages = []
        while not messages or messages[-1]["bar"]["close"] != 999:
            messages.append(ws.receive_json())

    times = [m["bar"]["time"] for m in messages]
    assert unix("2026-10-22T07:55:00Z") not in times
    assert unix("2026-10-22T08:00:00Z") in times


def test_the_premarket_candle_that_closes_is_cached_marked_and_after_hours_is_not(
    serve, ports, ib, db_path
):
    stocked(ib)
    with serve(ports.listen(), premarket_candles=True) as client, client.websocket_connect(
        "/ws"
    ) as ws:
        ws.receive_json()
        get(client)
        subscribe(client, ws)
        wait_for(lambda: ib.bar_streams)

        # The candle of 09:00 ET closes, and so does one of 16:00 ET
        live(client, ib, bar("2026-10-23T13:00:00Z", 760, 761, 759, 760.5, volume=100))
        live(client, ib, bar("2026-10-23T13:05:00Z", 760, 761, 759, 760.5, volume=100))
        live(client, ib, bar("2026-10-23T20:00:00Z", 760, 761, 759, 760.5, volume=100))
        live(client, ib, bar("2026-10-23T20:05:00Z", 760, 761, 759, 760.5, volume=100))
        wait_for(lambda: any(c["time"] == unix("2026-10-23T13:00:00Z") for c in kept(db_path)))

    found = kept(db_path)
    assert [c.get("premarket") for c in found if c["time"] == unix("2026-10-23T13:00:00Z")] == [
        True
    ]
    assert not any(c["time"] >= unix("2026-10-23T20:00:00Z") for c in found)
    # The regular reads never see it
    assert unix("2026-10-23T13:00:00Z") not in cached_times(db_path)


def kept(db_path) -> list[dict]:
    return asyncio.run(Store(db_path).candles("SPY", "5m", 20, premarket=True))


def test_the_catch_up_leaves_out_the_after_hours(serve, ports, ib):
    # IB's last bars are the after-hours' of the day
    stocked(ib)
    with serve(ports.listen(), premarket_candles=True) as client, client.websocket_connect(
        "/ws"
    ) as ws:
        ws.receive_json()
        subscribe(client, ws)
        messages = [ws.receive_json() for _ in range(3)]

    bars = [m["bar"] for m in messages if m["type"] == "candle"]
    assert len(bars) == 2
    assert not any(b["time"] >= unix("2026-10-22T20:00:00Z") for b in bars)


def test_changing_the_setting_reopens_the_streams(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        subscribe(client, ws)
        wait_for(lambda: ib.bar_streams)

        client.put("/api/settings", json={"premarket_candles": True})
        wait_for(lambda: streams_opened(ib) == [True, False])

        client.put("/api/settings", json={"premarket_candles": False})
        wait_for(lambda: streams_opened(ib) == [True, False, True])
