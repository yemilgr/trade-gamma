"""How expensive an underlying's options are against its own history (spec
36): IV Rank and IV / HV, from IB's daily volatility bars."""

import asyncio
import logging
import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from ib_async import IB, BarData, Contract

from .answers import answered

log = logging.getLogger(__name__)

# How long a context with both measures serves: a year of daily bars changes little
TTL = timedelta(hours=1)
# And one missing a measure: IB answers an error (pacing, no subscription) with
# no bars, so it may only be passing; long enough that the order confirming a
# preview doesn't wait for IB again
INCOMPLETE_TTL = timedelta(seconds=60)


@dataclass(frozen=True)
class IvContext:
    """An underlying's IV Rank (0 to 1) and IV / HV ratio, and the volatility
    figures behind them; each None without the data for it."""

    rank: float | None = None
    ratio: float | None = None
    iv: float | None = None
    hv: float | None = None


def _figure(close: float) -> float | None:
    """A bar's volatility, or None for what IB has none of (-1, 0, NaN)."""
    return close if math.isfinite(close) and close > 0 else None


def _year(bars: list[BarData]) -> list[float]:
    """The daily IVs before the last bar that make up the year's range. A day
    of a single value (open, high, low and close the same) is left out: IB has
    false ones (QQQ's 30 Nov 2026, 125.9 % between days of 24 to 33 %), and one
    would set the range for a year. Unless most days are like that, where it
    says nothing."""
    days = [bar for bar in bars[:-1] if _figure(bar.close) is not None]
    ranged = [bar for bar in days if not bar.open == bar.high == bar.low == bar.close]
    return [bar.close for bar in (ranged if len(ranged) * 2 >= len(days) else days)]


def _context(ivs: list[BarData], hvs: list[BarData]) -> IvContext:
    """The context of a year's daily bars of IV and the latest of HV, oldest
    first."""
    iv = _figure(ivs[-1].close) if ivs else None
    hv = _figure(hvs[-1].close) if hvs else None
    rank = None
    if iv is not None:
        year = [*_year(ivs), iv]
        low, high = min(year), max(year)
        rank = (iv - low) / (high - low) if high > low else 0.0
    return IvContext(rank=rank, ratio=iv / hv if iv and hv else None, iv=iv, hv=hv)


class IvHistory:
    """The IvContext of each underlying, kept for TTL (INCOMPLETE_TTL if a
    measure is missing) while the connection to IB lasts."""

    def __init__(self, ib: IB, now: Callable[[], datetime] = lambda: datetime.now(UTC)):
        self.ib = ib
        self._now = now
        # By the underlying's conId: the context and until when it serves,
        # and the requests in progress
        self._kept: dict[int, tuple[datetime, IvContext]] = {}
        self._asking: dict[int, asyncio.Task[IvContext]] = {}
        ib.disconnectedEvent += self._forget

    async def of(self, underlying: Contract) -> IvContext:
        """The underlying's context, asked of IB if none is kept; calls at
        once share the request. Never raises for what IB doesn't give: that
        measure is None."""
        con_id = underlying.conId
        kept = self._kept.get(con_id)
        if kept is not None and self._now() < kept[0]:
            return kept[1]
        asking = self._asking.get(con_id)
        if asking is None:
            asking = self._asking[con_id] = asyncio.create_task(self._ask(underlying))
        # A caller that gives up mustn't cancel it for the others
        return await asyncio.shield(asking)

    def _forget(self):
        self._kept.clear()
        self._asking.clear()

    async def _ask(self, underlying: Contract) -> IvContext:
        con_id = underlying.conId
        ivs, hvs = await asyncio.gather(
            self._bars(underlying, "OPTION_IMPLIED_VOLATILITY", "1 Y"),
            self._bars(underlying, "HISTORICAL_VOLATILITY", "1 W"),
        )
        context = _context(ivs, hvs)
        # Not if the connection it was asked on has ended meanwhile
        if self._asking.get(con_id) is asyncio.current_task():
            del self._asking[con_id]
            complete = context.rank is not None and context.ratio is not None
            self._kept[con_id] = (self._now() + (TTL if complete else INCOMPLETE_TTL), context)
        return context

    async def _bars(self, underlying: Contract, what: str, duration: str) -> list[BarData]:
        """The underlying's daily bars of what, none if the request failed or
        went unanswered."""
        request = f"the {what} history of {underlying.symbol}"
        try:
            return await answered(
                self.ib.reqHistoricalDataAsync(
                    underlying,
                    endDateTime="",
                    durationStr=duration,
                    barSizeSetting="1 day",
                    whatToShow=what,
                    useRTH=True,
                    formatDate=2,
                ),
                request,
            )
        except Exception as error:
            log.warning("No %s: %s", request, error)
            return []
