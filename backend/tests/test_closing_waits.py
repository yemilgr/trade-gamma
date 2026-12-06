"""What a Close waits for, and for how long (spec 52, ticket 06)."""

import asyncio
from datetime import UTC, datetime

from conftest import make_trade
from ib_async import Stock

from src.closing import Closer, _ShrinkSettle

SPY = Stock("SPY", "SMART", "USD", conId=756733)


def closer_with(ib, polls: list[float]) -> Closer:
    async def sleep(seconds):
        polls.append(seconds)
        await asyncio.sleep(10)  # a real poll would still be waiting

    return Closer(ib, lambda: 11, now=lambda: datetime.now(UTC), sleep=sleep)


async def test_a_wait_ends_when_ib_reports_the_order_not_at_the_next_poll(ib):
    trade = make_trade(SPY)
    closer = closer_with(ib, [])

    async def cancelled_soon():
        await asyncio.sleep(0.01)
        trade.orderStatus.status = "Cancelled"
        ib.orderStatusEvent.emit(trade)

    asyncio.create_task(cancelled_soon())
    async with asyncio.timeout(1):
        assert await closer._wait_until(trade.isDone)


async def test_a_wait_that_already_holds_does_not_look_at_the_clock(ib):
    polls: list[float] = []
    closer = closer_with(ib, polls)

    assert await closer._wait_until(lambda: True)
    assert polls == []


async def test_a_wait_still_times_out_with_no_event(ib):
    now = datetime.now(UTC)
    clock = [0.0]

    async def sleep(seconds):
        clock[0] += seconds
        await asyncio.sleep(0)

    closer = Closer(
        ib, lambda: 11, now=lambda: datetime.fromtimestamp(now.timestamp() + clock[0], UTC), sleep=sleep
    )

    assert not await closer._wait_until(lambda: False, 0.5)


async def test_the_shrunk_legs_are_settled_once_each_is_live_again(ib):
    first, second = make_trade(SPY), make_trade(SPY)
    first.order.orderId, second.order.orderId = 11, 12
    settle = _ShrinkSettle(ib)
    settle.expect(11)
    settle.expect(12)

    ib.orderStatusEvent.emit(first)
    assert not settle.done()
    ib.orderStatusEvent.emit(second)

    assert settle.done()
    settle.detach()


async def test_a_leg_that_was_not_shrunk_does_not_settle_it(ib):
    other = make_trade(SPY)
    other.order.orderId = 99
    settle = _ShrinkSettle(ib)
    settle.expect(11)

    ib.orderStatusEvent.emit(other)

    assert not settle.done()
    settle.detach()
