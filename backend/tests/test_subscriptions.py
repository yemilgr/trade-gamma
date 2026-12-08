"""What each WebSocket client watches, and the IB streams it shares with others."""

import asyncio
from datetime import UTC, datetime

import pytest
from conftest import bar, until

from src.candles import CandleCache
from src.contracts import Contracts
from src.store import Store
from src.subscriptions import Subscriptions


@pytest.fixture
def subscriptions(ib, tmp_path):
    contracts = Contracts(ib, strike_window_pct=3, em_multiple=2)
    cache = CandleCache(ib, Store(tmp_path / "tradegamma.sqlite"), contracts, history_sessions=20)
    return Subscriptions(ib, contracts, cache)


def of_type(kind: str, messages: list[dict]) -> list[dict]:
    return [message for message in messages if message["type"] == kind]


async def test_a_client_gets_each_update_of_the_candle_in_progress(subscriptions, ib):
    client = []

    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)
    [stream] = ib.bar_streams
    ib.update_bar(
        stream, bar("2026-10-22T19:55:00Z", 763.10, 763.60, 763.00, 763.53, volume=2361)
    )

    assert of_type("candle", client) == [
        {
            "type": "candle",
            "symbol": "SPY",
            "interval": "5m",
            "bar": {
                "time": 1792698900,
                "open": 763.10,
                "high": 763.60,
                "low": 763.00,
                "close": 763.53,
                "volume": 2361,
            },
        }
    ]


async def test_a_client_gets_the_spot_each_time_it_changes(subscriptions, ib):
    client = []

    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    ib.tick("SPY", at=datetime(2026, 10, 22, 19, 44, tzinfo=UTC), last=763.53)
    ib.tick("SPY", bid=763.50, bidSize=300)  # the last price, so the spot, stays
    ib.tick("SPY", last=763.60)

    first, second = of_type("spot", client)
    assert first == {
        "type": "spot",
        "symbol": "SPY",
        "price": 763.53,
        "ts": "2026-10-22T19:44:00Z",
    }
    assert second["price"] == 763.60


async def test_clients_watching_the_same_ticker_and_interval_share_ibs_streams(
    subscriptions, ib
):
    first, second = [], []

    await subscriptions.subscribe(first.append, [("SPY", "5m")])
    await subscriptions.subscribe(second.append, [("spy", "5m")])
    await until(lambda: ib.bar_streams)
    ib.tick("SPY", last=763.53)
    ib.update_bar(ib.bar_streams[0], bar("2026-10-22T19:55:00Z", 763.1, 763.6, 763, 763.5))

    assert ib.market_data_requests == ["SPY"]
    assert len(ib.historical_requests) == 1
    assert first == second
    assert [message["type"] for message in first] == ["liquidity", "spot", "candle"]


async def test_ibs_streams_are_cancelled_once_their_last_client_leaves(
    subscriptions, ib
):
    first, second = [].append, [].append
    await subscriptions.subscribe(first, [("SPY", "5m")])
    await subscriptions.subscribe(second, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)

    subscriptions.unsubscribe(first)
    assert list(ib.market_data) == ["SPY"] and len(ib.bar_streams) == 1

    subscriptions.unsubscribe(second)
    assert ib.market_data == {} and ib.bar_streams == []


async def test_changing_interval_replaces_the_candle_stream_and_keeps_the_spot_line(
    subscriptions, ib
):
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)

    await subscriptions.subscribe(client, [("SPY", "1m")])
    await until(lambda: len(ib.historical_requests) == 2)

    [stream] = ib.bar_streams
    assert stream.barSizeSetting == "1 min"
    assert ib.market_data_requests == ["SPY"] and list(ib.market_data) == ["SPY"]


async def test_changing_ticker_replaces_both_streams(subscriptions, ib):
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)

    await subscriptions.subscribe(client, [("AAPL", "5m")])
    await until(lambda: len(ib.historical_requests) == 2)

    [stream] = ib.bar_streams
    assert stream.contract.symbol == "AAPL"
    assert list(ib.market_data) == ["AAPL"]


async def test_a_candle_stream_left_before_ib_answers_is_cancelled_once_it_does(
    subscriptions, ib
):
    ib.history_answer = asyncio.Event()
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "5m")])
    await until(lambda: ib.historical_requests)

    subscriptions.unsubscribe(client)
    ib.history_answer.set()

    await until(lambda: ib.bar_streams == [])


async def test_a_client_joining_a_ticker_already_watched_gets_its_spot_at_once(
    subscriptions, ib
):
    first, second = [], []
    await subscriptions.subscribe(first.append, [("SPY", "5m")])
    ib.tick("SPY", last=763.53)

    await subscriptions.subscribe(second.append, [("SPY", "15m")])

    assert [(m["type"], m.get("price")) for m in second] == [
        ("spot", 763.53),
        ("liquidity", None),
    ]


