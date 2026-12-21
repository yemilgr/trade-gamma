"""The US market's session, and what an order of shares is like outside its
regular hours (spec 66, ADR 0026).

Outside regular hours IB only works limits and stop limits of US stocks, with
`outsideRth`: a market or a stop waits for 09:30. So in the pre-market and
the post-market an order is sent in the form that works there."""

import asyncio
import logging
from collections.abc import Callable, Sequence
from datetime import date, datetime, time
from typing import Literal

from ib_async import Order
from ib_async.contract import TradingSession

from .contracts import Contracts
from .models import ET

log = logging.getLogger(__name__)

Session = Literal["pre", "open", "post", "closed"]

# The sessions out of regular hours in which the market trades, as the UI names them
EXTENDED: dict[str, str] = {"pre": "Pre-market", "post": "Post-market"}

# How long IB has to list the market's hours, when they aren't known yet,
# before an order goes by the fixed ones: a Close can't wait ANSWER_SECONDS
HOURS_SECONDS = 3.0

# The tick of shares, whose prices under $1 aren't told apart
SHARE_TICK = 0.01

# The orders IB works outside regular hours, if they ask for it
OUTSIDE_TYPES = ("LMT", "STP LMT")


def _fixed_session(now: datetime) -> Session:
    """The session by the fixed hours, when IB's aren't known: no holidays."""
    here = now.astimezone(ET)
    if here.weekday() >= 5 or not time(4) <= here.time() < time(20):
        return "closed"
    if here.time() < time(9, 30):
        return "pre"
    return "open" if here.time() < time(16) else "post"


def fixed_hours(day: date) -> TradingSession:
    """A day's regular session by the fixed hours, whether or not it has one."""
    return TradingSession(*(datetime.combine(day, at, ET) for at in (time(9, 30), time(16))))


def session_at(
    now: datetime, regular: Sequence[TradingSession], extended: Sequence[TradingSession]
) -> Session:
    """The session at now by IB's regular and extended hours (so holidays and
    half days count), or by the fixed ones if it lists none. The page's
    `marketStatus.ts` tells it the same way."""
    if not regular and not extended:
        return _fixed_session(now)
    if any(s.start <= now < s.end for s in regular):
        return "open"
    within = next((s for s in extended if s.start <= now < s.end), None)
    if within is None:
        return "closed"
    return "pre" if any(now <= s.start < within.end for s in regular) else "post"


class MarketClock:
    """Which session the market is in, by the hours IB lists for `symbol`."""

    def __init__(self, contracts: Contracts, symbol: str, now: Callable[[], datetime]):
        self.contracts = contracts
        self.symbol = symbol
        self._now = now

    async def session(self) -> Session:
        """The session now. Never fails nor takes over HOURS_SECONDS: with no
        answer it goes by the fixed hours, and the answer, if it comes, is
        kept for the next order."""
        now = self._now()
        hours = await self._known_hours(now)
        return _fixed_session(now) if hours is None else session_at(now, *hours)

    async def regular_session(self, day: date) -> TradingSession | None:
        """The regular hours of a day, None if the market doesn't open on it:
        early to close on a half day. IB lists them from today on; by the
        fixed ones a day before (its holidays and half days aren't known), or
        one of which IB says nothing. Like session, it never fails."""
        now = self._now()
        hours = await self._known_hours(now)
        listed = {s.start.astimezone(ET).date(): s for s in (hours[0] if hours else ())}
        if day in listed:
            return listed[day]
        if listed and now.astimezone(ET).date() <= day < max(listed):
            return None
        return None if day.weekday() >= 5 else fixed_hours(day)

    async def _known_hours(self, now: datetime):
        """The regular and extended hours IB lists, None (with a WARNING) if
        it fails to within HOURS_SECONDS."""
        if not getattr(self.contracts.ib, "upstream_available", True):
            return None
        asked = asyncio.ensure_future(self._hours(now))
        await asyncio.wait({asked}, timeout=HOURS_SECONDS)
        if not asked.done():
            asked.add_done_callback(lambda task: task.cancelled() or task.exception())
        elif asked.exception() is None:
            return asked.result()
        log.warning("The market's hours are not known: going by the fixed ones")
        return None

    async def _hours(self, now: datetime):
        return await self.contracts.market_hours(
            await self.contracts.underlying(self.symbol), now
        )


def limit_past(action: str, price: float, percent: float) -> float:
    """A limit `percent` past a price, on the side that fills: under it to
    sell, over it to buy, a tick away at least and never under one."""
    sign = -1 if action == "SELL" else 1
    limit = round(price * (1 + sign * percent / 100), 2)
    if abs(limit - price) < SHARE_TICK - 1e-9:
        limit = round(price + sign * SHARE_TICK, 2)
    return max(limit, SHARE_TICK)


def outside_rth(order: Order, percent: float) -> Order:
    """The order, changed into the form that works outside regular hours: a
    stop becomes a stop limit whose limit is `percent` past its trigger. A
    trailing stop has none here and is left as it is."""
    if order.orderType == "STP":
        order.orderType = "STP LMT"
        order.lmtPrice = limit_past(order.action, order.auxPrice, percent)
    if order.orderType in OUTSIDE_TYPES:
        order.outsideRth = True
    return order


def works_outside(order: Order) -> bool:
    """Whether IB works the order outside regular hours."""
    return order.orderType in OUTSIDE_TYPES and bool(order.outsideRth)
