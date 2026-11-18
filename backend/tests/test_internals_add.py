"""ADD (spec 43, ticket 04): NYSE advancing issues in IB's `bid`, declining in
`ask`, no history of its own, so the backend records a sample every 5 s."""

import asyncio
import logging
import sqlite3
from datetime import date

import pytest

from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import Internals, InternalsFeed, InternalsRecorder
from src.models import ET
from src.store import Store
from src.subscriptions import Subscriptions


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradekit.sqlite")


@pytest.fixture
def subscriptions(ib, contracts, store):
    cache = CandleCache(ib, store, contracts, history_sessions=20)
    subscriptions = Subscriptions(ib, contracts, cache)
    subscriptions.market_open = True
    return subscriptions


@pytest.fixture
def feed(subscriptions, clock):
    return InternalsFeed(subscriptions, now=clock.now)


@pytest.fixture
def recorder(ib, subscriptions, store, clock):
    return InternalsRecorder(ib, subscriptions, store, now=clock.now, sleep=clock.sleep)


def session_of(clock):
    return clock.now().astimezone(ET).date()


async def samples(store, clock, internal="add"):
    return await store.internal_samples(internal, session_of(clock))


async def loaded(subscriptions, symbol="SPY"):
    await subscriptions.subscribe([].append, [(symbol, "5m")])


async def test_the_feed_sends_advancing_minus_declining_for_add(feed, ib, clock):
    heard = []
    await feed.watch(heard.append, "SPY", ["add"])

    ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)

    assert heard == [
        {"type": "internal", "id": "add", "value": 800.0, "time": int(clock.now().timestamp())}
    ]


async def test_the_feed_sends_nothing_for_add_while_ib_sends_no_bid_or_ask(feed, ib):
    heard = []
    await feed.watch(heard.append, "SPY", ["add"])

    ib.tick("AD-NYSE", last=5.0)

    assert heard == []


async def test_a_sample_is_stored_when_add_has_a_value(recorder, subscriptions, ib, store, clock):
    await loaded(subscriptions)
    await recorder.record()
    ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)
    clock.advance(5)

    await recorder.record()

    assert await samples(store, clock) == [{"time": int(clock.now().timestamp()), "value": 800.0}]


async def test_nothing_is_stored_without_a_bid_or_an_ask(recorder, subscriptions, ib, store, clock):
    await loaded(subscriptions)
    await recorder.record()
    ib.tick("AD-NYSE", last=3.0)
    clock.advance(5)

    await recorder.record()

    assert await samples(store, clock) == []


async def test_no_line_is_opened_while_neither_spy_nor_qqq_is_loaded(recorder, subscriptions, ib):
    await loaded(subscriptions, "AAPL")

    await recorder.record()

    assert "+AD-NYSE" not in ib.market_data_log


async def test_no_line_is_opened_while_the_market_is_closed(recorder, subscriptions, ib):
    await loaded(subscriptions)
    subscriptions.market_open = False

    await recorder.record()

    assert "+AD-NYSE" not in ib.market_data_log


@pytest.mark.parametrize("symbol", ["SPY", "QQQ"])
async def test_the_line_opens_with_spy_or_qqq_loaded_and_closes_when_they_leave(
    recorder, subscriptions, ib, symbol
):
    client = [].append
    await subscriptions.subscribe(client, [(symbol, "5m")])
    await recorder.record()
    assert "+AD-NYSE" in ib.market_data_log

    await subscriptions.subscribe(client, [])
    await recorder.record()

    assert {"-AD-NYSE", "-VOL-NYSE"} <= set(ib.market_data_log[-2:])


async def test_nothing_is_recorded_outside_the_regular_session(
    recorder, subscriptions, ib, store, clock
):
    await loaded(subscriptions)
    await recorder.record()
    ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)
    # The clock is at 14:00 ET: this is 16:01
    clock.advance(2 * 3600 + 60)

    await recorder.record()

    assert await samples(store, clock) == []
    assert {"-AD-NYSE", "-VOL-NYSE"} <= set(ib.market_data_log[-2:])


async def test_a_drop_leaves_a_gap_not_a_sample(recorder, subscriptions, ib, store, clock):
    await loaded(subscriptions)
    await recorder.record()
    ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)
    clock.advance(5)
    await recorder.record()
    ib.connected = False
    clock.advance(5)
    await recorder.record()
    clock.advance(5)
    await recorder.record()
    ib.connected = True
    clock.advance(5)

    await recorder.record()

    now = int(clock.now().timestamp())
    assert [s["time"] for s in await samples(store, clock)] == [now - 15, now]


async def test_only_the_current_session_is_kept(recorder, subscriptions, ib, store, clock):
    await store.save_internal_sample("add", date(2026, 10, 21), 1792589400, 50.0)
    await loaded(subscriptions)
    await recorder.record()
    ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)
    clock.advance(5)

    await recorder.record()

    assert await store.internal_samples("add", date(2026, 10, 21)) == []
    assert len(await samples(store, clock)) == 1


async def test_a_store_failure_is_a_warning(
    recorder, subscriptions, ib, store, clock, caplog, monkeypatch
):
    await loaded(subscriptions)
    await recorder.record()
    ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)
    clock.advance(5)

    def broken(*_):
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(store, "_save_internal_sample", broken)
    with caplog.at_level(logging.WARNING):
        await recorder.record()

    assert [r.levelno for r in caplog.records if "add" in r.getMessage()] == [logging.WARNING]


async def test_the_recorder_samples_every_five_seconds(ib, subscriptions, store, clock):
    waits = []
    second = asyncio.Event()

    async def sleep(seconds):
        waits.append(seconds)
        if len(waits) == 2:
            ib.tick("AD-NYSE", bid=1900.0, ask=1100.0)
        if len(waits) == 3:
            second.set()
        clock.advance(seconds)
        await asyncio.sleep(0)
        if len(waits) > 3:
            await asyncio.Event().wait()

    recorder = InternalsRecorder(ib, subscriptions, store, now=clock.now, sleep=sleep)
    await loaded(subscriptions)
    recorder.start()
    await asyncio.wait_for(second.wait(), 2)
    await asyncio.sleep(0.05)
    await recorder.stop()

    assert set(waits) == {5.0}
    times = [s["time"] for s in await samples(store, clock)]
    assert times == [times[0], times[0] + 5]


async def test_add_history_is_the_recorded_samples(ib, contracts, store, clock):
    await store.save_internal_sample("add", session_of(clock), 1792675800, 800.0)
    await store.save_internal_sample("add", session_of(clock), 1792675805, -20.0)
    internals = Internals(ib, contracts, store, now=clock.now)

    points = await internals.history("SPY", "add", "5m")

    assert points == [{"time": 1792675800, "value": 800.0}, {"time": 1792675805, "value": -20.0}]
    # IB has no history of it, so none is asked for
    assert ib.historical_requests == []


async def test_add_history_of_a_past_session_is_empty(ib, contracts, store, clock):
    await store.save_internal_sample("add", session_of(clock), 1792675800, 800.0)
    internals = Internals(ib, contracts, store, now=clock.now)

    assert await internals.history("SPY", "add", "5m", session=date(2026, 10, 21)) == []
