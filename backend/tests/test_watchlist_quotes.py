"""The watchlist's live quotes (spec 23): Level 1 lines held while watched."""

import pytest
from conftest import until

from datetime import datetime

from src.models import ET

from src.candles import CandleCache
from src.contracts import Contracts
from src.store import Store
from src.subscriptions import Subscriptions
from src.watchlist import WatchlistQuotes


@pytest.fixture
def subscriptions(ib, tmp_path, clock):
    contracts = Contracts(ib, strike_window_pct=3, em_multiple=2, now=clock.now)
    cache = CandleCache(ib, Store(tmp_path / "tradegamma.sqlite"), contracts, history_sessions=20)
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
            "stale": False,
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
    await quotes.list_changed()
    await store.remove_watchlist("SPY")
    await quotes.list_changed()

    assert ib.market_data_log == ["+SPY", "+QQQ", "-SPY"]
    await until(lambda: [q["symbol"] for q in heard[-1]["quotes"]] == ["QQQ"])


async def test_syncing_with_nobody_watching_opens_nothing(quotes, store, ib):
    await listed(store, "SPY")

    await quotes.list_changed()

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


async def test_when_ib_drops_the_last_quotes_are_resent_stale_and_live_again_on_return(
    quotes, subscriptions, store, ib, heard, clock
):
    await listed(store, "SPY")
    await quotes.watch(heard.append)
    clock.advance(5)
    ib.tick("SPY", last=763.5, close=760.0)

    ib.drop()
    quotes.interrupt()

    assert heard[-1]["stale"] is True
    assert heard[-1]["quotes"][0]["last"] == 763.5
    assert quotes.last()["stale"] is True

    await ib.connectAsync("127.0.0.1", 7497, 11, 10)
    await subscriptions.resubscribe()
    clock.advance(5)
    ib.tick("SPY", last=770.0, close=760.0)

    assert heard[-1]["stale"] is False
    assert heard[-1]["quotes"][0]["last"] == 770.0


async def test_a_watcher_joining_while_ib_is_down_is_sent_stale(quotes, store, ib, heard):
    await listed(store, "SPY")
    await quotes.watch([].append)
    quotes.interrupt()

    await quotes.watch(heard.append)

    assert heard[0]["stale"] is True


async def test_a_refusal_for_one_symbol_marks_only_its_row_not_subscribed(
    quotes, store, ib, heard, clock
):
    await listed(store, "SPX", "SPY")
    await quotes.watch(heard.append)
    clock.advance(5)

    spx = quotes._held["SPX"]
    ib.errorEvent.emit(1, 354, "Requested market data is not subscribed", spx)
    clock.advance(5)
    ib.tick("SPY", last=763.5, close=760.0)

    by_symbol = {q["symbol"]: q for q in heard[-1]["quotes"]}
    assert by_symbol["SPX"]["subscribed"] is False
    assert by_symbol["SPY"]["subscribed"] is True
    assert by_symbol["SPY"]["last"] == 763.5


async def test_a_refusal_is_sent_at_once_and_other_errors_are_ignored(
    quotes, store, ib, heard, clock
):
    await listed(store, "SPY")
    await quotes.watch(heard.append)
    clock.advance(5)

    ib.errorEvent.emit(1, 2104, "Market data farm connection is OK", None)
    ib.errorEvent.emit(1, 200, "No security definition", quotes._held["SPY"])
    assert len(heard) == 1

    ib.errorEvent.emit(1, 10089, "Requested market data requires additional subscription", quotes._held["SPY"])
    assert heard[-1]["quotes"][0]["subscribed"] is False


async def test_a_refusal_is_forgotten_when_the_line_is_opened_again(
    quotes, subscriptions, store, ib, heard, clock
):
    await listed(store, "SPX")
    await quotes.watch(heard.append)
    ib.errorEvent.emit(1, 354, "not subscribed", quotes._held["SPX"])
    ib.drop()
    quotes.interrupt()
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)
    await subscriptions.resubscribe()
    clock.advance(5)
    ib.tick("SPX", last=5000.0, close=4990.0)

    assert heard[-1]["quotes"][0]["subscribed"] is True


