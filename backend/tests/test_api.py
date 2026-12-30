"""The HTTP and WebSocket API: the IB connection's status, a ticker's
candles and GEX profile, and its live spot and candles over /ws."""

import asyncio
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta

import pytest
from conftest import (
    bar,
    complete_data,
    description,
    greeks,
    load_gex,
    make_trade,
    option_chain,
    option_key,
    until,
    warnings,
)
from ib_async import Option
from test_store import snapshot_of

from src.gex import profile as gex_profile
from src.models import ET
from src.store import Store


def test_health_reports_ib_disconnected_while_nothing_listens(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/health").json() == {"ib": "disconnected", "market": "closed"}


def test_health_reports_ib_connected_while_tws_listens(serve, ports):
    with serve(ports.listen()) as client:
        assert client.get("/api/health").json() == {"ib": "connected", "market": "closed"}


def test_health_reports_the_market_open_during_spys_regular_hours(serve, ports, ib):
    # The clock is at 14:00 on the 22nd
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    with serve(ports.listen()) as client:
        assert client.get("/api/health").json() == {"ib": "connected", "market": "open"}


def test_market_hours_are_spys_regular_and_extended_sessions_as_ib_lists_them(serve, ports, ib):
    # 21st is a half day in this fiction, the 23rd a holiday (listed CLOSED)
    ib.liquid_hours["SPY"] = "20261021:0930-20261021:1300;20261022:0930-20261022:1600;20261023:CLOSED"
    ib.trading_hours["SPY"] = (
        "20261021:0400-20261021:1700;20261022:0400-20261022:2000;20261023:CLOSED"
    )
    with serve(ports.listen()) as client:
        response = client.get("/api/market-hours")

    # 2026-10-22 is in summer time: 04:00 ET is 08:00 UTC
    assert response.json() == {
        "regular": [
            {"start": 1792589400, "end": 1792602000},
            {"start": 1792675800, "end": 1792699200},
        ],
        "extended": [
            {"start": 1792569600, "end": 1792616400},
            {"start": 1792656000, "end": 1792713600},
        ],
    }


def test_market_hours_are_not_available_while_ib_is_disconnected(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/market-hours").status_code == 503


def test_with_a_frontend_the_page_is_served_beside_the_api(serve, ports, tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<title>TradeGamma</title>")
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")
    with serve(ports.free(), frontend=tmp_path) as client:
        assert client.get("/").text == "<title>TradeGamma</title>"
        assert client.get("/assets/app.js").text == "console.log(1)"
        assert client.get("/api/health").json()["ib"] == "disconnected"
        with client.websocket_connect("/ws") as ws:
            assert ws.receive_json()["type"] == "status"


def test_the_built_assets_are_kept_for_good_and_the_page_asked_for_each_time(
    serve, ports, tmp_path
):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<title>TradeGamma</title>")
    (tmp_path / "assets" / "app-1a2b3c.js").write_text("console.log(1)")
    with serve(ports.free(), frontend=tmp_path) as client:
        assert client.get("/").headers["cache-control"] == "no-cache"
        assert client.get("/index.html").headers["cache-control"] == "no-cache"
        assert (
            client.get("/assets/app-1a2b3c.js").headers["cache-control"]
            == "public, max-age=31536000, immutable"
        )
        assert "cache-control" not in client.get("/assets/missing.js").headers


def test_without_a_frontend_nothing_is_served_at_the_root(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/").status_code == 404


def test_ws_sends_the_ib_status_as_soon_as_a_client_connects(serve, ports):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        assert ws.receive_json() == {"type": "status", "ib": "connected", "market": "closed"}


def test_ws_sends_the_new_status_when_the_market_closes(serve, ports, ib, clock):
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    with (
        serve(ports.listen(), gex_cycle_seconds=0.05) as client,
        client.websocket_connect("/ws") as ws,
    ):
        assert ws.receive_json()["market"] == "open"

        clock.at = clock.at.replace(hour=16)

        assert ws.receive_json() == {"type": "status", "ib": "connected", "market": "closed"}


def test_ws_sends_the_new_status_each_time_ib_drops_or_comes_back(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        client.portal.call(ib.drop)  # on the app's event loop, as IB would

        assert ws.receive_json() == {"type": "status", "ib": "disconnected", "market": "closed"}
        # TWS is still listening, so the backend reconnects on its own
        assert ws.receive_json() == {"type": "status", "ib": "connected", "market": "closed"}


def test_candles_are_the_sessions_regular_hours_bars_at_the_interval(serve, ports, ib):
    ib.session_bars = [
        bar("2026-10-22T13:30:00Z", 760.00, 761.20, 759.50, 760.90, volume=812345),
        bar("2026-10-22T13:45:00Z", 760.90, 762.00, 760.40, 761.75, volume=40211),
    ]
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/SPY", params={"interval": "15m"})

    assert response.json() == [
        {
            "time": 1792675800,
            "open": 760.00,
            "high": 761.20,
            "low": 759.50,
            "close": 760.90,
            "volume": 812345,
        },
        {
            "time": 1792676700,
            "open": 760.90,
            "high": 762.00,
            "low": 760.40,
            "close": 761.75,
            "volume": 40211,
        },
    ]
    [request] = ib.historical_requests
    assert request.contract.symbol == "SPY"
    assert (request.endDateTime, request.barSizeSetting) == ("", "15 mins")
    assert (request.whatToShow, request.useRTH, request.keepUpToDate) == (
        "TRADES",
        True,
        False,
    )


def test_candles_at_an_interval_of_hours_are_ibs_bars_of_that_size(serve, ports, ib):
    ib.session_bars = [bar("2026-10-22T13:30:00Z", 760.00, 763.10, 759.50, 762.40)]
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/SPY", params={"interval": "1h"})

    assert [candle["time"] for candle in response.json()] == [1792675800]
    [request] = ib.historical_requests
    assert request.barSizeSetting == "1 hour"


def test_candles_at_an_interval_ib_has_no_bars_of_are_a_422(serve, ports, ib):
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/SPY", params={"interval": "7m"})

    assert response.status_code == 422
    assert ib.historical_requests == []


# SPY's regular hours as IB lists them on Thursday the 22nd
REGULAR_HOURS = "20261022:0930-20261022:1600;20261023:0930-20261023:1600"


def weekday_bars(last: date, count: int) -> list:
    """IB's bars of the count weekdays up to last, two each: at 09:30 and at
    15:45 ET."""
    bars = []
    day = last
    while len(bars) < 2 * count:
        if day.weekday() < 5:
            for hour, minute in ((15, 45), (9, 30)):
                at = datetime(day.year, day.month, day.day, hour, minute, tzinfo=ET)
                bars.append(bar(at.isoformat(), 760, 761, 759, 760.5, volume=1000))
        day -= timedelta(days=1)
    return sorted(bars, key=lambda b: b.date)


def sessions_of(candles: list[dict]) -> list[str]:
    """The sessions (ET dates) candles are of, in order, each once."""
    days = (datetime.fromtimestamp(c["time"], ET).date().isoformat() for c in candles)
    return list(dict.fromkeys(days))


def test_a_first_load_asks_ib_for_the_whole_history_and_serves_its_last_20_sessions(
    serve, ports, ib
):
    # The clock is at 14:00 on Thursday the 22nd; IB has 30 sessions up to it
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        candles = client.get("/api/candles/SPY", params={"interval": "5m"}).json()

    sessions = sessions_of(candles)
    assert (len(sessions), sessions[0], sessions[-1]) == (20, "2026-09-25", "2026-10-22")
    assert len(candles) == 40
    [request] = ib.historical_requests
    assert (request.endDateTime, request.durationStr, request.keepUpToDate) == (
        "",
        "20 D",
        False,
    )


def test_a_load_after_the_first_asks_ib_only_for_the_sessions_since_the_cache_ends(
    serve, ports, ib, clock
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        # The next morning, with the candle of 09:30 on Friday the 23rd
        clock.at = datetime(2026, 10, 23, 9, 40, tzinfo=ET)
        ib.session_bars.append(bar("2026-10-23T13:30:00Z", 761, 762, 760, 761.5, volume=900))
        candles = client.get("/api/candles/SPY", params={"interval": "5m"}).json()

    # The session the cache ends in, and the one since
    assert [(r.endDateTime, r.durationStr) for r in ib.historical_requests[1:]] == [("", "2 D")]
    sessions = sessions_of(candles)
    assert (len(sessions), sessions[0], sessions[-1]) == (20, "2026-09-28", "2026-10-23")
    times = [c["time"] for c in candles]
    assert times == sorted(set(times)) and len(times) == 39


def test_a_past_session_in_the_cache_is_served_with_its_history_without_asking_ib(
    serve, ports, ib
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        # The history up to the 20th, then on to now (the 22nd)
        client.get("/api/candles/SPY", params={"interval": "5m", "date": "2026-10-20"})
        client.get("/api/candles/SPY", params={"interval": "5m"})
        candles = client.get(
            "/api/candles/SPY", params={"interval": "5m", "date": "2026-10-21"}
        ).json()

    assert len(ib.historical_requests) == 2
    sessions = sessions_of(candles)
    assert (len(sessions), sessions[0], sessions[-1]) == (20, "2026-09-24", "2026-10-21")


def test_a_past_session_before_the_cache_is_asked_for_up_to_where_the_cache_starts(
    serve, ports, ib
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 60)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        # A month before the history in the cache
        past = client.get("/api/candles/SPY", params={"interval": "5m", "date": "2026-08-20"})
        # Between the two: it has no gap
        between = client.get("/api/candles/SPY", params={"interval": "5m", "date": "2026-09-10"})

    assert sessions_of(past.json())[-1] == "2026-08-20"
    # The cache starts on the 25th of September
    assert [r.endDateTime for r in ib.historical_requests[1:]] == [
        "20260925-20:00:00"
    ]
    sessions = sessions_of(between.json())
    assert (len(sessions), sessions[-1]) == (20, "2026-09-10")


def test_two_loads_at_once_of_a_ticker_at_an_interval_ask_ib_once(serve, ports, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    # IB answers only once both are waiting
    ib.history_answer = asyncio.Event()
    with serve(ports.listen()) as client, ThreadPoolExecutor() as pool:
        loads = [
            pool.submit(client.get, "/api/candles/SPY", params={"interval": "5m"})
            for _ in range(2)
        ]
        wait_for(lambda: ib.historical_requests)
        time.sleep(0.1)
        client.portal.call(ib.history_answer.set)
        responses = [load.result() for load in loads]

    assert len(ib.historical_requests) == 1
    assert responses[0].json() == responses[1].json()
    assert len(sessions_of(responses[0].json())) == 20


def test_a_load_after_the_close_with_the_cache_past_it_asks_ib_nothing(serve, ports, ib, clock):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    clock.at = datetime(2026, 10, 22, 16, 30, tzinfo=ET)
    with serve(ports.listen()) as client:
        loaded = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        # A minute later, and before the next morning's open
        clock.advance(60)
        later = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        clock.at = datetime(2026, 10, 23, 9, 0, tzinfo=ET)
        morning = client.get("/api/candles/SPY", params={"interval": "5m"}).json()

    assert [r.durationStr for r in ib.historical_requests] == ["20 D"]
    assert later == morning == loaded


def test_a_load_of_todays_session_by_date_is_the_live_views(serve, ports, ib, clock):
    # The clock is at 14:00 on Thursday the 22nd, in its regular hours
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        live = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        clock.advance(10)
        today = client.get("/api/candles/SPY", params={"interval": "5m", "date": "2026-10-22"})

    # Within 15 s of the last request: the cache is up to date
    assert len(ib.historical_requests) == 1
    assert today.json() == live


def test_a_load_within_15_s_of_the_last_asks_ib_nothing(serve, ports, ib, clock):
    # IB refuses a request identical to one less than 15 s before
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        clock.advance(10)
        client.get("/api/candles/SPY", params={"interval": "5m"})
        clock.advance(10)
        client.get("/api/candles/SPY", params={"interval": "5m"})

    assert [r.durationStr for r in ib.historical_requests[1:]] == ["1 D"]


def test_ib_sending_no_candles_with_nothing_in_the_cache_is_a_503_and_asked_for_again(
    serve, ports, ib
):
    # As ib_async answers an error, or a request IB didn't answer in time
    with serve(ports.listen()) as client:
        first = client.get("/api/candles/SPY", params={"interval": "5m"})
        ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
        second = client.get("/api/candles/SPY", params={"interval": "5m"}).json()

    assert first.status_code == 503
    assert [r.durationStr for r in ib.historical_requests] == ["20 D", "20 D"]
    assert len(sessions_of(second)) == 20


def test_ib_sending_no_candles_for_the_gap_serves_the_cache_and_asks_for_it_again(
    serve, ports, ib, clock, caplog
):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    bars = weekday_bars(date(2026, 10, 22), 30)
    ib.session_bars = bars
    with serve(ports.listen()) as client:
        loaded = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        clock.advance(60)
        ib.session_bars = []
        response = client.get("/api/candles/SPY", params={"interval": "5m"})
        # The next morning: the cover didn't move on
        clock.at = datetime(2026, 10, 23, 9, 40, tzinfo=ET)
        ib.session_bars = bars
        client.get("/api/candles/SPY", params={"interval": "5m"})

    assert (response.status_code, response.json()) == (200, loaded)
    assert any("no 5m candles of SPY" in w for w in warnings(caplog))
    # Thursday's session (the cover's) and Friday's
    assert [r.durationStr for r in ib.historical_requests] == ["20 D", "1 D", "2 D"]


def test_while_ib_is_down_the_candles_in_the_cache_are_served(serve, ports, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    port = ports.listen()
    with serve(port) as client:
        loaded = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        # TWS closes
        ports.stop(port)
        client.portal.call(ib.drop)
        latest = client.get("/api/candles/spy ", params={"interval": "5m"})
        past = client.get("/api/candles/SPY", params={"interval": "5m", "date": "2026-10-21"})

    assert len(ib.historical_requests) == 1
    assert (latest.status_code, latest.json()) == (200, loaded)
    sessions = sessions_of(past.json())
    assert (len(sessions), sessions[0], sessions[-1]) == (19, "2026-09-25", "2026-10-21")


def test_while_ib_is_down_candles_of_a_ticker_not_in_the_cache_are_a_503_not_a_404(
    serve, ports, ib
):
    # Without IB, whether a ticker exists can't be told
    ib.connected = False
    ib.unknown_symbols.add("XYZ")
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.free()) as client:
        responses = [client.get(f"/api/candles/{symbol}") for symbol in ("XYZ", "SPY")]

    assert [r.status_code for r in responses] == [503, 503]
    assert all("IB" in r.json()["error"] for r in responses)
    assert ib.historical_requests == []


def test_ib_failing_during_a_load_serves_the_cache(serve, ports, ib, clock, caplog):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client:
        loaded = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        clock.advance(60)
        # TWS goes away with the request for the gap in flight
        ib.history_error = ConnectionError("Socket disconnect")
        response = client.get("/api/candles/SPY", params={"interval": "5m"})

    assert len(ib.historical_requests) == 2
    assert (response.status_code, response.json()) == (200, loaded)
    assert any("Socket disconnect" in w for w in warnings(caplog))


def test_a_load_waiting_on_ib_when_it_drops_serves_the_cache(serve, ports, ib, clock):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    with serve(ports.listen()) as client, ThreadPoolExecutor() as pool:
        loaded = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        clock.advance(60)
        # IB never answers the request for the gap
        ib.history_answer = asyncio.Event()
        load = pool.submit(client.get, "/api/candles/SPY", params={"interval": "5m"})
        wait_for(lambda: len(ib.historical_requests) == 2)

        client.portal.call(ib.drop)
        response = load.result(timeout=2)

    assert (response.status_code, response.json()) == (200, loaded)


def test_ib_failing_during_a_load_with_nothing_in_the_cache_is_a_503(serve, ports, ib):
    ib.history_error = ConnectionError("Socket disconnect")
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/SPY", params={"interval": "5m"})

    assert response.status_code == 503


def test_a_candle_ib_has_no_volume_for_has_none(serve, ports, ib):
    # An index's bars have a volume of 0; one IB left unset, -1
    ib.session_bars = [
        bar("2026-10-22T13:30:00Z", 5810.0, 5815.2, 5808.1, 5812.4, volume=0),
        bar("2026-10-22T13:35:00Z", 5812.4, 5813.0, 5809.7, 5810.2, volume=-1),
    ]
    with serve(ports.listen()) as client:
        candles = client.get("/api/candles/SPX", params={"interval": "5m"}).json()

    assert [candle["volume"] for candle in candles] == [None, None]


def test_candles_of_a_ticker_ib_does_not_recognise_are_a_404(serve, ports, ib):
    ib.unknown_symbols.add("ZZZZ")
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/ZZZZ", params={"interval": "5m"})

    assert response.status_code == 404
    assert "ZZZZ" in response.json()["error"]
    assert ib.historical_requests == []


def test_ws_streams_the_spot_and_candles_of_the_ticker_subscribed_to(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})
        # On the app's event loop, as IB would
        client.portal.call(until, lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"
        client.portal.call(lambda: ib.tick("SPY", last=763.53))
        client.portal.call(
            lambda: ib.update_bar(
                ib.bar_streams[0], bar("2026-10-22T19:55:00Z", 763.1, 763.6, 763, 763.53)
            )
        )

        spot, candle = ws.receive_json(), ws.receive_json()
        assert (spot["type"], spot["symbol"], spot["price"]) == ("spot", "SPY", 763.53)
        assert (candle["type"], candle["symbol"], candle["interval"]) == (
            "candle",
            "SPY",
            "5m",
        )
        assert candle["bar"]["close"] == 763.53


def test_ws_streams_candles_at_an_interval_of_two_minutes(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "2m"}]})
        client.portal.call(until, lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"
        [stream] = ib.bar_streams
        assert stream.barSizeSetting == "2 mins"
        client.portal.call(
            lambda: ib.update_bar(stream, bar("2026-10-22T19:56:00Z", 763.1, 763.6, 763, 763.53))
        )

        candle = ws.receive_json()
        assert (candle["type"], candle["interval"]) == ("candle", "2m")
        assert candle["bar"]["time"] == 1792698960


def test_ws_sends_the_profile_of_the_ticker_subscribed_to_each_cycle(serve, ports, ib):
    # The clock is at 14:00 on the 22nd
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [100])]
    for expiration in ("20261022", "20261023"):
        ib.option_data |= complete_data("SPY", expiration, [100])
    with (
        serve(ports.listen(), gex_cycle_seconds=0.05) as client,
        client.websocket_connect("/ws") as ws,
    ):
        ws.receive_json()
        client.put("/api/loaded/SPY/gex")

        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})

        message = ws.receive_json()
        while message["type"] != "profile":
            message = ws.receive_json()
        assert (message["profile"]["symbol"], message["profile"]["data_mode"]) == ("SPY", "live")


def test_a_client_closing_its_socket_leaves_the_streams_it_watched(serve, ports, ib):
    with serve(ports.listen()) as client:
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            ws.send_json(
                {"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]}
            )
            client.portal.call(until, lambda: ib.bar_streams)

        client.portal.call(until, lambda: ib.bar_streams == [] and ib.market_data == {})


def cached_times(db_path, symbol: str = "SPY", interval: str = "5m") -> list[int]:
    """The times of symbol's candles in the cache: what a test waits for to
    be written."""
    return [c["time"] for c in asyncio.run(Store(db_path).candles(symbol, interval, 20))]


def unix(at: str) -> int:
    return int(datetime.fromisoformat(at).timestamp())


def live(client, ib, candle):
    """IB updates the candle in progress on the stream, or opens a new one
    if it starts later."""
    client.portal.call(lambda: ib.update_bar(ib.bar_streams[0], candle))


def ib_loads(ib) -> list[str]:
    """The durationStr of each request for candles to load (not to stream)."""
    return [r.durationStr for r in ib.historical_requests if not r.keepUpToDate]


def test_a_candle_that_closes_on_the_stream_is_cached_up_to_its_end(
    serve, ports, ib, clock, db_path
):
    # The clock is at 14:00 on the 22nd: IB has the history up to 13:55
    ib.session_bars = [
        *weekday_bars(date(2026, 10, 21), 19),
        bar("2026-10-22T17:55:00Z", 762.5, 763.0, 762.4, 762.9, volume=1000),
    ]
    port = ports.listen()
    with serve(port) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        client.get("/api/candles/SPY", params={"interval": "5m"})
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})
        wait_for(lambda: ib.bar_streams)

        live(client, ib, bar("2026-10-22T18:00:00Z", 763.2, 763.3, 763.0, 763.1, volume=200))
        live(client, ib, bar("2026-10-22T18:00:00Z", 763.2, 763.6, 763.0, 763.4, volume=500))
        # The candle of 14:00 closes
        live(client, ib, bar("2026-10-22T18:05:00Z", 763.4, 763.4, 763.2, 763.2, volume=50))
        wait_for(lambda: unix("2026-10-22T18:00:00Z") in cached_times(db_path))
        # Within 15 s of its end: the cache is up to date
        clock.at = datetime(2026, 10, 22, 14, 5, 5, tzinfo=ET)
        candles = client.get("/api/candles/SPY", params={"interval": "5m"}).json()
        # TWS closes: the cache still has it
        ports.stop(port)
        client.portal.call(ib.drop)
        without_ib = client.get("/api/candles/SPY", params={"interval": "5m"})

    assert ib_loads(ib) == ["20 D"]
    assert (without_ib.status_code, without_ib.json()) == (200, candles)
    assert candles[-2:] == [
        {
            "time": unix("2026-10-22T17:55:00Z"),
            "open": 762.5,
            "high": 763.0,
            "low": 762.4,
            "close": 762.9,
            "volume": 1000,
        },
        {
            "time": unix("2026-10-22T18:00:00Z"),
            "open": 763.2,
            "high": 763.6,
            "low": 763.0,
            "close": 763.4,
            "volume": 500,
        },
    ]


def test_a_candle_that_closes_on_the_stream_after_a_gap_is_cached_but_the_cover_stays(
    serve, ports, ib, clock, db_path
):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.session_bars = [
        *weekday_bars(date(2026, 10, 21), 19),
        bar("2026-10-22T17:55:00Z", 762.5, 763.0, 762.4, 762.9, volume=1000),
    ]
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        # The cache is up to 14:00
        client.get("/api/candles/SPY", params={"interval": "5m"})
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})
        wait_for(lambda: ib.bar_streams)

        # The candle of 14:05 never arrives
        live(client, ib, bar("2026-10-22T18:10:00Z", 763.0, 763.5, 762.8, 763.4, volume=300))
        live(client, ib, bar("2026-10-22T18:15:00Z", 763.4, 763.5, 763.3, 763.3, volume=40))
        wait_for(lambda: unix("2026-10-22T18:10:00Z") in cached_times(db_path))
        clock.at = datetime(2026, 10, 22, 14, 15, 5, tzinfo=ET)
        candles = client.get("/api/candles/SPY", params={"interval": "5m"}).json()

    # The cache isn't up to date: IB is asked for the session again
    assert ib_loads(ib) == ["20 D", "1 D"]
    assert candles[-1]["time"] == unix("2026-10-22T18:10:00Z")


