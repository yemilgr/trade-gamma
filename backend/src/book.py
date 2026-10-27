"""The order book of a ticker from IB, sampled."""

import asyncio
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime

from ib_async import Contract, Ticker

from .streams import Stream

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
    until start()."""

    def __init__(
        self,
        ib,
        contract: Contract,
        rows: int,
        sample_seconds: float,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        record: Callable[[str, dict], None] | None = None,
    ):
        super().__init__()
        self.ib = ib
        self.contract = contract
        self.rows = rows
        self.sample_seconds = sample_seconds
        self._now = now
        # Given each sample, as it's sent
        self._record = record
        self._ticker: Ticker | None = None
        self._sampling: asyncio.Task | None = None

    @property
    def running(self) -> bool:
        return self._ticker is not None

    def start(self):
        """Ask IB for the book and start sampling it."""
        if self.running:
            return
        self._request()
        self._sampling = asyncio.create_task(self._sample_when_due())

    def stop(self):
        """Cancel the book and stop sampling."""
        if not self.running:
            return
        self._sampling.cancel()
        self._ticker = None
        if self.ib.isConnected():
            self.ib.cancelMktDepth(self.contract, True)

    def reopen(self):
        """IB's new connection knows nothing of the book: ask again."""
        if self.running:
            self._request()

    def close(self):
        self.stop()

    def _request(self):
        self._ticker = self.ib.reqMktDepth(self.contract, self.rows, True)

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
                await asyncio.sleep(min(CHECK_SECONDS, self.sample_seconds))
