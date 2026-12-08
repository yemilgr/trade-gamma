"""The live quote of an Open dialog's instrument (EntryQuotes)."""

import pytest
from conftest import until
from ib_async import Option

from src.candles import CandleCache
from src.contracts import Contracts
from src.entry_quote import EntryQuotes
from src.level1 import Level1Lines, line_key
from src.store import Store
from src.subscriptions import Subscriptions


@pytest.fixture
def subscriptions(ib, tmp_path):
    contracts = Contracts(ib, strike_window_pct=3, em_multiple=2)
    cache = CandleCache(ib, Store(tmp_path / "tradegamma.sqlite"), contracts, history_sessions=20)
    return Subscriptions(ib, contracts, cache)


@pytest.fixture
def quotes(subscriptions, clock):
    return EntryQuotes(subscriptions, now=clock.now, sleep=clock.sleep)


@pytest.fixture
def heard():
    return []


async def test_watching_sends_the_quote_at_once_and_opens_one_line(quotes, ib, heard):
    await quotes.watch(heard.append, "spy")

    assert ib.market_data_log == ["+SPY"]
    assert heard == [
        {
            "type": "entry_quote",
            "symbol": "SPY",
            "con_id": None,
            "bid": None,
            "ask": None,
            "last": None,
            "mid": None,
            "subscribed": True,
            "stale": False,
        }
    ]


async def test_a_tick_sends_bid_ask_and_mid(quotes, ib, heard, clock):
    await quotes.watch(heard.append, "SPY")
    clock.advance(5)

    ib.tick("SPY", bid=763.4, bidSize=1, ask=763.6, askSize=1)

    assert (heard[-1]["bid"], heard[-1]["ask"], heard[-1]["mid"]) == (763.4, 763.6, 763.5)


async def test_a_burst_is_one_message_a_second_later(quotes, ib, heard, clock):
    await quotes.watch(heard.append, "SPY")
    heard.clear()

    ib.tick("SPY", ask=763.6)
    ib.tick("SPY", ask=763.7)
    assert heard == []
    await until(lambda: heard)

    assert clock.sleeps == [1.0]
    assert heard[0]["ask"] == 763.7


async def test_unwatching_cancels_the_line_unless_a_chart_holds_it(
    quotes, subscriptions, ib, heard
):
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    await quotes.watch(heard.append, "SPY")
    await quotes.watch([].append, "QQQ")

    quotes.unwatch(heard.append)
    quotes.unwatch(heard.append)

    assert "-SPY" not in ib.market_data_log
    quotes.stop()
    assert "-QQQ" in ib.market_data_log


async def test_a_new_watch_replaces_the_old_one(quotes, ib, heard):
    await quotes.watch(heard.append, "SPY")
    await quotes.watch(heard.append, "QQQ")

    assert ib.market_data_log == ["+SPY", "-SPY", "+QQQ"]


async def test_an_unknown_symbol_sends_nothing(quotes, ib, heard):
    ib.unknown_symbols.add("NOPE")

    await quotes.watch(heard.append, "NOPE")

    assert heard == []


async def test_a_drop_resends_the_quote_stale(quotes, ib, heard):
    await quotes.watch(heard.append, "SPY")

    quotes.interrupt()

    assert heard[-1]["stale"] is True


def test_an_option_and_its_underlying_have_lines_of_their_own(ib):
    lines = Level1Lines(ib)
    option = Option("SPY", "20261106", 737, "P", "SMART")
    option.conId = 99
    assert line_key(option) == "OPT:99"
    assert line_key(option) != "SPY"
