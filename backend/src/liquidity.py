"""The liquidity of a ticker: its trades from IB, added up in groups."""

import asyncio
import math
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime
from typing import Literal, NamedTuple

from ib_async import Contract, Ticker

from .level1 import Level1Lines
from .streams import Stream

Side = Literal["buy", "sell", "mid"]
Venue = Literal["exchange", "off"]

# The exchanges IB reports for the trades reported to a TRF (dark pools,
# internalizers). Not verified against TWS yet (spec 09, fact 3): if IB
# reports them under another, they count as exchange trades.
OFF_EXCHANGES = frozenset({"D", "FINRA"})

# What an auction's special conditions say (spec 09, fact 4, also to be
# verified): opening and closing auctions, and reopenings, have no aggressor
# and would crush the scale of the bubbles
AUCTION_WORDS = ("open", "clos", "auction")

# A group closes once its second is over and this many seconds have passed
# (less than the 1 s the spec allows), checked each CLOSE_CHECK_SECONDS
CLOSE_GRACE_SECONDS = 0.5
CLOSE_CHECK_SECONDS = 0.25


def _known(price: float) -> bool:
    return not math.isnan(price) and price > 0


def side_of(price: float, bid: float, ask: float) -> Side:
    """Buy at the ask or above, sell at the bid or below, else (or with no
    bid/ask yet) between them."""
    if _known(ask) and price >= ask:
        return "buy"
    if _known(bid) and price <= bid:
        return "sell"
    return "mid"


def is_auction(conditions: str) -> bool:
    return any(word in conditions.lower() for word in AUCTION_WORDS)


class _Key(NamedTuple):
    time: int
    side: Side | None
    venue: Venue


class _Sum:
    def __init__(self):
        self.value = 0.0
        self.volume = 0.0
        self.prints = 0


class TradesStream(Stream):
    """The groups of the trades of a stock or ETF: those of the same second,
    side and venue. Each is sent to every listener, as a trades message, once
    it's closed (and given to record, if any): when a trade of a later second comes, or a moment after its
    second ends. The stream shares the ticker's Level 1 line, for the bid and
    ask each trade is classified by. It trades nothing until start()."""

    def __init__(
        self,
        ib,
        lines: Level1Lines,
        contract: Contract,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        record: Callable[[str, list[dict]], None] | None = None,
    ):
        super().__init__()
        self._record = record
        self.ib = ib
        self.lines = lines
        self.contract = contract
        self._now = now
        self._open: dict[_Key, _Sum] = {}
        self._ticker: Ticker | None = None
        self._closing: asyncio.Task | None = None

    @property
    def running(self) -> bool:
        return self._ticker is not None

    def start(self):
        """Ask IB for the trades, holding the Level 1 line open."""
        if self.running:
            return
        self._ticker = self.lines.hold(self.contract)
        self._ticker.updateEvent += self._on_update
        self.ib.reqTickByTickData(self.contract, "Last")
        self._closing = asyncio.create_task(self._close_when_over())

    def stop(self):
        """Cancel the trades and let go of the line, sending the groups that
        were open."""
        if not self.running:
            return
        self._closing.cancel()
        self._ticker.updateEvent -= self._on_update
        self._ticker = None
        if self.ib.isConnected():
            self.ib.cancelTickByTickData(self.contract, "Last")
        self.lines.release(self.contract)
        self._close(lambda key: True)

    def reopen(self):
        """IB's new connection knows nothing of the trades: ask again, and
        listen to the line's new ticker."""
        if not self.running:
            return
        self._ticker.updateEvent -= self._on_update
        self._ticker = self.lines.ticker(self.contract.symbol)
        self._ticker.updateEvent += self._on_update
        self.ib.reqTickByTickData(self.contract, "Last")

    def close(self):
        self.stop()

    def _on_update(self, ticker: Ticker):
        for tick in ticker.tickByTicks:
            self._add(tick, ticker.bid, ticker.ask)

    def _add(self, tick, bid: float, ask: float):
        if tick.size <= 0 or is_auction(tick.specialConditions):
            return
        second = int(tick.time.timestamp())
        # A trade of a later second closes the groups of the earlier ones
        self._close(lambda key: key.time < second)
        if tick.exchange in OFF_EXCHANGES:
            key = _Key(second, None, "off")
        else:
            key = _Key(second, side_of(tick.price, bid, ask), "exchange")
        total = self._open.setdefault(key, _Sum())
        total.value += tick.price * tick.size
        total.volume += tick.size
        total.prints += 1

    def _close(self, closes: Callable[[_Key], bool]):
        keys = [key for key in self._open if closes(key)]
        if not keys:
            return
        groups = []
        for key in sorted(keys, key=lambda k: (k.time, k.venue, k.side or "")):
            total = self._open.pop(key)
            groups.append(
                {
                    "time": key.time,
                    "side": key.side,
                    "venue": key.venue,
                    "price": total.value / total.volume,
                    "volume": total.volume,
                    "prints": total.prints,
                }
            )
        if self._record is not None:
            self._record(self.contract.symbol, groups)
        self._send({"type": "trades", "symbol": self.contract.symbol, "groups": groups})

    async def _close_when_over(self):
        """Close the groups whose second is over, though no trade comes."""
        with suppress(asyncio.CancelledError):
            while True:
                await asyncio.sleep(CLOSE_CHECK_SECONDS)
                now = self._now().timestamp()
                self._close(lambda key: key.time + 1 + CLOSE_GRACE_SECONDS <= now)