def test_a_candle_the_cache_cant_be_written_for_is_a_warning_and_the_stream_goes_on(
    serve, ports, ib, db_path, caplog
):
    # A file where the database's folder would go
    db_path.parent.write_text("")
    ib.session_bars = [bar("2026-10-22T17:55:00Z", 762.5, 763.0, 762.4, 762.9, volume=1000)]
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})
        wait_for(lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"

        # The candle of 13:55 closes, and can't be cached
        live(client, ib, bar("2026-10-22T18:00:00Z", 763.2, 763.3, 763.0, 763.1, volume=200))
        wait_for(lambda: any("Couldn't cache" in w for w in warnings(caplog)))
        live(client, ib, bar("2026-10-22T18:00:00Z", 763.2, 763.6, 763.0, 763.4, volume=500))
        live(client, ib, bar("2026-10-22T18:05:00Z", 763.4, 763.4, 763.2, 763.2, volume=50))
        closes = [ws.receive_json()["bar"]["close"] for _ in range(4)]

    # The last one IB had (catch_up), then each update
    assert closes == [762.9, 763.1, 763.4, 763.2]

def test_subscribing_to_a_ticker_ib_does_not_recognise_keeps_the_socket_open(
    serve, ports, ib
):
    ib.unknown_symbols.add("ZZZZ")
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        ws.send_json(
            {"type": "subscribe", "subscriptions": [{"symbol": "ZZZZ", "interval": "5m"}]}
        )
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})

        client.portal.call(until, lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"
        client.portal.call(lambda: ib.tick("SPY", last=763.53))
        assert ws.receive_json()["price"] == 763.53


def test_ws_ignores_an_invalid_subscription_and_subscribes_the_others(
    serve, ports, ib, caplog
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        ws.send_json(
            {
                "type": "subscribe",
                "subscriptions": [
                    {"symbol": 42, "interval": "5m"},
                    {"symbol": "SPY", "interval": "7m"},
                    "QQQ",
                    {"symbol": "SPY", "interval": "1m"},
                    {"symbol": "SPY", "interval": "1m"},
                    {"symbol": "QQQ", "interval": "5m"},
                    {"symbol": "  ", "interval": "5m"},
                ],
            }
        )
        client.portal.call(until, lambda: len(ib.bar_streams) == 2)
        streams = sorted((s.contract.symbol, s.barSizeSetting) for s in ib.bar_streams)

    assert streams == [("QQQ", "5 mins"), ("SPY", "1 min")]
    assert sum("Ignoring an invalid subscription" in w for w in warnings(caplog)) == 4


def test_ws_ignores_a_subscribe_message_with_no_list_and_keeps_what_it_had(
    serve, ports, ib, caplog
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json(
            {"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]}
        )
        client.portal.call(until, lambda: ib.bar_streams)

        ws.send_json({"type": "subscribe", "symbol": "QQQ", "interval": "5m"})
        ws.send_json(
            {"type": "subscribe", "subscriptions": [{"symbol": "spy ", "interval": "5m"}]}
        )
        client.portal.call(
            until, lambda: any("Ignoring an invalid" in w for w in warnings(caplog))
        )
        streams = [s.contract.symbol for s in ib.bar_streams]

    assert streams == ["SPY"] and ib.market_data_requests == ["SPY"]


def test_ws_takes_the_first_six_subscriptions_of_a_longer_list(serve, ports, ib, caplog):
    # spy is SPY again: it counts once
    symbols = ["SPY", "spy", "QQQ", "AAPL", "MSFT", "NVDA", "AMD", "TSLA", "META"]
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        ws.send_json(
            {
                "type": "subscribe",
                "subscriptions": [{"symbol": s, "interval": "5m"} for s in symbols],
            }
        )
        client.portal.call(until, lambda: len(ib.bar_streams) == 6)

    assert ib.market_data_requests == ["SPY", "QQQ", "AAPL", "MSFT", "NVDA", "AMD"]
    assert any("only the first 6" in w for w in warnings(caplog))


def test_profile_is_the_gex_per_strike_of_the_first_expiration_for_both_metrics(
    serve, ports, ib
):
    # Expirations far off, whatever today is
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20990102", "20990105"], [100])]
    for expiration in ("20990102", "20990105"):
        ib.option_data[option_key("SPY", expiration, 100, "C")] = {
            "modelGreeks": greeks(0.05, iv=0.118),
            "volume": 100.0,
            "callOpenInterest": 200.0,
            "putOpenInterest": 0.0,
        }
        ib.option_data[option_key("SPY", expiration, 100, "P")] = {
            "modelGreeks": greeks(0.04, iv=0.124),
            "volume": 100.0,
            "callOpenInterest": 0.0,
            "putOpenInterest": 300.0,
        }
    with serve(ports.listen()) as client:
        load_gex(client, "SPY")
        response = client.get("/api/profile/spy")

    profile = response.json()
    assert (profile["symbol"], profile["spot"], profile["data_mode"]) == ("SPY", 100.0, "live")
    assert [e["date"] for e in profile["expirations"]] == ["2099-01-02", "2099-01-05"]
    assert profile["discarded"] == 0
    assert profile["strikes"] == [
        {
            "strike": 100,
            "call_volume": 100,
            "put_volume": 100,
            "call_oi": 200,
            "put_oi": 300,
            "call_iv": 0.118,
            "put_iv": 0.124,
        }
    ]
    vol, oi = profile["metrics"]["VOL"], profile["metrics"]["OI"]
    assert vol["bars"] == [
        pytest.approx({"strike": 100, "net": 10_000, "call": 50_000, "put": -40_000})
    ]
    assert oi["bars"] == [
        pytest.approx({"strike": 100, "net": -20_000, "call": 100_000, "put": -120_000})
    ]


def test_profile_has_the_major_levels_and_zero_gamma_of_each_metric(serve, ports, ib):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20990102", "20990105"], [99, 100, 101])]
    # Each contract has a gamma of 0.05, so $500 of exposure at a $100 spot;
    # the volume and open interest of those traded
    traded = {(99, "C"): (0, 400), (100, "C"): (300, 100), (101, "P"): (100, 300)}
    for expiration in ("20990102", "20990105"):
        for strike in (99, 100, 101):
            for right in "CP":
                volume, oi = traded.get((strike, right), (0, 0))
                ib.option_data[option_key("SPY", expiration, strike, right)] = {
                    "modelGreeks": greeks(0.05),
                    "volume": float(volume),
                    "callOpenInterest": float(oi if right == "C" else 0),
                    "putOpenInterest": float(oi if right == "P" else 0),
                }
    with serve(ports.listen()) as client:
        load_gex(client, "SPY")
        metrics = client.get("/api/profile/SPY").json()["metrics"]

    # VOL: 99 at 0, 100 at +150,000 and 101 at −50,000
    vol = metrics["VOL"]
    assert [(m["positive"], m["negative"]) for m in vol["majors"]] == [(100, 101), (100, 101)]
    assert vol["zero_gamma"] == pytest.approx(100.75)
    # OI: 99 at +200,000, 100 at +50,000 and 101 at −150,000
    oi = metrics["OI"]
    assert [(m["positive"], m["negative"]) for m in oi["majors"]] == [(99, 101), (99, 101)]
    assert oi["zero_gamma"] == pytest.approx(100.25)


@pytest.mark.parametrize(
    "symbol, error", [("ZZZZ", "ZZZZ is not"), ("BRK A", "BRK A has no options")]
)
def test_the_profile_of_a_ticker_without_options_is_a_404(serve, ports, ib, symbol, error):
    ib.unknown_symbols.add("ZZZZ")
    ib.snapshot_data["BRK A"] = {"last": 700_000.0}
    with serve(ports.listen()) as client:
        load_gex(client, symbol)
        response = client.get(f"/api/profile/{symbol}")

    assert response.status_code == 404
    assert error in response.json()["error"]
    assert ib.market_data_log == []


def test_the_profile_of_a_ticker_the_account_has_no_market_data_for_is_a_403(
    serve, ports, ib
):
    ib.not_subscribed.add("SPX")
    ib.option_chains["SPX"] = [option_chain("SPXW", ["20990102"], [6000])]
    with serve(ports.listen()) as client:
        load_gex(client, "SPX")
        response = client.get("/api/profile/SPX")

    assert response.status_code == 403
    assert "Requested market data is not subscribed" in response.json()["error"]


def test_the_profile_of_a_ticker_ib_sends_no_price_for_is_a_503(serve, ports, ib):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20990102"], [100])]
    with serve(ports.listen()) as client:
        load_gex(client, "SPY")
        response = client.get("/api/profile/SPY")

    assert response.status_code == 503
    assert "SPY" in response.json()["error"]


def test_the_profile_of_a_ticker_ib_never_answers_for_is_a_503(
    serve, ports, ib, quick_answers
):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20990102"], [100])]
    ib.unanswered_snapshots.add("SPY")
    with serve(ports.listen()) as client:
        load_gex(client, "SPY")
        response = client.get("/api/profile/SPY")

    assert response.status_code == 503
    assert response.json()["error"] == "IB didn't answer the price of SPY in 0.05 s"


def wait_for(condition):
    for _ in range(100):
        if condition():
            return
        time.sleep(0.02)
    raise AssertionError("timed out")


def record(db_path, symbol: str = "SPY", day: int = 22, hour: int = 19) -> int:
    """Record a snapshot of symbol, as the cycle would, and return its id."""
    snapshot = snapshot_of(
        symbol, ts=datetime(2026, 10, day, hour, tzinfo=UTC), session_date=date(2026, 10, day)
    )
    return asyncio.run(Store(db_path).save(snapshot))


def test_profile_of_the_latest_snapshot_is_served_from_what_was_recorded_without_ib(
    serve, ports, db_path
):
    record(db_path, hour=18)
    newest = record(db_path, hour=19)
    # Nothing listens: IB is disconnected
    with serve(ports.free()) as client:
        response = client.get("/api/profile/spy", params={"snapshot": "latest"})

    assert response.status_code == 200
    recorded = asyncio.run(Store(db_path).load("SPY", newest))
    assert response.json() == gex_profile(recorded)
    assert response.json()["snapshot_id"] == newest


def test_profile_of_a_snapshot_by_id(serve, ports, db_path):
    first = record(db_path, hour=18)
    record(db_path, hour=19)
    with serve(ports.free()) as client:
        response = client.get("/api/profile/SPY", params={"snapshot": first})

    assert response.json()["snapshot_id"] == first


@pytest.mark.parametrize("snapshot", ["latest", "99"])
def test_profile_of_a_snapshot_not_recorded_is_a_404(serve, ports, db_path, snapshot):
    other = record(db_path, "QQQ")
    with serve(ports.free()) as client:
        response = client.get("/api/profile/SPY", params={"snapshot": snapshot})
        by_other_symbols_id = client.get("/api/profile/SPY", params={"snapshot": other})

    assert response.status_code == by_other_symbols_id.status_code == 404
    assert "SPY" in response.json()["error"]


def test_outside_regular_hours_the_profile_is_the_latest_recorded_without_asking_ib_for_options(
    serve, ports, ib, db_path
):
    # The clock is at 14:00 on the 22nd: before the open on the 23rd, say
    ib.liquid_hours["SPY"] = "20261023:0930-20261023:1600"
    record(db_path, hour=18)
    newest = record(db_path, hour=19)
    with serve(ports.listen()) as client:
        response = client.get("/api/profile/spy")

    assert response.status_code == 200
    assert response.json()["snapshot_id"] == newest
    assert ib.snapshot_requests == []
    assert ib.market_data_requests == []


def test_outside_regular_hours_a_ticker_never_recorded_is_loaded_once_frozen_and_recorded(
    serve, ports, ib, clock
):
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600;20261023:0930-20261023:1600"
    # After the close
    clock.at = datetime(2026, 10, 22, 17, 0, tzinfo=ET)
    ib.market_open = False
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [100])]
    for expiration in ("20261022", "20261023"):
        ib.option_data |= complete_data("SPY", expiration, [100])
    with serve(ports.listen()) as client:
        load_gex(client, "SPY")
        first = client.get("/api/profile/SPY").json()
        second = client.get("/api/profile/SPY").json()
        sessions = client.get("/api/sessions/SPY").json()

    assert (first["data_mode"], first["snapshot_id"] is not None) == ("frozen", True)
    assert second["snapshot_id"] == first["snapshot_id"]
    assert sessions == ["2026-10-22"]
    assert len(ib.snapshot_requests) == 1
    assert ib.market_data_type == 1


def test_while_ib_is_down_the_latest_recording_is_still_served_and_what_needs_ib_is_a_503(
    serve, ports, ib, db_path
):
    ib.connected = False
    newest = record(db_path)
    with serve(ports.free()) as client:
        load_gex(client, "QQQ")
        served = client.get("/api/profile/SPY")
        never_recorded = client.get("/api/profile/QQQ")
        candles = client.get("/api/candles/SPY")

    assert (served.status_code, served.json()["snapshot_id"]) == (200, newest)
    assert never_recorded.status_code == 503 and "error" in never_recorded.json()
    assert candles.status_code == 503 and "error" in candles.json()


def test_ib_coming_back_requests_the_spot_and_candles_of_connected_clients_again(
    serve, ports, ib
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": "SPY", "interval": "5m"}]})
        wait_for(lambda: ib.bar_streams)
        assert ws.receive_json()["type"] == "liquidity"

        # The daily restart: the connection is back at once, with none of its lines
        client.portal.call(ib.drop)
        statuses = [ws.receive_json()["ib"], ws.receive_json()["ib"]]
        wait_for(lambda: ib.bar_streams and "SPY" in ib.market_data)

        assert statuses == ["disconnected", "connected"]
        assert ib.market_data_requests == ["SPY", "SPY"]


def test_profile_snapshot_must_be_latest_or_an_id(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/profile/SPY", params={"snapshot": "oldest"}).status_code == 422


def test_sessions_are_the_dates_a_ticker_has_recordings_of(serve, ports, db_path):
    record(db_path, day=21)
    record(db_path, day=22)
    record(db_path, "QQQ", day=20)
    with serve(ports.free()) as client:
        assert client.get("/api/sessions/spy").json() == ["2026-10-21", "2026-10-22"]
        assert client.get("/api/sessions/IWM").json() == []


def test_the_session_is_the_one_in_progress_during_regular_hours(serve, ports, ib):
    # The clock is at 14:00 on Thursday the 22nd
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    with serve(ports.listen()) as client:
        assert client.get("/api/session/spy").json() == "2026-10-22"


def test_on_a_weekend_the_session_is_fridays(serve, ports, ib, clock):
    ib.liquid_hours["SPY"] = "20261023:0930-20261023:1600;20261026:0930-20261026:1600"
    clock.at = datetime(2026, 10, 24, 11, 0, tzinfo=ET)
    with serve(ports.listen()) as client:
        assert client.get("/api/session/SPY").json() == "2026-10-23"


def test_the_session_needs_ib(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/session/SPY").status_code == 503


def test_the_watchlist_is_recorded_each_cycle_with_no_client_connected(serve, ports, ib):
    # The clock is at 14:00 on the 22nd
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [100])]
    for expiration in ("20261022", "20261023"):
        ib.option_data |= complete_data("SPY", expiration, [100])
    with serve(ports.listen(), gex_cycle_seconds=0.05, gex_watchlist=("SPY",)) as client:
        sessions = []
        for _ in range(100):
            sessions = client.get("/api/sessions/SPY").json()
            if sessions:
                break
            time.sleep(0.02)

        assert sessions == ["2026-10-22"]


def test_profiles_of_a_session_are_listed_without_ib(serve, ports, db_path):
    # 14:00 and 15:00 ET
    first = record(db_path, hour=18)
    last = record(db_path, hour=19)
    record(db_path, day=21, hour=19)
    with serve(ports.free()) as client:
        response = client.get("/api/profiles/spy", params={"date": "2026-10-22"})

    assert response.status_code == 200
    assert [(p["id"], p["label"]) for p in response.json()] == [
        (last, "último"),
        (first, "14:00"),
        (first, "14:15"),
        (first, "14:30"),
        (first, "14:45"),
        (last, "15:00"),
    ]
    assert response.json()[0]["ts"] == "2026-10-22T19:00:00Z"


def test_profiles_are_of_todays_session_unless_a_date_is_given(serve, ports, db_path):
    # The clock is at 14:00 on the 22nd
    record(db_path, day=21)
    today = record(db_path, day=22)
    with serve(ports.free()) as client:
        response = client.get("/api/profiles/SPY")

    # "último", and the 15:00 mark
    assert [p["id"] for p in response.json()] == [today, today]


def test_profiles_of_a_session_with_no_recordings_are_none(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/profiles/SPY", params={"date": "2026-10-22"}).json() == []
        assert client.get("/api/profiles/SPY", params={"date": "soon"}).status_code == 422


def test_every_snapshot_of_a_session_is_listed_for_its_replay_without_ib(serve, ports, db_path):
    # 14:00 and 15:00 ET
    first = record(db_path, hour=18)
    last = record(db_path, hour=19)
    record(db_path, day=21, hour=19)
    with serve(ports.free()) as client:
        response = client.get("/api/snapshots/spy", params={"date": "2026-10-22"})

        assert response.json() == [
            {"id": first, "ts": "2026-10-22T18:00:00Z"},
            {"id": last, "ts": "2026-10-22T19:00:00Z"},
        ]
        # The clock is on the 22nd
        assert client.get("/api/snapshots/SPY").json() == response.json()
        assert client.get("/api/snapshots/QQQ").json() == []


def test_candles_of_a_past_session_end_at_its_close_and_are_not_kept_up_to_date(serve, ports, ib):
    ib.session_bars = [
        bar("2026-10-21T19:55:00Z", 760.00, 761.20, 759.50, 760.90, volume=1523400)
    ]
    with serve(ports.listen()) as client:
        response = client.get(
            "/api/candles/SPY", params={"interval": "5m", "date": "2026-10-21"}
        )

    assert response.json() == [
        {
            "time": 1792612500,
            "open": 760.00,
            "high": 761.20,
            "low": 759.50,
            "close": 760.90,
            "volume": 1523400,
        }
    ]
    [request] = ib.historical_requests
    assert request.endDateTime == "20261021-20:00:00"
    assert request.barSizeSetting == "5 mins"
    assert (request.useRTH, request.keepUpToDate, request.formatDate) == (True, False, 2)


def test_candles_with_no_date_are_of_the_session_in_progress(serve, ports, ib):
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})

    assert [r.endDateTime for r in ib.historical_requests] == [""]


def test_candles_of_a_session_must_be_a_date(serve, ports):
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/SPY", params={"interval": "5m", "date": "x"})

    assert response.status_code == 422


def test_search_lists_the_us_stocks_with_options_ib_finds(serve, ports, ib):
    ib.matching_symbols = [
        description("AAPL", "APPLE INC", "NASDAQ"),
        description("AAPL", "APPLE INC-CDR", "AEQLIT", currency="CAD"),
        description("APLE", "APPLE HOSPITALITY REIT INC", "NYSE", derivatives=()),
        description("AAPL", "APPLE INC", "MEXI", sec_type="IND"),
        description("AAPL", "", "", sec_type="FUT", derivatives=("FOP",)),
    ]
    with serve(ports.listen()) as client:
        response = client.get("/api/search", params={"q": "apple"})

    assert response.json() == [
        {"symbol": "AAPL", "name": "APPLE INC", "kind": "stock", "exchange": "NASDAQ"}
    ]
    assert ib.symbol_searches == ["apple"]


def test_search_lists_a_symbol_ib_finds_twice_once(serve, ports, ib):
    ib.matching_symbols = [
        description("SPY", "SPDR S&P 500 ETF TRUST", "ARCA"),
        description("SPY", "SPDR S&P 500 ETF TRUST", "BATS"),
    ]
    with serve(ports.listen()) as client:
        response = client.get("/api/search", params={"q": "spy"})

    assert response.json() == [
        {"symbol": "SPY", "name": "SPDR S&P 500 ETF TRUST", "kind": "stock", "exchange": "ARCA"}
    ]


def test_search_lists_first_the_indices_whose_symbol_starts_with_the_query(serve, ports, ib):
    ib.matching_symbols = [description("SPY", "SPDR S&P 500 ETF TRUST", "ARCA")]
    with serve(ports.listen()) as client:
        sp = client.get("/api/search", params={"q": "SP"}).json()
        r = client.get("/api/search", params={"q": "r"}).json()

    assert [(m["symbol"], m["kind"]) for m in sp] == [("SPX", "index"), ("SPY", "stock")]
    assert sp[0] == {"symbol": "SPX", "name": "S&P 500", "kind": "index", "exchange": "CBOE"}
    assert r[0] == {"symbol": "RUT", "name": "Russell 2000", "kind": "index", "exchange": "RUSSELL"}


def test_search_for_nothing_lists_nothing_and_asks_ib_nothing(serve, ports, ib):
    ib.matching_symbols = [description("SPY", "SPDR S&P 500 ETF TRUST", "ARCA")]
    with serve(ports.listen()) as client:
        assert client.get("/api/search").json() == []
        assert client.get("/api/search", params={"q": "  "}).json() == []

    assert ib.symbol_searches == []


def test_search_while_ib_is_disconnected_is_a_503(serve, ports, ib):
    with serve(ports.free()) as client:
        response = client.get("/api/search", params={"q": "spy"})

    assert response.status_code == 503
    assert response.json()["error"]
    assert ib.symbol_searches == []


def test_search_for_nothing_lists_nothing_while_ib_is_disconnected(serve, ports):
    with serve(ports.free()) as client:
        response = client.get("/api/search", params={"q": " "})

    assert (response.status_code, response.json()) == (200, [])


def test_search_ib_does_not_answer_is_a_503(serve, ports, ib):
    ib.matching_symbols = None
    with serve(ports.listen()) as client:
        response = client.get("/api/search", params={"q": "spy"})

    assert response.status_code == 503
    assert "search" in response.json()["error"]


def test_search_asks_ib_one_search_at_a_time(serve, ports, ib):
    # IB takes no new search until it has answered the one before
    ib.matching_symbols = [description("SPY", "SPDR S&P 500 ETF TRUST", "ARCA")]
    ib.search_seconds = 0.1
    with serve(ports.listen()) as client, ThreadPoolExecutor() as pool:
        searches = [pool.submit(client.get, "/api/search", params={"q": q}) for q in ("s", "sp")]
        responses = [search.result() for search in searches]

    assert [r.status_code for r in responses] == [200, 200]
    assert sorted(ib.symbol_searches) == ["s", "sp"]
    assert ib.most_searches_in_flight == 1


# Drawings (spec 15), kept without IB: each by the browser's id for it
LINE = "0b7c6f3e-2d0a-4c55-9e3e-5f1a2b3c4d5e"
OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"


def test_drawings_are_saved_and_listed_with_ib_down(serve, ports):
    with serve(ports.free()) as client:
        before = client.get("/api/drawings/SPY")
        saved = client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 763.53})
        listed = client.get("/api/drawings/SPY")

    assert (before.status_code, before.json()) == (200, [])
    assert saved.status_code == 204
    assert listed.json() == [{"id": LINE, "kind": "hline", "price": 763.53}]


