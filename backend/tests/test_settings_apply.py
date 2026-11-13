"""Each setting reaches the part that uses it, when spec 24's table says
(ticket 05): driven through PUT /api/settings."""

import asyncio
import logging

import pytest
from conftest import NOW, complete_data, load_gex, option_chain, until
from test_chain import EXPIRATIONS, STRIKES, with_iv
from test_api import wait_for
from test_liquidity import HOURS

REGULAR_HOURS = "20261022:0930-20261022:1600;20261023:0930-20261023:1600"


def put(client, **overrides):
    response = client.put("/api/settings", json=overrides)
    assert response.status_code == 204
    return response


def spy_options(ib, strikes=(99, 100, 101)):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", list(EXPIRATIONS), list(strikes))]
    for expiration in EXPIRATIONS:
        ib.option_data |= complete_data("SPY", expiration, list(strikes))


def options_asked(ib) -> int:
    return len({e[1:] for e in ib.market_data_log if e[0] == "+"} - {"SPY"})


# Connection


def test_a_new_client_id_reconnects_at_once_with_it(serve, ports, ib):
    port = ports.listen()
    with serve(port) as client:
        put(client, ib_client_id=22)
        client.portal.call(until, lambda: len(ib.connections) == 2)

        assert ib.connections == [("127.0.0.1", port, 11), ("127.0.0.1", port, 22)]


def test_a_new_host_reconnects_to_it(serve, ports, ib):
    port = ports.listen()
    with serve(port) as client:
        put(client, ib_host="localhost")
        client.portal.call(until, lambda: len(ib.connections) == 2)

        assert ib.connections[-1][0] == "localhost"


def test_an_override_that_does_not_connect_stays_and_reconnect_still_works(
    serve, ports, ib, waits
):
    port = ports.listen()
    with serve(port) as client:
        ib.rejects = 1000
        put(client, ib_client_id=22)
        client.portal.call(until, lambda: len(waits) >= 2)
        assert client.get("/api/settings").json()["effective"]["ib_client_id"] == 22

        ib.rejects = 0
        assert client.post("/api/ib/reconnect").json() == {"ib": "connected"}
        assert ib.connections[-1] == ("127.0.0.1", port, 22)


def test_other_settings_and_the_same_connection_settings_do_not_reconnect(serve, ports, ib):
    with serve(ports.listen()) as client:
        put(client, ib_client_id=11, gex_batch_size=10)
        client.portal.call(asyncio.sleep, 0.1)

        assert len(ib.connections) == 1


def test_clearing_the_overrides_returns_to_the_environments_client_id(serve, ports, ib):
    with serve(ports.listen()) as client:
        put(client, ib_client_id=22)
        client.portal.call(until, lambda: len(ib.connections) == 2)
        put(client)
        client.portal.call(until, lambda: len(ib.connections) == 3)

        assert ib.connections[-1][2] == 11


# GEX recording


def test_a_new_recorded_watchlist_starts_a_cycle_at_once(serve, ports, ib):
    spy_options(ib)
    with serve(ports.listen(), gex_cycle_seconds=3600, gex_batch_timeout=0.05) as client:
        client.portal.call(asyncio.sleep, 0.2)
        assert client.get("/api/sessions/SPY").json() == []

        put(client, gex_watchlist=["spy"])
        wait_for(lambda: client.get("/api/sessions/SPY").json() != [])
        assert client.get("/api/sessions/SPY").json() == ["2026-10-22"]


def test_a_changed_gex_setting_starts_a_cycle_at_once(serve, ports, ib):
    spy_options(ib)
    with serve(
        ports.listen(), gex_watchlist=("SPY",), gex_cycle_seconds=3600, gex_batch_timeout=0.05
    ) as client:
        wait_for(lambda: client.get("/api/sessions/SPY").json() != [])
        before = options_asked(ib)
        ib.market_data_log.clear()

        put(client, gex_batch_size=10)
        wait_for(lambda: options_asked(ib) > 0)
        assert before > 0


def test_a_set_equal_to_the_one_in_force_or_only_a_log_level_starts_nothing(serve, ports, ib):
    spy_options(ib)
    with serve(
        ports.listen(), gex_watchlist=("SPY",), gex_cycle_seconds=3600, gex_batch_timeout=0.05
    ) as client:
        wait_for(lambda: client.get("/api/sessions/SPY").json() != [])
        ib.market_data_log.clear()

        put(client, gex_batch_size=client.get("/api/settings").json()["effective"]["gex_batch_size"])
        put(client, log_level="DEBUG")
        put(client)
        client.portal.call(asyncio.sleep, 0.3)

        assert ib.market_data_log == []


def test_the_next_snapshot_uses_the_new_batch_size(serve, ports, ib):
    spy_options(ib)
    with serve(ports.listen(), gex_batch_timeout=0.05) as client:
        load_gex(client, "SPY")
        put(client, gex_batch_size=4)
        assert client.get("/api/profile/SPY").status_code == 200

    # 2 expirations x 3 strikes x 2 rights, in batches of 4
    assert options_asked(ib) == 12
    sizes, run = [], 0
    for entry in ib.market_data_log:
        if entry[0] == "+":
            run += 1
        elif run:
            sizes.append(run)
            run = 0
    assert max(sizes) <= 4


