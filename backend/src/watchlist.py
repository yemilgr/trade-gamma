"""The watchlist's live quotes (spec 23, ADR 0004): while a page watches the
list, one Level 1 line per symbol, shared with the charts', and the last
price and previous close of each sent as a watchlist message."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime

from ib_async import Contract, Ticker

from .contracts import UnknownTicker
from .futures import is_continuous
from .spot import NOT_SUBSCRIBED, spot_price
from .store import Store
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# The most often a client is sent the quotes: ticks come many a second
SEND_EVERY_SECONDS = 1.0


def _is_price(price: float) -> bool:
    return price == price and price > 0


class WatchlistQuotes:
    """The quotes of the watchlist's symbols, sent to every watcher on each
    change, at most once a second. The rows aren't active tickers: they
    start no GEX or liquidity cycle."""

    def __init__(
        self,
        subscriptions: Subscriptions,
        store: Store,
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable],
    ):
        self.subscriptions = subscriptions
        self.store = store
        self.now = now
        self.sleep = sleep
        self.listeners: set[Listener] = set()
        # The symbols of the list, in order, and the lines held for them
        self._symbols: list[str] = []
        self._held: dict[str, Contract] = {}
        self._tickers: dict[str, Ticker] = {}
        # Symbols IB refused market data for, and whether IB is down
        self._refused: set[str] = set()
        self._stale = False
        self._lock = asyncio.Lock()
        self._message: dict | None = None
        self._last_sent: datetime | None = None
        self._pending: asyncio.Task | None = None
        self._retry: asyncio.Task | None = None
        subscriptions.on_reopen.append(self.reopen)
        subscriptions.roll_followers.append(self.follow_rolls)
        subscriptions.ib.errorEvent += self._on_error

    def last(self) -> dict | None:
        """The last watchlist message sent; None before the first."""
        return self._message

    async def watch(self, listener: Listener):
        """Send listener the quotes now and on each change, holding the
        lines of the list while anybody watches."""
        self.listeners.add(listener)
        await self._reconcile()
        if listener not in self.listeners:
            return
        if self._build() != self._message:
            # News for everybody, counted like any other send
            self._send()
        else:
            listener(self._message)

    def unwatch(self, listener: Listener):
        """Stop sending to listener; with nobody left, release the lines."""
        self.listeners.discard(listener)
        if not self.listeners:
            self._release_all()

    async def _reconcile(self):
        """Hold the lines of the list's symbols and release those no longer
        on it, if anybody watches; one that couldn't be quoted before is
        tried again. Sends nothing."""
        async with self._lock:
            if not self.listeners:
                return
            self._symbols = await self.store.watchlist()
            for symbol in list(self._held):
                if symbol not in self._symbols:
                    self._release(symbol)
            for symbol in self._symbols:
                if symbol in self._held or not self.listeners:
                    continue
                try:
                    contract = await self.subscriptions.contracts.underlying(
                        symbol, future=True
                    )
                    self._hold(symbol, contract)
                except (UnknownTicker, ConnectionError) as error:
                    log.warning("Not quoting %s: %s", symbol, error)

    async def list_changed(self):
        """The list changed: hold and release lines, and send the quotes."""
        await self._reconcile()
        if self.listeners:
            self._changed()

    def interrupt(self):
        """IB dropped: resend the last quotes as stale, cancelling nothing."""
        self._stale = True
        if self.listeners:
            self._send()

    def reopen(self):
        """IB is back and the lines requested again: listen to the new
        tickers, and forget what IB refused and that it was down."""
        self._stale = False
        self._refused.clear()
        if self.listeners and len(self._held) < len(self._symbols):
            # Those IB couldn't place while it was down
            self._retry = asyncio.create_task(self.list_changed())
        for symbol, contract in self._held.items():
            self._tickers[symbol].updateEvent -= self._on_update
            ticker = self.subscriptions.level_1_of(contract)
            self._tickers[symbol] = ticker
            ticker.updateEvent += self._on_update
        if self.listeners:
            self._send()

    async def follow_rolls(self) -> list[str]:
        """Move the line of each continuous future of the list whose front
        month changed (it rolls as a session begins, ADR 0031) to its new
        month. Returns the tickers moved."""
        moved = []
        async with self._lock:
            for symbol in [s for s in self._held if is_continuous(s)]:
                front = (await self.subscriptions.contracts.future(symbol)).contract
                if symbol not in self._held or self._held[symbol].conId == front.conId:
                    continue
                self._release(symbol)
                self._hold(symbol, front)
                moved.append(symbol)
        if moved and self.listeners:
            self._changed()
        return moved

    def stop(self):
        """Let go of everything."""
        self.listeners.clear()
        self._release_all()

    def _hold(self, symbol: str, contract: Contract):
        ticker = self.subscriptions.hold_level_1(contract)
        ticker.updateEvent += self._on_update
        self._held[symbol] = contract
        self._tickers[symbol] = ticker

    def _release(self, symbol: str):
        self._tickers.pop(symbol).updateEvent -= self._on_update
        self._refused.discard(symbol)
        self.subscriptions.release_level_1(self._held.pop(symbol))

    def _release_all(self):
        for symbol in list(self._held):
            self._release(symbol)
        for name in ("_pending", "_retry"):
            task = getattr(self, name)
            if task:
                task.cancel()
                setattr(self, name, None)
        self._message = None
        self._last_sent = None

    def _quote(self, symbol: str) -> dict:
        ticker = self._tickers.get(symbol)
        return {
            "symbol": symbol,
            "last": spot_price(ticker) if ticker else None,
            "prev_close": ticker.close if ticker and _is_price(ticker.close) else None,
            "subscribed": symbol not in self._refused,
        }

    def _build(self) -> dict:
        return {
            "type": "watchlist",
            "stale": self._stale,
            "quotes": [self._quote(s) for s in self._symbols],
        }

    def _on_error(self, req_id: int, code: int, message: str, contract: Contract | None):
        """IB refused a symbol's market data: only its row loses the price."""
        if code not in NOT_SUBSCRIBED or contract is None:
            return
        for symbol, held in self._held.items():
            if held is contract or (held.conId and held.conId == contract.conId):
                self._refused.add(symbol)
                log.warning("No market data for %s: error %s, %s", symbol, code, message)
                if self.listeners:
                    self._send()

    def _on_update(self, ticker: Ticker):
        # A price after a refusal: the subscription is there after all
        if self._refused and spot_price(ticker) is not None:
            for symbol, held in self._tickers.items():
                if held is ticker:
                    self._refused.discard(symbol)
        self._changed()

    def _changed(self):
        """Something changed: send it, but not more often than every
        SEND_EVERY_SECONDS, the changes in between as one."""
        if self._pending:
            return
        wait = 0.0
        if self._last_sent is not None:
            wait = SEND_EVERY_SECONDS - (self.now() - self._last_sent).total_seconds()
        if wait <= 0:
            self._send()
        else:
            self._pending = asyncio.create_task(self._send_later(wait))

    async def _send_later(self, wait: float):
        await self.sleep(wait)
        self._pending = None
        self._send()

    def _send(self):
        message = self._build()
        if message == self._message:
            return
        self._message = message
        self._last_sent = self.now()
        for listener in list(self.listeners):
            listener(message)