def test_a_contracts_drawings_are_kept_apart_from_its_underlyings(serve, ports):
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 763.53})
        client.put(f"/api/drawings/opt:123456/{OTHER}", json={"kind": "hline", "price": 4.2})
        spy = client.get("/api/drawings/SPY").json()
        option = client.get("/api/drawings/opt:123456").json()
        client.delete("/api/drawings/opt:123456")
        after = client.get("/api/drawings/opt:123456").json()
        spy_after = client.get("/api/drawings/SPY").json()

    assert spy == [{"id": LINE, "kind": "hline", "price": 763.53}]
    assert option == [{"id": OTHER, "kind": "hline", "price": 4.2}]
    assert after == []
    assert spy_after == spy


def test_a_drawing_keeps_its_color_and_one_outside_the_palette_is_refused(serve, ports):
    with serve(ports.free()) as client:
        bad = client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 1, "color": "#ff0000"})
        saved = client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 763.53, "color": "red"})
        listed = client.get("/api/drawings/SPY")

    assert bad.status_code == 422
    assert saved.status_code == 204
    assert listed.json() == [{"id": LINE, "kind": "hline", "price": 763.53, "color": "red"}]


def test_a_drawing_keeps_its_width_stroke_and_lock_and_refuses_others(serve, ports):
    styled = {"kind": "hline", "price": 763.53, "width": 3, "style": "dashed", "locked": True}
    with serve(ports.free()) as client:
        bad_width = client.put(f"/api/drawings/SPY/{LINE}", json={**styled, "width": 9})
        bad_style = client.put(f"/api/drawings/SPY/{LINE}", json={**styled, "style": "wavy"})
        saved = client.put(f"/api/drawings/SPY/{LINE}", json=styled)
        listed = client.get("/api/drawings/SPY")

    assert (bad_width.status_code, bad_style.status_code) == (422, 422)
    assert saved.status_code == 204
    assert listed.json() == [{"id": LINE, **styled}]