def test_the_next_snapshot_uses_the_new_strike_window(serve, ports, ib):
    spy_options(ib, strikes=range(90, 111))
    with serve(ports.listen(), gex_batch_timeout=0.05) as client:
        load_gex(client, "SPY")
        put(client, gex_strike_window_pct=1)
        client.get("/api/profile/SPY")

    # Narrower than the 3 % window's 91 to 109, down to the nearest strikes
    assert 0 < options_asked(ib) < 2 * 2 * 7


def test_the_next_snapshot_uses_the_new_expected_move_multiple(serve, ports, ib):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", list(EXPIRATIONS), STRIKES)]
    with_iv(ib, 0.2)
    with serve(ports.listen(), gex_batch_timeout=0.05) as client:
        load_gex(client, "SPY")
        client.get("/api/profile/SPY")
        ib.market_data_log.clear()
        client.get("/api/profile/SPY")
        wide = options_asked(ib)
        put(client, gex_em_multiple=0.5)
        # What was remembered of the expected moves is forgotten: the first
        # snapshot is wide again, the next one narrow
        client.get("/api/profile/SPY")
        ib.market_data_log.clear()
        client.get("/api/profile/SPY")

    assert 0 < options_asked(ib) < wide


# Candles


def test_a_new_history_is_loaded_again_from_ib(serve, ports, ib):
    ib.liquid_hours["SPY"] = REGULAR_HOURS
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        assert ib.historical_requests[-1].durationStr == "20 D"

        put(client, candle_history_sessions=5)
        client.get("/api/candles/SPY", params={"interval": "5m"})

    assert ib.historical_requests[-1].durationStr == "5 D"


# Liquidity


@pytest.fixture
def closed_market(ib, clock):
    ib.liquid_hours["SPY"] = HOURS
    clock.at = NOW.replace(hour=8)


def test_a_new_watchlist_opens_its_streams_with_the_new_depth_at_once(
    serve, ports, ib, clock
):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen(), liq_watchlist=("SPY",), gex_cycle_seconds=0.05) as client:
        client.portal.call(until, lambda: "SPY" in ib.depth)

        put(client, liq_watchlist=["QQQ"], liq_depth_rows=10)
        client.portal.call(until, lambda: "QQQ" in ib.depth and "SPY" not in ib.depth)

        assert ib.depth_log == ["+SPY 50", "-SPY", "+QQQ 10"]


def test_new_depth_rows_reopen_the_open_streams(serve, ports, ib):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen(), liq_watchlist=("SPY",), gex_cycle_seconds=0.05) as client:
        client.portal.call(until, lambda: "SPY" in ib.depth)
        put(client, liq_depth_rows=10)
        client.portal.call(until, lambda: len(ib.depth_log) == 3)

        assert ib.depth_log == ["+SPY 50", "-SPY", "+SPY 10"]


def test_a_new_sampling_reopens_the_open_streams_and_an_equal_one_does_not(serve, ports, ib):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen(), liq_watchlist=("SPY",), gex_cycle_seconds=0.05) as client:
        client.portal.call(until, lambda: "SPY" in ib.depth)
        put(client, liq_sample_seconds=2)
        client.portal.call(asyncio.sleep, 0.2)
        assert ib.depth_log == ["+SPY 50"]

        put(client, liq_sample_seconds=5)
        client.portal.call(until, lambda: len(ib.depth_log) == 3)


def test_clearing_returns_the_streams_to_the_environments_depth(serve, ports, ib):
    ib.liquid_hours["SPY"] = HOURS
    with serve(ports.listen(), liq_watchlist=("SPY",), gex_cycle_seconds=0.05) as client:
        client.portal.call(until, lambda: "SPY" in ib.depth)
        put(client, liq_depth_rows=10)
        client.portal.call(until, lambda: len(ib.depth_log) == 3)
        put(client)
        client.portal.call(until, lambda: len(ib.depth_log) == 5)

        assert ib.depth_log[-1] == "+SPY 50"


# The page


def settings_heard(ws, kept=3):
    """The "settings" messages among the next messages heard: with the three
    puts before it, the kept state's rows (one for each applied change) come
    too."""
    heard = []
    for _ in range(kept + 1):
        message = ws.receive_json()
        if message["type"] == "settings":
            heard.append(message)
            break
    return heard


def test_every_connected_page_hears_of_an_applied_change_and_of_no_other(serve, ports, ib):
    with serve(ports.listen()) as client:
        with client.websocket_connect("/ws") as first, client.websocket_connect("/ws") as second:
            first.receive_json()
            second.receive_json()

            put(client, log_level="DEBUG")
            put(client, gex_batch_size=client.get("/api/settings").json()["effective"]["gex_batch_size"])
            put(client, candle_history_sessions=5)

            # (each put also tells the pages the kept state's row, which isn't of interest here)
            assert settings_heard(first) == [{"type": "settings"}]
            assert settings_heard(second) == [{"type": "settings"}]
            put(client)
            assert settings_heard(first) == [{"type": "settings"}]


# Logging


def test_the_log_level_changes_at_once_and_clearing_restores_it(serve, ports, caplog):
    root = logging.getLogger()
    before = root.level
    try:
        with serve(ports.listen(), log_level="WARNING") as client:
            put(client, log_level="DEBUG")
            assert root.level == logging.DEBUG
            with caplog.at_level(logging.DEBUG):
                logging.getLogger("x").debug("visible now")
            assert "visible now" in caplog.text

            put(client)
            assert root.level == logging.WARNING
    finally:
        root.setLevel(before)
