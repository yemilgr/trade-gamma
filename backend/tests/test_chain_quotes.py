"""The live quotes of the option chain an Open dialog lists (ChainQuotes)."""

from types import SimpleNamespace

import pytest
from conftest import until
from ib_async import Option

from src.candles import CandleCache
from src.chain_quotes import ChainQuotes
from src.contracts import Contracts
from src.store import Store
from src.subscriptions import Subscriptions

CALL = "SPY   261121C00600000"
PUT = "SPY   261121P00600000"


@pytest.fixture
def subscriptions(ib, tmp_path):
    contracts = Contracts(ib, strike_window_pct=3, em_multiple=2)
    cache = CandleCache(ib, Store(tmp_path / "tradegamma.sqlite"), contracts, history_sessions=20)
    ib.known_contracts[7] = Option(
        "SPY", "20261121", 600, "C", "SMART", "100", "USD", conId=7, localSymbol=CALL
    )
    ib.known_contracts[8] = Option(
        "SPY", "20261121", 600, "P", "SMART", "100", "USD", conId=8, localSymbol=PUT
    )
    return Subscriptions(ib, contracts, cache)


@pytest.fixture
def quotes(subscriptions, clock):
    return ChainQuotes(subscriptions, now=clock.now, sleep=clock.sleep)


@pytest.fixture
def heard():
    return []


async def test_watching_sends_the_chain_at_once_and_opens_a_line_each(quotes, ib, heard):
    await quotes.watch(heard.append, "spy", [7, 8])

    assert sorted(ib.market_data_log) == sorted(["+SPY", f"+{CALL}", f"+{PUT}"])
    assert heard == [
        {
            "type": "chain_quotes",
            "symbol": "SPY",
            "spot": None,
            "quotes": [
                {"con_id": c, "bid": None, "ask": None, "spread": None, "delta": None, "volume": None}
                for c in (7, 8)
            ],
            "stale": False,
        }
    ]


async def test_ticks_send_the_spot_and_each_contracts_quote(quotes, ib, heard, clock):
    await quotes.watch(heard.append, "SPY", [7, 8])
    clock.advance(5)

    ib.tick("SPY", last=601.5)
    clock.advance(5)
    ib.tick(CALL, bid=3.1, ask=3.3, volume=1200, modelGreeks=SimpleNamespace(delta=0.4213))

    message = heard[-1]
    assert message["spot"] == 601.5
    assert message["quotes"][0] == {
        "con_id": 7,
        "bid": 3.1,
        "ask": 3.3,
        "spread": 0.2,
        "delta": 0.4213,
        "volume": 1200,
    }
    assert message["quotes"][1]["bid"] is None


async def test_a_burst_is_one_message_a_second_later(quotes, ib, heard, clock):
    await quotes.watch(heard.append, "SPY", [7])
    heard.clear()

    ib.tick(CALL, ask=3.3)
    ib.tick(CALL, ask=3.4)
    assert heard == []
    await until(lambda: heard)

    assert clock.sleeps == [1.0]
    assert heard[0]["quotes"][0]["ask"] == 3.4


async def test_unwatching_cancels_the_lines_unless_a_chart_holds_one(
    quotes, subscriptions, ib, heard
):
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    await quotes.watch(heard.append, "SPY", [7])

    quotes.unwatch(heard.append)
    quotes.unwatch(heard.append)

    assert f"-{CALL}" in ib.market_data_log
    assert "-SPY" not in ib.market_data_log


async def test_a_new_watch_replaces_the_old_one(quotes, ib, heard):
    await quotes.watch(heard.append, "SPY", [7])
    await quotes.watch(heard.append, "SPY", [8])

    assert f"-{CALL}" in ib.market_data_log
    assert ib.market_data_log.count(f"+{PUT}") == 1


async def test_a_contract_ib_does_not_know_is_left_out(quotes, ib, heard):
    await quotes.watch(heard.append, "SPY", [7, 999])

    assert [q["con_id"] for q in heard[0]["quotes"]] == [7]


async def test_an_unknown_underlying_sends_nothing(quotes, ib, heard):
    ib.unknown_symbols.add("NOPE")

    await quotes.watch(heard.append, "NOPE", [7])

    assert heard == []


async def test_a_drop_resends_the_quotes_stale(quotes, heard):
    await quotes.watch(heard.append, "SPY", [7])

    quotes.interrupt()

    assert heard[-1]["stale"] is True