def test_a_trend_line_is_saved_and_comes_back_the_same(serve, ports):
    # Its second point in the future, past the last candle
    trend = {
        "kind": "trend",
        "points": [
            {"time": 1_793_455_200, "price": 760.25},
            {"time": 1_793_545_500, "price": 768.5},
        ],
    }
    with serve(ports.free()) as client:
        saved = client.put(f"/api/drawings/SPY/{LINE}", json=trend)
        listed = client.get("/api/drawings/SPY")

    assert saved.status_code == 204
    assert listed.json() == [{"id": LINE, **trend, "extended": False}]


def test_a_rectangle_is_saved_and_comes_back_the_same(serve, ports):
    rect = {
        "kind": "rect",
        "points": [
            {"time": 1_793_455_200, "price": 760.25},
            {"time": 1_793_545_500, "price": 768.5},
        ],
    }
    with serve(ports.free()) as client:
        saved = client.put(f"/api/drawings/SPY/{LINE}", json=rect)
        listed = client.get("/api/drawings/SPY")

    assert saved.status_code == 204
    assert listed.json() == [{"id": LINE, **rect, "extended": False}]


def test_a_stretched_rectangle_comes_back_stretched(serve, ports):
    rect = {
        "kind": "rect",
        "points": [
            {"time": 1_793_455_200, "price": 760.25},
            {"time": 1_793_545_500, "price": 768.5},
        ],
        "extended": True,
    }
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/SPY/{LINE}", json=rect)
        listed = client.get("/api/drawings/SPY")

    assert listed.json() == [{"id": LINE, **rect}]


