"""Market internals (spec 43, ticket 07): what they do with no data, with IB unreachable or silent."""

import asyncio
from datetime import date

import pytest
from conftest import bar
from ib_async import Index

from src import answers
from src.answers import NoAnswer
from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import Internals, InternalsFeed
from src.spot import NotSubscribed
from src.store import Store
from src.subscriptions import Subscriptions

DAY = "2026-10-22"
NOT_SUBSCRIBED = "Requested market data is not subscribed."


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


@pytest.fixture
def internals(ib, contracts):
    return Internals(ib, contracts)


@pytest.fixture
def feed(ib, contracts, tmp_path, clock):
    cache = CandleCache(ib, Store(tmp_path / "tradekit.sqlite"), contracts, history_sessions=20)
    return InternalsFeed(Subscriptions(ib, contracts, cache), now=clock.now)


async def settle():
    for _ in range(5):
        await asyncio.sleep(0)


async def test_a_history_ib_refuses_for_want_of_a_subscription_says_so(ib, internals):
    ib.history_answer = asyncio.Event()
    request = asyncio.create_task(internals.history("SPY", "tick", "5m"))
    await settle()
    ib.errorEvent.emit(7, 354, NOT_SUBSCRIBED, Index("TICK-NYSE", "NYSE"))
    ib.history_answer.set()

    with pytest.raises(NotSubscribed, match="TICK-NYSE"):
        await request


async def test_a_permission_error_of_another_contract_is_not_this_ones(ib, internals):
    ib.index_bars["TICK-NYSE"] = [bar(f"{DAY}T13:30:00+00:00", 0, 0, 0, 5.0)]
    ib.history_answer = asyncio.Event()
    request = asyncio.create_task(internals.history("SPY", "tick", "5m"))
    await settle()
    ib.errorEvent.emit(7, 354, NOT_SUBSCRIBED, Index("SPX", "CBOE"))
    ib.history_answer.set()

    assert await request == [
        {"time": 1792675800, "value": 5.0, "open": 0.0, "high": 0.0, "low": 0.0}
    ]


async def test_a_history_ib_leaves_unanswered_ends_with_no_answer(ib, internals, monkeypatch):
    monkeypatch.setattr(answers, "ANSWER_SECONDS", 0.01)
    ib.history_answer = asyncio.Event()

    with pytest.raises(NoAnswer, match="TICK-NYSE"):
        await internals.history("SPY", "tick", "5m")


async def test_a_history_with_no_bars_is_empty_not_an_error(ib, internals):
    ib.index_bars["TICK-NYSE"] = []

    assert await internals.history("SPY", "tick", "5m") == []


async def test_a_past_session_of_a_recorded_internal_is_empty_with_no_ib_request(ib, internals):
    assert await internals.history("SPY", "add", "5m", session=date(2026, 10, 21)) == []
    assert ib.historical_requests == []


async def test_the_feed_tells_the_client_ib_refused_the_line_for_want_of_a_subscription(feed, ib):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick", "add"])

    ib.errorEvent.emit(9, 354, NOT_SUBSCRIBED, Index("AD-NYSE", "NYSE"))

    assert heard == [{"type": "internal", "id": "add", "problem": "permission"}]


async def test_the_feed_ignores_errors_of_lines_it_does_not_hold_and_after_unwatching(feed, ib):
    heard = []
    await feed.watch(heard.append, "SPY", ["tick"])

    ib.errorEvent.emit(9, 354, NOT_SUBSCRIBED, Index("SPX", "CBOE"))
    ib.errorEvent.emit(9, 2104, "farm connected", None)
    feed.unwatch(heard.append)
    ib.errorEvent.emit(9, 354, NOT_SUBSCRIBED, Index("TICK-NYSE", "NYSE"))

    assert heard == []
