"""The order book of a ticker from IB, sampled."""

import asyncio
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import UTC, datetime

from ib_async import Contract, Ticker

from .liquidity_status import RETRY_SECONDS, Status, liquidity_message
from .streams import Stream

# How long a retried request waits for IB's rejection before it counts as taken
ANSWER_SECONDS = 1

# The errors IB answers a market depth request it rejects with: no Level II
# subscription, or no more symbols of depth admitted. Not verified against
# TWS yet (spec 09, fact 2; 309 is the old report of the limit)
NO_SUBSCRIPTION_ERRORS = frozenset({10092})
LIMIT_ERRORS = frozenset({309})

# How often a stream looks at the clock for a sample that is due (s, at most)
CHECK_SECONDS = 0.25


class BookStream(Stream):
    """The SMART book of a stock or ETF (`reqMktDepth` with `isSmartDepth`:
    the sum of the exchanges subscribed to), `rows` per side. Every
    `sample_seconds` its state is sent to each listener as a book message,
    its levels as [price, size], best first; with no book, or an empty one,
    nothing is sent, and the next sample is the first that has something. A
    reset (IB's error 317) empties the book: ib_async does that to the
    ticker, and what comes after fills it again. It asks IB for nothing
    until start().

    IB can refuse the book: for lack of a Level II subscription (status
    "no-subscription": not asked for again until the stream is started
    again), or because it admits no more symbols of depth ("limit": asked
    for again every minute until it enters). A refused book has no samples.
    Each change of status is sent as a liquidity message, with the status
    of the trades given by trades_status."""

    def __init__(
        self,
        ib,
        contract: Contract,
        rows: int,
        sample_seconds: float,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        record: Callable[[str, dict], None] | None = None,
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        trades_status: Callable[[], Status] = lambda: "off",
    ):
        super().__init__()
        self.ib = ib
        self.contract = contract
        self.rows = rows
        self.sample_seconds = sample_seconds
        self._now = now
        # Given each sample, as it's sent
        self._record = record
        self._sleep = sleep
        self._trades_status = trades_status
        self.status: Status = "off"
        # Whether IB has the request, to cancel it
        self._live = False
        self._retrying: asyncio.Task | None = None
        self._running = False
        # Whether IB refused the last request
        self._refused = False
        self._ticker: Ticker | None = None
        self._sampling: asyncio.Task | None = None

    @property
    def running(self) -> bool:
        return self._running

    def start(self):
        """Ask IB for the book and start sampling it."""
        if self.running:
            return
        self._running = True
        self.ib.errorEvent += self._on_error
        self._set_status("ok")
        self._request()
        self._sampling = asyncio.create_task(self._sample_when_due())

    def stop(self):
        """Cancel the book and stop sampling."""
        if not self.running:
            return
        self._sampling.cancel()
        self._stop_retrying()
        self.ib.errorEvent -= self._on_error
        self._running = False
        self._ticker = None
        if self._live and self.ib.isConnected():
            self.ib.cancelMktDepth(self.contract, True)
        self._live = False
        self._set_status("off")

    def interrupt(self):
        """IB dropped: stop sampling and give up the retry waiting. Nothing
        is cancelled: the connection that held the book is gone."""
        if not self.running:
            return
        self._sampling.cancel()
        self._stop_retrying()
        self._live = False

    def reopen(self):
        """IB's new connection knows nothing of the book: ask again, and
        sample again if the drop stopped it."""
        if not self.running:
            return
        if self._sampling.done():
            self._sampling = asyncio.create_task(self._sample_when_due())
        self._stop_retrying()
        if self.status == "no-subscription":
            return
        if self.status == "limit":
            self._retrying = asyncio.create_task(self._retry(at_once=True))
        else:
            self._request()

    def close(self):
        self.stop()

    def _request(self):
        self._live = True
        self._refused = False
        self._ticker = self.ib.reqMktDepth(self.contract, self.rows, True)

    def _set_status(self, status: Status):
        if status != self.status:
            self.status = status
            self._send(liquidity_message(self.contract.symbol, self._trades_status(), status))

    def _stop_retrying(self):
        if self._retrying is not None:
            self._retrying.cancel()
            self._retrying = None

    def _on_error(self, req_id, code, message, contract=None):
        if not self.running or contract is None or contract.symbol != self.contract.symbol:
            return
        if code in NO_SUBSCRIPTION_ERRORS:
            self._live = False
            self._refused = True
            self._set_status("no-subscription")
        elif code in LIMIT_ERRORS:
            self._live = False
            self._refused = True
            self._set_status("limit")
            if self._retrying is None:
                self._retrying = asyncio.create_task(self._retry())

    async def _retry(self, at_once: bool = False):
        """Ask again, at once or after a minute, and every minute until the
        book enters: IB has taken it if no rejection follows the request."""
        with suppress(asyncio.CancelledError):
            while self.status == "limit":
                if not at_once:
                    await self._sleep(RETRY_SECONDS)
                at_once = False
                if self.status != "limit" or not self.ib.isConnected():
                    continue
                self._request()
                await self._sleep(ANSWER_SECONDS)
                if not self._refused and self.running:
                    self._set_status("ok")
            self._retrying = None

    def _sample(self) -> dict | None:
        """The book as it is now, None if it's empty."""
        bids = [[level.price, level.size] for level in self._ticker.domBids]
        asks = [[level.price, level.size] for level in self._ticker.domAsks]
        if not bids and not asks:
            return None
        return {"time": int(self._now().timestamp()), "bids": bids, "asks": asks}

    async def _sample_when_due(self):
        due = self._now().timestamp()
        with suppress(asyncio.CancelledError):
            while True:
                now = self._now().timestamp()
                if now >= due and self.ib.isConnected():
                    sample = self._sample()
                    if sample is not None:
                        if self._record is not None:
                            self._record(self.contract.symbol, sample)
                        self._send({"type": "book", "symbol": self.contract.symbol, "sample": sample})
                        due = now + self.sample_seconds
                await self._sleep(min(CHECK_SECONDS, self.sample_seconds))