@pytest.mark.parametrize(
    "points",
    [
        [{"time": 1, "price": 1.0}],
        [{"time": 1, "price": 1.0}] * 3,
        [{"time": 1, "price": 1.0}, {"time": 2, "price": "inf"}],
    ],
)
def test_a_rectangle_without_two_finite_corners_is_refused(serve, ports, points):
    with serve(ports.free()) as client:
        saved = client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "rect", "points": points})
        listed = client.get("/api/drawings/SPY")

    assert saved.status_code == 422
    assert listed.json() == []


@pytest.mark.parametrize(
    "position",
    [
        # Its end in the future, past the last candle
        {
            "kind": "long",
            "entry": 763.53,
            "stop": 762.33,
            "target": 765.93,
            "start": 1_793_455_200,
            "end": 1_793_461_200,
        },
        {
            "kind": "short",
            "entry": 763.53,
            "stop": 764.73,
            "target": 761.13,
            "start": 1_793_455_200,
            "end": 1_793_461_200,
            "onCandle": True,
            "locked": True,
        },
    ],
)
def test_a_position_is_saved_and_comes_back_the_same(serve, ports, position):
    with serve(ports.free()) as client:
        saved = client.put(f"/api/drawings/SPY/{LINE}", json=position)
        listed = client.get("/api/drawings/SPY")

    assert saved.status_code == 204
    assert listed.json() == [{"id": LINE, **position}]


