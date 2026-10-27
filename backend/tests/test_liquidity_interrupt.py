"""What the streams of trades and book do when IB drops and comes back, driven
directly over a FakeIB: the sleeps they wait with are the ones injected."""

import asyncio

import pytest
from conftest import NOW, Clock, FakeIB, until
from ib_async import Stock

from src.book import BookStream
from src.level1 import Level1Lines
from src.liquidity import REQUEST_GAP_SECONDS, TradesStream
from src.liquidity_status import RETRY_SECONDS

SPY = Stock("SPY", "SMART", "USD", conId=756733)


@pytest.fixture
def live_ib(clock):
    ib = FakeIB(now=clock.now)
    ib.connected = True
    return ib


async def quick_sleep(seconds):
    await asyncio.sleep(0.01)


async def test_a_book_stops_sampling_when_ib_drops_and_samples_again_when_it_is_back(
    live_ib, clock
):
    stream = BookStream(live_ib, SPY, 5, 1, clock.now, sleep=quick_sleep)
    messages = []
    stream.add(messages.append)
    stream.start()
    try:
        live_ib.book("SPY", [(763.52, 100)], [(763.53, 200)])
        await until(lambda: any(m["type"] == "book" for m in messages))

        stream.interrupt()
        messages.clear()
        clock.advance(5)
        await asyncio.sleep(0.1)
        assert messages == []

        stream.reopen()
        live_ib.book("SPY", [(763.52, 100)], [(763.53, 200)])
        await until(lambda: any(m["type"] == "book" for m in messages))
    finally:
        stream.stop()


async def test_a_book_waiting_to_retry_gives_it_up_when_ib_drops(live_ib, clock):
    live_ib.depth_rejections["SPY"] = 309
    release = asyncio.Event()

    async def sleep(seconds):
        await release.wait()

    stream = BookStream(live_ib, SPY, 5, 1, clock.now, sleep=sleep)
    stream.start()
    try:
        await until(lambda: stream.status == "limit")
        stream.interrupt()
        release.set()
        await asyncio.sleep(0.05)

        assert len(live_ib.depth_requests) == 1
    finally:
        stream.stop()


async def test_a_trades_stream_that_was_limited_asks_once_when_ib_is_back(live_ib, clock):
    live_ib.tick_by_tick_rejections["SPY"] = 10190
    never = asyncio.Event()

    async def sleep(seconds):
        if seconds == RETRY_SECONDS:
            await never.wait()
        await Clock.sleep(clock, seconds)

    stream = TradesStream(live_ib, Level1Lines(live_ib), SPY, clock.now, sleep=sleep)
    stream.start()
    try:
        await until(lambda: stream.status == "limit")
        await until(lambda: len(live_ib.tick_by_tick_requests) == 1)
        clock.advance(5)

        stream.interrupt()
        stream.reopen()
        await until(lambda: len(live_ib.tick_by_tick_requests) == 2)
        await asyncio.sleep(0.05)

        first, second = (time for _, time in live_ib.tick_by_tick_requests)
        assert len(live_ib.tick_by_tick_requests) == 2
        assert (second - first).total_seconds() >= REQUEST_GAP_SECONDS
        assert first == NOW
    finally:
        stream.stop()
