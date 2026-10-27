"""The liquidity of a ticker: its trades from IB, added up in groups."""

import asyncio
import math
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import UTC, datetime
from typing import Literal, NamedTuple

from ib_async import Contract, Ticker

from .level1 import Level1Lines
from .streams import Stream

Side = Literal["buy", "sell", "mid"]
Venue = Literal["exchange", "off"]
# What a ticker's trades (or book) are doing: taken, not taken, refused for
# lack of a subscription, or for IB's limit
Status = Literal["ok", "off", "no-subscription", "limit"]

# The errors IB answers a tick-by-tick request it rejects with. Not verified
# against TWS yet (spec 09, fact 2)
NO_SUBSCRIPTION_ERRORS = frozenset({10089})
LIMIT_ERRORS = frozenset({10190})

# A request IB rejected for its limit is made again every minute
RETRY_SECONDS = 60
# IB admits no two tick-by-tick requests for an instrument less than this
# many seconds apart
REQUEST_GAP_SECONDS = 15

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


def liquidity_message(symbol: str, trades: Status, book: Status = "off") -> dict:
    return {"type": "liquidity", "symbol": symbol, "book": book, "trades": trades}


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
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        requested: dict[str, datetime] | None = None,
        book_status: Callable[[], Status] = lambda: "off",
    ):
        super().__init__()
        self._record = record
        self.ib = ib
        self.lines = lines
        self.contract = contract
        self._now = now
        self._sleep = sleep
        # The book's status, which the liquidity message tells with the trades'
        self._book_status = book_status
        # When each symbol's trades were last requested, shared by the
        # streams so a ticker left and asked for again waits for IB's gap
        self._requested = {} if requested is None else requested
        self.status: Status = "off"
        # Whether IB has the request, to cancel it
        self._live = False
        # The request waiting on IB's gap, and the one waiting to retry
        self._waiting: asyncio.Task | None = None
        self._retrying: asyncio.Task | None = None
        self._open: dict[_Key, _Sum] = {}
        self._ticker: Ticker | None = None
        self._closing: asyncio.Task | None = None

    @property
    def running(self) -> bool:
        return self._ticker is not None

    def catch_up(self) -> list[dict]:
        return [liquidity_message(self.contract.symbol, self.status, self._book_status())]

    def start(self):
        """Ask IB for the trades, holding the Level 1 line open."""
        if self.running:
            return
        self._ticker = self.lines.hold(self.contract)
        self._ticker.updateEvent += self._on_update
        self.ib.errorEvent += self._on_error
        self._closing = asyncio.create_task(self._close_when_over())
        self._set_status("ok")
        self._request()

    def stop(self):
        """Cancel the trades and let go of the line, sending the groups that
        were open."""
        if not self.running:
            return
        self._closing.cancel()
        self._stop_waiting()
        self._ticker.updateEvent -= self._on_update
        self.ib.errorEvent -= self._on_error
        self._ticker = None
        if self._live and self.ib.isConnected():
            self.ib.cancelTickByTickData(self.contract, "Last")
        self._live = False
        self.lines.release(self.contract)
        self._close(lambda key: True)
        self._set_status("off")

    def interrupt(self):
        """IB dropped: close the groups that were open and stop waiting for
        trades or for a moment to ask for them. Nothing is cancelled: the
        connection that held them is gone."""
        if not self.running:
            return
        self._stop_waiting()
        self._live = False
        self._close(lambda key: True)

    def reopen(self):
        """IB's new connection knows nothing of the trades: ask again, and
        listen to the line's new ticker. One IB refused for lack of a
        subscription stays refused until the stream is opened again."""
        if not self.running:
            return
        self._ticker.updateEvent -= self._on_update
        self._ticker = self.lines.ticker(self.contract.symbol)
        self._ticker.updateEvent += self._on_update
        self._stop_waiting()
        if self.status == "no-subscription":
            return
        self._request()
        if self.status == "limit":
            self._retrying = asyncio.create_task(self._retry())

    def _set_status(self, status: Status):
        if status != self.status:
            self.status = status
            self._send(liquidity_message(self.contract.symbol, status, self._book_status()))

    def _stop_waiting(self):
        for task in (self._waiting, self._retrying):
            if task is not None:
                task.cancel()
        self._waiting = self._retrying = None

    def _gap(self) -> float:
        """Seconds still to wait before IB admits another request."""
        last = self._requested.get(self.contract.symbol)
        if last is None:
            return 0
        return max(0, REQUEST_GAP_SECONDS - (self._now() - last).total_seconds())

    def _request(self):
        """Ask IB for the trades: now, or when its gap since the last
        request is over."""
        if self._gap() <= 0:
            self._send_request()
        else:
            self._waiting = asyncio.create_task(self._request_after_gap())

    async def _request_after_gap(self):
        await self._wait_for_gap()
        self._waiting = None
        self._send_request()

    async def _wait_for_gap(self):
        while (gap := self._gap()) > 0:
            await self._sleep(gap)

    def _send_request(self):
        self._requested[self.contract.symbol] = self._now()
        self._live = True
        self.ib.reqTickByTickData(self.contract, "Last")

    def _on_error(self, req_id, code, message, contract=None):
        if not self.running or contract is None or contract.symbol != self.contract.symbol:
            return
        if code in NO_SUBSCRIPTION_ERRORS:
            self._live = False
            self._set_status("no-subscription")
        elif code in LIMIT_ERRORS:
            self._live = False
            self._set_status("limit")
            if self._retrying is None:
                self._retrying = asyncio.create_task(self._retry())

    async def _retry(self):
        """Ask again every minute until the trades come."""
        with suppress(asyncio.CancelledError):
            while self.status == "limit":
                await self._sleep(RETRY_SECONDS)
                await self._wait_for_gap()
                self._send_request()
            self._retrying = None

    def close(self):
        self.stop()

    def _on_update(self, ticker: Ticker):
        # The trades are coming: IB admitted the request
        if ticker.tickByTicks and self.status == "limit":
            self._set_status("ok")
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