def test_a_drawing_saved_again_is_replaced_and_the_ticker_is_normalised(serve, ports):
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/spy/{LINE}", json={"kind": "hline", "price": 1.0})
        client.put(f"/api/drawings/SPY/{OTHER}", json={"kind": "hline", "price": 2.0})
        client.put(f"/api/drawings/ spy /{LINE}", json={"kind": "hline", "price": 1.5})

        assert client.get("/api/drawings/Spy").json() == [
            {"id": LINE, "kind": "hline", "price": 1.5},
            {"id": OTHER, "kind": "hline", "price": 2.0},
        ]
        assert client.get("/api/drawings/QQQ").json() == []


def test_a_drawing_is_deleted_and_one_that_isnt_there_too(serve, ports):
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 1.0})
        client.put(f"/api/drawings/SPY/{OTHER}", json={"kind": "hline", "price": 2.0})

        deleted = client.delete(f"/api/drawings/spy/{LINE}")
        again = client.delete(f"/api/drawings/SPY/{LINE}")

        assert (deleted.status_code, again.status_code) == (204, 204)
        assert [d["id"] for d in client.get("/api/drawings/SPY").json()] == [OTHER]


def test_all_of_a_tickers_drawings_are_deleted_and_no_others(serve, ports):
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 1.0})
        client.put(f"/api/drawings/QQQ/{OTHER}", json={"kind": "hline", "price": 2.0})

        deleted = client.delete("/api/drawings/spy")

        assert deleted.status_code == 204
        assert client.get("/api/drawings/SPY").json() == []
        assert [d["id"] for d in client.get("/api/drawings/QQQ").json()] == [OTHER]


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "circle", "price": 1.0},
        {"kind": "hline"},
        {"kind": "hline", "price": "high"},
        {"price": 1.0},
        {"kind": "trend", "points": [{"time": 1_793_455_200, "price": 760.25}]},
        {
            "kind": "trend",
            "points": [{"time": 1_793_455_200, "price": 760.25}] * 3,
        },
        {"kind": "trend", "points": [{"price": 760.25}, {"time": 1_793_455_200, "price": 1.0}]},
        {"kind": "trend", "price": 760.25},
        {
            "kind": "long",
            "entry": 763.53,
            "target": 765.93,
            "start": 1_793_455_200,
            "end": 1_793_461_200,
        },
        {
            "kind": "short",
            "entry": 763.53,
            "stop": 764.73,
            "target": 761.13,
            "start": 1_793_455_200,
        },
    ],
)
def test_a_body_that_isnt_a_drawing_is_a_422_and_saves_nothing(serve, ports, body):
    with serve(ports.free()) as client:
        response = client.put(f"/api/drawings/SPY/{LINE}", json=body)

        assert response.status_code == 422
        assert client.get("/api/drawings/SPY").json() == []