async def test_a_watcher_joining_counts_in_the_accounting_and_last(
    quotes, store, ib, heard, clock
):
    await listed(store, "SPY")
    assert quotes.last() is None

    await quotes.watch(heard.append)

    assert quotes.last() == heard[0]
    # Another watcher joining at once is sent the same message, not skipped
    other = []
    await quotes.watch(other.append)
    assert other == [heard[0]]
    # and a change is not dropped as a repeat of an unrecorded message
    clock.advance(5)
    ib.tick("SPY", last=1.0, close=1.0)
    assert quotes.last()["quotes"][0]["last"] == 1.0


async def test_a_refusal_is_forgotten_when_a_price_arrives(quotes, store, ib, heard, clock):
    await listed(store, "SPX")
    await quotes.watch(heard.append)
    clock.advance(5)
    ib.errorEvent.emit(1, 354, "Requested market data is not subscribed", quotes._held["SPX"])
    assert heard[-1]["quotes"][0]["subscribed"] is False
    clock.advance(5)

    ib.tick("SPX", last=5000.0, close=4990.0)

    assert heard[-1]["quotes"][0]["subscribed"] is True
    assert heard[-1]["quotes"][0]["last"] == 5000.0


async def test_a_symbol_that_couldnt_be_quoted_is_retried_on_the_next_sync(
    quotes, store, ib, heard
):
    await listed(store, "SPY", "NOPE")
    ib.unknown_symbols.add("NOPE")
    await quotes.watch(heard.append)
    assert ib.market_data_log == ["+SPY"]

    ib.unknown_symbols.clear()
    await quotes.list_changed()

    assert ib.market_data_log == ["+SPY", "+NOPE"]


async def test_a_symbol_that_couldnt_be_quoted_is_retried_when_ib_returns(
    quotes, subscriptions, store, ib, heard
):
    await listed(store, "SPY", "LATE")
    ib.unknown_symbols.add("LATE")
    await quotes.watch(heard.append)
    ib.drop()
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)
    ib.unknown_symbols.clear()

    await subscriptions.resubscribe()
    await until(lambda: "+LATE" in ib.market_data_log)


async def test_a_future_is_quoted_on_its_front_month_and_follows_the_roll(
    quotes, store, ib, heard, clock
):
    """Spec 71, ticket 08: MNQ1! is quoted on the front FUT, moved to the next
    month when the roll comes."""
    ib.add_future("MNQ")
    await listed(store, "MNQ1!")

    await quotes.watch(heard.append)
    ib.tick("MNQZ6", last=25000.5, close=24900.0)
    await until(lambda: heard[-1]["quotes"][0]["last"] == 25000.5)

    assert ib.market_data_log[0] == "+MNQZ6"
    assert heard[-1]["quotes"][0] == {
        "symbol": "MNQ1!", "last": 25000.5, "prev_close": 24900.0, "subscribed": True
    }

    # Monday 14 Dec: Z6 has 5 sessions left, so the next session starts on H7
    clock.at = datetime(2026, 12, 14, 9, tzinfo=ET)
    assert await quotes.follow_rolls() == ["MNQ1!"]
    assert set(ib.market_data_log[-2:]) == {"-MNQZ6", "+MNQH7"}
    ib.tick("MNQH7", last=25100.0, close=25050.0)
    await until(lambda: heard[-1]["quotes"][0]["last"] == 25100.0)
    assert await quotes.follow_rolls() == []


async def test_a_future_that_ib_does_not_list_is_left_without_a_row_quote(
    quotes, store, ib, heard
):
    await listed(store, "ZZZ1!")

    await quotes.watch(heard.append)

    assert heard[-1]["quotes"] == [
        {"symbol": "ZZZ1!", "last": None, "prev_close": None, "subscribed": True}
    ]
    assert ib.market_data_log == []


async def test_a_roll_moves_the_line_even_when_a_chart_holds_the_same_future(
    quotes, store, ib, heard, clock, subscriptions
):
    ib.add_future("MNQ")
    await listed(store, "MNQ1!")
    front = (await subscriptions.contracts.future("MNQ1!")).contract
    subscriptions.hold_level_1(front)
    await quotes.watch(heard.append)

    clock.at = datetime(2026, 12, 14, 9, tzinfo=ET)
    assert await quotes.follow_rolls() == ["MNQ1!"]

    assert "+MNQH7" in ib.market_data_log
    ib.tick("MNQH7", last=25100.0, close=25050.0)
    await until(lambda: heard[-1]["quotes"][0]["last"] == 25100.0)
