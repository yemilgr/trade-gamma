"""The live quotes of the option chain an Open dialog lists (manual selection):
while a client watches a chain (its underlying and the contracts' ids), the
Level 1 line of the underlying and of each contract is held, shared with the
charts', the watchlist's and the entry quote's, and the spot and each
contract's bid, ask, spread, delta and volume are sent as one `chain_quotes`
message, at most one a second."""

import asyncio
import logging
import math
from collections.abc import Awaitable, Callable
from datetime import datetime

from ib_async import Contract, Ticker

from .answers import NoAnswer
from .contracts import UnknownTicker
from .spot import spot_price
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# The most often a client is sent the chain: ticks come many a second
SEND_EVERY_SECONDS = 1.0

# The most contracts one client can watch (IB allows 100 lines in all, by default)
MAX_CONTRACTS = 60


def _price(value: float | None) -> float | None:
    return value if value is not None and value == value and 0 < value < 1e300 else None


def _volume(value: float | None) -> float | None:
    return value if value is not None and value == value and 0 <= value < 1e300 else None


def _delta(ticker: Ticker) -> float | None:
    greeks = ticker.modelGreeks
    delta = greeks.delta if greeks is not None else None
    return round(delta, 4) if delta is not None and not math.isnan(delta) else None


class _Held:
    """A line one watch holds: the contract and its ticker."""

    def __init__(self, contract: Contract, ticker: Ticker):
        self.contract = contract
        self.ticker = ticker
        self.handler: Callable[[Ticker], None] | None = None


class _Watch:
    """What one client watches: the underlying's line and each contract's."""

    def __init__(self, symbol: str, underlying: _Held, options: dict[int, _Held]):
        self.symbol = symbol
        self.underlying = underlying
        self.options = options
        self.message: dict | None = None
        self.last_sent: datetime | None = None
        self.pending: asyncio.Task | None = None

    def held(self) -> list[_Held]:
        return [self.underlying, *self.options.values()]


class ChainQuotes:
    """One watched chain per client; a new watch replaces the old."""

    def __init__(
        self,
        subscriptions: Subscriptions,
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable],
    ):
        self.subscriptions = subscriptions
        self.now = now
        self.sleep = sleep
        self._watches: dict[Listener, _Watch] = {}
        self._stale = False
        subscriptions.on_reopen.append(self.reopen)

    async def watch(self, listener: Listener, symbol: str, con_ids: list[int]):
        """Send listener the spot of symbol and the quotes of the contracts
        con_ids name, now and on each change. A contract IB doesn't know is
        left out."""
        self.unwatch(listener)
        contracts = self.subscriptions.contracts
        con_ids = list(dict.fromkeys(con_ids))[:MAX_CONTRACTS]
        try:
            underlying = await contracts.underlying(symbol)
            found = await asyncio.gather(
                *(contracts.by_con_id(con_id) for con_id in con_ids), return_exceptions=True
            )
        except (UnknownTicker, NoAnswer, ConnectionError) as error:
            log.warning("Not quoting the chain of %s: %s", symbol, error)
            return
        # Another watch, or the end of the client's, may have come meanwhile
        self.unwatch(listener)
        options: dict[int, _Held] = {}
        for con_id, contract in zip(con_ids, found, strict=True):
            if isinstance(contract, Contract):
                options[con_id] = _Held(contract, self.subscriptions.hold_level_1(contract))
            else:
                log.warning("Not quoting contract %s of %s: %s", con_id, symbol, contract)
        watch = _Watch(
            symbol.strip().upper(),
            _Held(underlying, self.subscriptions.hold_level_1(underlying)),
            options,
        )
        for held in watch.held():
            self._listen(listener, watch, held)
        self._watches[listener] = watch
        self._send(listener, watch)

    def unwatch(self, listener: Listener):
        """Stop sending to listener and let go of its lines."""
        watch = self._watches.pop(listener, None)
        if watch is None:
            return
        if watch.pending:
            watch.pending.cancel()
        for held in watch.held():
            if held.handler is not None:
                held.ticker.updateEvent -= held.handler
            self.subscriptions.release_level_1(held.contract)

    def interrupt(self):
        """IB dropped: resend the last quotes as stale, cancelling nothing."""
        self._stale = True
        for listener, watch in list(self._watches.items()):
            self._send(listener, watch)

    def reopen(self):
        """IB is back and the lines requested again: listen to the new tickers."""
        self._stale = False
        for listener, watch in list(self._watches.items()):
            for held in watch.held():
                if held.handler is not None:
                    held.ticker.updateEvent -= held.handler
                ticker = self.subscriptions.level_1_of(held.contract)
                if ticker is not None:
                    held.ticker = ticker
                    self._listen(listener, watch, held)
            self._send(listener, watch)

    def stop(self):
        for listener in list(self._watches):
            self.unwatch(listener)

    def _listen(self, listener: Listener, watch: _Watch, held: _Held):
        held.handler = lambda _t, w=watch, c=listener: self._changed(c, w)
        held.ticker.updateEvent += held.handler

    def _build(self, watch: _Watch) -> dict:
        quotes = []
        for con_id, held in watch.options.items():
            ticker = held.ticker
            bid, ask = _price(ticker.bid), _price(ticker.ask)
            quotes.append(
                {
                    "con_id": con_id,
                    "bid": bid,
                    "ask": ask,
                    "spread": round(ask - bid, 4) if bid is not None and ask is not None and ask >= bid else None,
                    "delta": _delta(ticker),
                    "volume": _volume(ticker.volume),
                }
            )
        return {
            "type": "chain_quotes",
            "symbol": watch.symbol,
            "spot": spot_price(watch.underlying.ticker),
            "quotes": quotes,
            "stale": self._stale,
        }

    def _changed(self, listener: Listener, watch: _Watch):
        """A tick: send it, but not more often than every SEND_EVERY_SECONDS,
        the ticks in between as one."""
        if watch.pending:
            return
        wait = 0.0
        if watch.last_sent is not None:
            wait = SEND_EVERY_SECONDS - (self.now() - watch.last_sent).total_seconds()
        if wait <= 0:
            self._send(listener, watch)
        else:
            watch.pending = asyncio.create_task(self._send_later(listener, watch, wait))

    async def _send_later(self, listener: Listener, watch: _Watch, wait: float):
        await self.sleep(wait)
        watch.pending = None
        if self._watches.get(listener) is watch:
            self._send(listener, watch)

    def _send(self, listener: Listener, watch: _Watch):
        message = self._build(watch)
        if message == watch.message:
            return
        watch.message = message
        watch.last_sent = self.now()
        listener(message)