def test_a_drawing_id_that_isnt_a_uuid_is_a_422_to_save(serve, ports):
    with serve(ports.free()) as client:
        response = client.put("/api/drawings/SPY/line-1", json={"kind": "hline", "price": 1.0})

    assert response.status_code == 422


def test_deleting_a_drawing_by_an_id_that_isnt_a_uuid_is_a_204_too(serve, ports):
    # No drawing has it, so there's none to delete: like any id that isn't there
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/SPY/{LINE}", json={"kind": "hline", "price": 1.0})

        response = client.delete("/api/drawings/SPY/line-1")

        assert response.status_code == 204
        assert [d["id"] for d in client.get("/api/drawings/SPY").json()] == [LINE]


def test_a_drawing_is_deleted_by_its_id_spelled_as_it_was_saved(serve, ports):
    # Saving takes a UUID in any spelling, as the same id
    with serve(ports.free()) as client:
        client.put(f"/api/drawings/SPY/{LINE.upper()}", json={"kind": "hline", "price": 1.0})

        response = client.delete(f"/api/drawings/SPY/{LINE.upper()}")

        assert response.status_code == 204
        assert client.get("/api/drawings/SPY").json() == []


def with_account(ib):
    """IB has sent the paper account's balances."""
    ib.set_account_value("NetLiquidationByCurrency", "2576.40")
    ib.set_account_value("CashBalance", "2576.40")
    ib.set_account_value("BuyingPower", "17175.10", currency="USD")


def test_the_account_is_a_503_while_nothing_is_known_of_it(serve, ports):
    with serve(ports.free()) as client:
        response = client.get("/api/account")

    assert response.status_code == 503
    assert "error" in response.json()


def test_the_account_is_served_once_ib_has_sent_it(serve, ports, ib):
    with_account(ib)
    with serve(ports.listen()) as client:
        client.portal.call(until, lambda: len(ib.account_log) == 2)

        response = client.get("/api/account")

    assert response.status_code == 200
    assert response.json() | {"daily_pnl_pct": None} == {
        "type": "account",
        "available": True,
        "stale": False,
        "account": "DU815011",
        "mode": "paper",
        "accounts": 1,
        "currency": "USD",
        "net_liquidation": 2576.40,
        "cash": 2576.40,
        "buying_power": 17175.10,
        "available_funds": None,
        "daily_pnl": None,
        "daily_pnl_pct": None,
        "positions": [],
        "orders": [],
        "trades": [],
    }


def test_a_client_that_watches_the_account_is_sent_it_and_each_change(serve, ports, ib):
    with_account(ib)
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "status"
        client.portal.call(until, lambda: len(ib.account_log) == 2)

        ws.send_json({"type": "watch_account"})
        assert ws.receive_json()["net_liquidation"] == 2576.40
        # Its Managed Trails come with it (spec 74)
        assert ws.receive_json() == {"type": "trails", "trails": []}
        # ... and how its Trading Brake is (spec 80)
        assert ws.receive_json()["type"] == "brake"

        client.portal.call(lambda: ib.set_account_value("CashBalance", "10"))
        assert ws.receive_json()["cash"] == 10


