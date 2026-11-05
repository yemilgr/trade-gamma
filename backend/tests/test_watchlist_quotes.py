"""The watchlist's live quotes (spec 23): Level 1 lines held while watched."""

import pytest
from conftest import until

from src.candles import CandleCache
from src.contracts import Contracts
from src.store import Store
from src.subscriptions import Subscriptions
from src.watchlist import WatchlistQuotes


@pytest.fixture
def subscriptions(ib, tmp_path):
    contracts = Contracts(ib, strike_window_pct=3, em_multiple=2)
    cache = CandleCache(ib, Store(tmp_path / "gex.sqlite"), contracts, history_sessions=20)
    return Subscriptions(ib, contracts, cache)


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "list.sqlite")


@pytest.fixture
def quotes(subscriptions, store, clock):
    return WatchlistQuotes(subscriptions, store, now=clock.now, sleep=clock.sleep)


@pytest.fixture
def heard():
    return []


async def listed(store, *symbols):
    for symbol in symbols:
        await store.add_watchlist(symbol)


async def test_watching_opens_a_line_per_symbol_and_sends_the_quotes_at_once(
    quotes, store, ib, heard
):
    await listed(store, "SPY", "QQQ")

    await quotes.watch(heard.append)

    assert ib.market_data_log == ["+SPY", "+QQQ"]
    assert heard == [
        {
            "type": "watchlist",
            "quotes": [
                {"symbol": "SPY", "last": None, "prev_close": None, "subscribed": True},
                {"symbol": "QQQ", "last": None, "prev_close": None, "subscribed": True},
            ],
        }
    ]


async def test_a_burst_of_changes_is_one_message_a_second_later(quotes, store, ib, heard, clock):
    await listed(store, "SPY")
    await quotes.watch(heard.append)
    ib.tick("SPY", last=763.5, close=760.0)
    heard.clear()

    ib.tick("SPY", last=763.6)
    ib.tick("SPY", last=763.7)
    assert heard == []
    await until(lambda: heard)

    assert clock.sleeps == [1.0]
    assert heard[0]["quotes"] == [
        {"symbol": "SPY", "last": 763.7, "prev_close": 760.0, "subscribed": True}
    ]


async def test_the_first_change_after_watching_goes_at_once(quotes, store, ib, heard, clock):
    await listed(store, "SPY")
    await quotes.watch(heard.append)
    clock.advance(5)

    ib.tick("SPY", last=764.0, close=760.0)

    assert heard[-1]["quotes"][0]["last"] == 764.0
    assert len(heard) == 2


async def test_a_tick_that_changes_no_quote_sends_nothing(quotes, store, ib, heard, clock):
    await listed(store, "SPY")
    await quotes.watch(heard.append)
    clock.advance(5)
    ib.tick("SPY", last=763.5, close=760.0)
    clock.advance(5)

    ib.tick("SPY", last=763.5, bid=763.4, bidSize=1, ask=763.6, askSize=1)

    assert len(heard) == 2


async def test_unwatching_cancels_the_lines_nobody_else_holds(
    quotes, subscriptions, store, ib, heard
):
    await listed(store, "SPY", "QQQ")
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    await quotes.watch(heard.append)

    quotes.unwatch(heard.append)
    quotes.unwatch(heard.append)

    # The chart's SPY line stays; QQQ's goes
    assert ib.market_data_log == ["+SPY", "+QQQ", "-QQQ"]
    assert subscriptions.level_1("SPY") is not None


async def test_watching_shares_the_charts_line_and_adds_no_active_ticker(
    quotes, subscriptions, store, ib, heard
):
    await listed(store, "SPY", "QQQ")
    await subscriptions.subscribe([].append, [("SPY", "5m")])

    await quotes.watch(heard.append)

    assert ib.market_data_log == ["+SPY", "+QQQ"]
    assert subscriptions.active() == ["SPY"]


async def test_the_lines_are_held_once_however_many_watch(quotes, store, ib):
    await listed(store, "SPY")
    first, second = [], []

    await quotes.watch(first.append)
    await quotes.watch(second.append)
    quotes.unwatch(first.append)

    assert ib.market_data_log == ["+SPY"]
    quotes.unwatch(second.append)
    assert ib.market_data_log == ["+SPY", "-SPY"]


async def test_a_second_watcher_is_sent_the_quotes_at_once(quotes, store, ib, heard):
    await listed(store, "SPY")
    await quotes.watch([].append)
    ib.tick("SPY", last=763.5, close=760.0)

    await quotes.watch(heard.append)

    assert heard[0]["quotes"][0]["last"] == 763.5


async def test_symbols_added_or_removed_while_watched_are_held_or_released(
    quotes, store, ib, heard
):
    await listed(store, "SPY")
    await quotes.watch(heard.append)

    await store.add_watchlist("QQQ")
    await quotes.sync()
    await store.remove_watchlist("SPY")
    await quotes.sync()

    assert ib.market_data_log == ["+SPY", "+QQQ", "-SPY"]
    await until(lambda: [q["symbol"] for q in heard[-1]["quotes"]] == ["QQQ"])


async def test_syncing_with_nobody_watching_opens_nothing(quotes, store, ib):
    await listed(store, "SPY")

    await quotes.sync()

    assert ib.market_data_log == []


async def test_a_symbol_ib_doesnt_know_is_left_out(quotes, store, ib, heard):
    await listed(store, "SPY", "NOPE")
    ib.unknown_symbols.add("NOPE")

    await quotes.watch(heard.append)

    assert ib.market_data_log == ["+SPY"]


async def test_when_ib_returns_the_lines_are_listened_to_again(
    quotes, subscriptions, store, ib, heard, clock
):
    await listed(store, "SPY")
    await quotes.watch(heard.append)
    ib.drop()
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)

    await subscriptions.resubscribe()
    clock.advance(5)
    ib.tick("SPY", last=770.0, close=760.0)

    assert ib.market_data_log == ["+SPY", "+SPY"]
    assert heard[-1]["quotes"][0]["last"] == 770.0