async def test_a_client_gets_the_last_two_candles_once_its_stream_opens(subscriptions, ib):
    # They may have changed since the client loaded them over REST
    ib.session_bars = [
        bar("2026-10-22T19:45:00Z", 762.0, 762.5, 761.8, 762.4),
        bar("2026-10-22T19:50:00Z", 762.4, 763.2, 762.3, 763.1),
        bar("2026-10-22T19:55:00Z", 763.1, 763.6, 763.0, 763.5),
    ]
    client = []

    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    await until(lambda: len(of_type("candle", client)) == 2)

    assert [m["bar"]["time"] for m in of_type("candle", client)] == [
        1792698600,
        1792698900,
    ]


async def test_a_client_joining_a_candle_stream_gets_its_last_two_candles_at_once(
    subscriptions, ib
):
    ib.session_bars = [
        bar("2026-10-22T19:50:00Z", 762.4, 763.2, 762.3, 763.1),
        bar("2026-10-22T19:55:00Z", 763.1, 763.6, 763.0, 763.5),
    ]
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)
    ib.update_bar(ib.bar_streams[0], bar("2026-10-22T19:55:00Z", 763.1, 763.9, 763.0, 763.8))
    second = []

    await subscriptions.subscribe(second.append, [("SPY", "5m")])

    assert [m["bar"]["close"] for m in of_type("candle", second)] == [763.1, 763.8]


async def test_subscribing_to_only_an_unknown_ticker_drops_the_previous_subscriptions(
    subscriptions, ib
):
    ib.unknown_symbols.add("ZZZZ")
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)

    await subscriptions.subscribe(client, [("ZZZZ", "5m")])

    assert ib.market_data == {} and ib.bar_streams == []
    assert subscriptions.active() == []


async def test_an_unknown_ticker_in_the_list_does_not_keep_the_others_out(
    subscriptions, ib
):
    ib.unknown_symbols.add("ZZZZ")
    client = []

    await subscriptions.subscribe(client.append, [("ZZZZ", "5m"), ("SPY", "1m")])
    await until(lambda: ib.bar_streams)

    assert subscriptions.active() == ["SPY"]
    [stream] = ib.bar_streams
    assert stream.barSizeSetting == "1 min"


async def test_two_tickers_open_two_spots_and_dropping_one_closes_only_its_own(
    subscriptions, ib
):
    inactive = []
    subscriptions.on_inactive.append(inactive.append)
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m"), ("QQQ", "5m")])
    await until(lambda: len(ib.bar_streams) == 2)
    assert subscriptions.active() == ["SPY", "QQQ"]

    await subscriptions.subscribe(client.append, [("QQQ", "5m")])

    assert subscriptions.active() == ["QQQ"] and inactive == ["SPY"]
    assert list(ib.market_data) == ["QQQ"]
    [stream] = ib.bar_streams
    assert stream.contract.symbol == "QQQ"
    ib.tick("QQQ", last=640.10)
    assert of_type("spot", client)[-1]["price"] == 640.10


async def test_one_ticker_at_two_intervals_shares_its_spot_and_gets_a_profile_once(
    subscriptions, ib
):
    client = []

    await subscriptions.subscribe(client.append, [("SPY", "1m"), ("SPY", "5m")])
    await until(lambda: len(ib.bar_streams) == 2)
    subscriptions.send("SPY", {"type": "profile"})
    ib.tick("SPY", last=763.53)

    assert ib.market_data_requests == ["SPY"]
    assert sorted(s.barSizeSetting for s in ib.bar_streams) == ["1 min", "5 mins"]
    assert len(of_type("profile", client)) == 1
    assert len(of_type("spot", client)) == 1
    assert len(of_type("liquidity", client)) == 1


async def test_changing_one_interval_of_two_keeps_the_ticker_and_the_other_stream(
    subscriptions, ib
):
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "1m"), ("SPY", "5m")])
    await until(lambda: len(ib.bar_streams) == 2)
    [five] = [s for s in ib.bar_streams if s.barSizeSetting == "5 mins"]

    await subscriptions.subscribe(client, [("SPY", "1m"), ("SPY", "15m")])
    await until(lambda: len(ib.historical_requests) == 3)

    assert ib.market_data_log == ["+SPY"]
    assert five not in ib.bar_streams
    assert sorted(s.barSizeSetting for s in ib.bar_streams) == ["1 min", "15 mins"]


async def test_an_empty_list_leaves_the_client_subscribed_to_nothing(subscriptions, ib):
    inactive = []
    subscriptions.on_inactive.append(inactive.append)
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m"), ("QQQ", "1m")])
    await until(lambda: len(ib.bar_streams) == 2)

    await subscriptions.subscribe(client.append, [])
    subscriptions.send("SPY", {"type": "profile"})

    assert ib.market_data == {} and ib.bar_streams == []
    assert subscriptions.active() == [] and sorted(inactive) == ["QQQ", "SPY"]
    assert of_type("profile", client) == []


async def reconnect(ib):
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)