def test_a_client_that_doesnt_watch_the_account_is_sent_nothing_of_it(serve, ports, ib):
    with_account(ib)
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        client.portal.call(until, lambda: len(ib.account_log) == 2)
        client.portal.call(lambda: ib.set_account_value("CashBalance", "10"))

        client.portal.call(ib.drop)

        # The next message is IB's status, not the account's
        assert ws.receive_json()["type"] == "status"


def test_the_account_is_stale_while_ib_is_down_and_fresh_when_it_returns(serve, ports, ib):
    with_account(ib)
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        client.portal.call(until, lambda: len(ib.account_log) == 2)
        ws.send_json({"type": "watch_account"})
        assert ws.receive_json()["stale"] is False

        client.portal.call(ib.drop)  # on the app's event loop, as IB would

        accounts = []
        while len(accounts) < 2:
            message = ws.receive_json()
            if message["type"] == "account":
                accounts.append(message)
        assert [m["stale"] for m in accounts] == [True, False]
        assert len(ib.account_log) == 4


def test_the_account_holds_the_holdings_and_orders_with_their_underlying(serve, ports, ib):
    spy_call = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)
    with_account(ib)
    ib.set_holding(spy_call, 2, market_price=3.5, average_cost=300)
    ib.open_orders = [make_trade(spy_call, "SELL", 2, "LMT", limit=4.2, perm_id=7)]
    with serve(ports.listen()) as client:
        client.portal.call(until, lambda: ib.open_orders_requests >= 1)

        message = client.get("/api/account").json()

    assert [row["underlying"] for row in message["positions"]] == ["SPY"]
    assert [row["underlying"] for row in message["orders"]] == ["SPY"]


def test_reconnect_reports_the_status_after_trying_now(serve, ports):
    port = ports.free()
    with serve(port) as client:
        assert client.get("/api/health").json()["ib"] == "disconnected"
        ports.listen(port)  # TWS starts

        assert client.post("/api/ib/reconnect").json() == {"ib": "connected"}
        assert client.get("/api/health").json()["ib"] == "connected"


def test_reconnect_with_ib_still_down_says_so(serve, ports):
    with serve(ports.free()) as client:
        assert client.post("/api/ib/reconnect").json() == {"ib": "disconnected"}


# The watchlist (spec 23), kept without IB


def test_the_watchlist_is_added_to_moved_and_removed(serve, ports):
    with serve(ports.listen()) as client:
        empty = client.get("/api/watchlist")
        added = [client.put(f"/api/watchlist/{s}").status_code for s in ("spy", "QQQ", "AAPL")]
        again = client.put("/api/watchlist/SPY")
        moved = client.put("/api/watchlist/AAPL?position=0")
        listed = client.get("/api/watchlist")
        removed = client.delete("/api/watchlist/qqq")
        gone = client.delete("/api/watchlist/NVDA")
        after = client.get("/api/watchlist")

    assert (empty.status_code, empty.json()) == (200, [])
    assert added == [204, 204, 204]
    assert (again.status_code, moved.status_code) == (204, 204)
    assert listed.json() == ["AAPL", "SPY", "QQQ"]
    assert (removed.status_code, gone.status_code) == (204, 204)
    assert after.json() == ["AAPL", "SPY"]


def test_the_list_is_read_and_removed_from_with_ib_down(serve, ports):
    with serve(ports.listen()) as client:
        client.put("/api/watchlist/SPY")
    with serve(ports.free()) as client:
        listed = client.get("/api/watchlist").json()
        removed = client.delete("/api/watchlist/SPY")
        after = client.get("/api/watchlist").json()

    assert (listed, removed.status_code, after) == (["SPY"], 204, [])


def test_an_unknown_ticker_is_a_404_and_is_not_added(serve, ports, ib):
    ib.unknown_symbols.add("ZZZZ")
    with serve(ports.listen()) as client:
        refused = client.put("/api/watchlist/zzzz")
        listed = client.get("/api/watchlist").json()

    assert refused.status_code == 404
    assert "ZZZZ" in refused.json()["error"]
    assert listed == []


def test_adding_with_ib_down_is_a_503_and_leaves_the_list(serve, ports):
    with serve(ports.free()) as client:
        refused = client.put("/api/watchlist/SPY")
        listed = client.get("/api/watchlist").json()

    assert refused.status_code == 503
    assert listed == []


def test_a_symbol_in_the_list_is_not_asked_of_ib_again(serve, ports, ib):
    with serve(ports.listen()) as client:
        client.put("/api/watchlist/SPY")
        asked = len(ib.qualify_requests)
        again = client.put("/api/watchlist/spy")

    assert again.status_code == 204
    assert len(ib.qualify_requests) == asked


def test_indices_are_added(serve, ports):
    with serve(ports.listen()) as client:
        added = [client.put(f"/api/watchlist/{s}").status_code for s in ("SPX", "NDX", "RUT")]
        listed = client.get("/api/watchlist").json()

    assert added == [204, 204, 204]
    assert listed == ["SPX", "NDX", "RUT"]


def test_the_31st_symbol_is_refused_with_a_409(serve, ports):
    with serve(ports.listen()) as client:
        for number in range(30):
            assert client.put(f"/api/watchlist/T{number}").status_code == 204
        full = client.put("/api/watchlist/EXTRA")
        again = client.put("/api/watchlist/T3")
        listed = client.get("/api/watchlist").json()

    assert full.status_code == 409
    assert full.json() == {"error": "Watchlist full"}
    assert again.status_code == 204
    assert len(listed) == 30 and "EXTRA" not in listed


def test_a_bad_watchlist_position_is_a_422(serve, ports):
    with serve(ports.free()) as client:
        refused = client.put("/api/watchlist/SPY?position=-1")

    assert refused.status_code == 422


def test_a_client_that_watches_the_watchlist_is_sent_its_quotes_and_holds_its_lines(
    serve, ports, ib
):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "status"
        client.put("/api/watchlist/SPY")

        ws.send_json({"type": "watch_watchlist"})
        first = ws.receive_json()
        client.put("/api/watchlist/QQQ")
        client.portal.call(until, lambda: "+QQQ" in ib.market_data_log)
        client.portal.call(lambda: ib.tick("SPY", last=763.5, close=760.0))
        quotes = []
        while not quotes or quotes[-1]["quotes"][0]["last"] is None:
            quotes.append(ws.receive_json())
        ws.send_json({"type": "unwatch_watchlist"})
        client.portal.call(until, lambda: ib.market_data_log[-2:] == ["-SPY", "-QQQ"])

    assert first == {
        "type": "watchlist",
        "stale": False,
        "quotes": [{"symbol": "SPY", "last": None, "prev_close": None, "subscribed": True}],
    }
    assert quotes[-1]["quotes"][0] == {
        "symbol": "SPY",
        "last": 763.5,
        "prev_close": 760.0,
        "subscribed": True,
    }
    assert ib.market_data_log[:2] == ["+SPY", "+QQQ"]


def test_a_client_that_closes_leaves_the_watchlists_lines_released(serve, ports, ib):
    with serve(ports.listen()) as client:
        client.put("/api/watchlist/SPY")
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()
            ws.send_json({"type": "watch_watchlist"})
            ws.receive_json()

        client.portal.call(until, lambda: ib.market_data_log == ["+SPY", "-SPY"])


def test_the_quotes_are_stale_while_ib_is_down_and_live_when_it_returns(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        client.put("/api/watchlist/SPY")
        ws.send_json({"type": "watch_watchlist"})
        assert ws.receive_json()["stale"] is False

        client.portal.call(ib.drop)

        quotes = []
        while len(quotes) < 2:
            message = ws.receive_json()
            if message["type"] == "watchlist":
                quotes.append(message)
        assert [m["stale"] for m in quotes] == [True, False]


def test_a_position_is_kept_under_a_uuid_only(serve, ports):
    body = {"kind": "long", "entry": 101.0, "stop": 100.0, "target": 103.0, "start": 1, "end": 2}
    with serve(ports.free()) as client:
        refused = client.put("/api/drawings/SPY/entry:900:756733", json=body)
        saved = client.put(f"/api/drawings/SPY/{LINE}", json=body)

    assert refused.status_code == 422
    assert saved.status_code == 204