async def test_after_ib_comes_back_the_spot_and_candles_are_requested_again(subscriptions, ib):
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)
    ib.drop()
    await reconnect(ib)

    await subscriptions.resubscribe()
    await until(lambda: ib.bar_streams)

    assert ib.market_data_requests == ["SPY", "SPY"]
    ib.tick("SPY", last=763.53)
    ib.update_bar(ib.bar_streams[0], bar("2026-10-22T19:55:00Z", 763.1, 763.6, 763, 763.5))
    assert [message["type"] for message in client] == ["liquidity", "spot", "candle"]


async def test_a_client_leaving_while_ib_is_down_cancels_nothing_it_forgot(subscriptions, ib):
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "5m")])
    await until(lambda: ib.bar_streams)
    ib.drop()

    subscriptions.unsubscribe(client)

    assert ib.market_data_log == ["+SPY"]


async def test_a_client_subscribing_while_ib_is_down_is_subscribed_once_it_comes_back(
    subscriptions, ib
):
    client = []
    ib.drop()

    with pytest.raises(ConnectionError):
        await subscriptions.subscribe(client.append, [("SPY", "5m")])
    assert subscriptions.active() == []
    await reconnect(ib)
    await subscriptions.resubscribe()
    await until(lambda: ib.bar_streams)

    assert subscriptions.active() == ["SPY"]
    ib.tick("SPY", last=763.53)
    assert [message["type"] for message in client] == ["liquidity", "spot"]


async def test_a_list_asked_for_while_ib_is_down_is_subscribed_whole_once_it_comes_back(
    subscriptions, ib
):
    client = [].append
    ib.drop()

    with pytest.raises(ConnectionError):
        await subscriptions.subscribe(client, [("SPY", "1m"), ("QQQ", "5m"), ("SPY", "5m")])
    await reconnect(ib)
    await subscriptions.resubscribe()
    await until(lambda: len(ib.bar_streams) == 3)

    assert subscriptions.active() == ["SPY", "QQQ"]
    assert ib.market_data_requests == ["SPY", "QQQ"]


async def test_a_client_gone_while_ib_was_down_is_not_subscribed_when_it_comes_back(
    subscriptions, ib
):
    client = [].append
    ib.drop()
    with pytest.raises(ConnectionError):
        await subscriptions.subscribe(client, [("SPY", "5m")])

    subscriptions.unsubscribe(client)
    await reconnect(ib)
    await subscriptions.resubscribe()

    assert subscriptions.active() == [] and ib.market_data_requests == []


async def test_the_level_1_line_stays_open_for_another_holder_after_the_last_client_leaves(
    subscriptions, ib
):
    client = [].append
    await subscriptions.subscribe(client, [("SPY", "5m")])
    contract = await subscriptions.contracts.underlying("SPY")

    subscriptions.hold_level_1(contract)
    subscriptions.unsubscribe(client)

    assert ib.market_data_log == ["+SPY"]
    assert subscriptions.active() == []
    assert subscriptions.level_1("SPY") is ib.market_data["SPY"]
    subscriptions.release_level_1(contract)
    assert ib.market_data_log == ["+SPY", "-SPY"]
    assert subscriptions.level_1("SPY") is None


async def test_a_holder_and_a_client_share_one_level_1_line(subscriptions, ib):
    contract = await subscriptions.contracts.underlying("SPY")

    held = subscriptions.hold_level_1(contract)
    await subscriptions.subscribe([].append, [("SPY", "5m")])

    assert ib.market_data_log == ["+SPY"]
    assert held is ib.market_data["SPY"]
    assert subscriptions.active() == ["SPY"]


async def test_the_level_1_line_is_requested_once_when_ib_comes_back_however_many_hold_it(
    subscriptions, ib
):
    contract = await subscriptions.contracts.underlying("SPY")
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    subscriptions.hold_level_1(contract)
    ib.drop()
    await reconnect(ib)

    await subscriptions.resubscribe()

    assert ib.market_data_log == ["+SPY", "+SPY"]


async def test_releasing_a_level_1_line_while_ib_is_down_cancels_nothing(subscriptions, ib):
    contract = await subscriptions.contracts.underlying("SPY")
    subscriptions.hold_level_1(contract)
    ib.drop()

    subscriptions.release_level_1(contract)

    assert ib.market_data_log == ["+SPY"]


async def test_contracts_ib_never_answers_for_are_waited_for_together_and_the_rest_subscribed(
    subscriptions, ib, monkeypatch, caplog
):
    import time

    from ib_async import Option

    from src import answers

    monkeypatch.setattr(answers, "ANSWER_SECONDS", 0.3)
    ib.known_contracts[7] = Option("SPY", "20261121", 600, "C", "SMART", "100", "USD", conId=7)
    ib.unanswered_con_ids.update({8, 9})
    client = []

    started = time.monotonic()
    await subscriptions.subscribe(client.append, [("SPY", "5m")], [8, 9, 7])
    elapsed = time.monotonic() - started

    # One wait for both, not one after the other
    assert elapsed < 0.55
    await until(lambda: ib.bar_streams and ib.market_data)
    assert "Not subscribing to contract 8" in caplog.text
    assert "Not subscribing to contract 9" in caplog.text
