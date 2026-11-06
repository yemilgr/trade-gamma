"""The live quote of what an Open dialog is about to buy or sell: while a
client watches an instrument (a stock, or an option by contract id), its Level 1
line is held, shared with the charts' and the watchlist's, and its bid, ask
and last are sent as `entry_quote` messages, at most one a second."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime

from ib_async import Contract, Ticker

from .answers import answered
from .contracts import UnknownTicker
from .spot import NOT_SUBSCRIBED
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# The most often a client is sent the quote: ticks come many a second
SEND_EVERY_SECONDS = 1.0


def _price(value: float | None) -> float | None:
    return value if value is not None and value == value and 0 < value < 1e300 else None


class _Watch:
    """What one client watches."""

    def __init__(self, symbol: str, con_id: int | None, contract: Contract, ticker: Ticker):
        self.symbol = symbol
        self.con_id = con_id
        self.contract = contract
        self.ticker = ticker
        self.refused = False
        self.message: dict | None = None
        self.last_sent: datetime | None = None
        self.pending: asyncio.Task | None = None
        self.handler: Callable[[Ticker], None] | None = None


class EntryQuotes:
    """One watched instrument per client; a new watch replaces the old."""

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
        subscriptions.ib.errorEvent += self._on_error

    async def watch(self, listener: Listener, symbol: str, con_id: int | None = None):
        """Send listener the quote of symbol (the option con_id, if given)
        now and on each change."""
        self.unwatch(listener)
        try:
            contract = await self._contract(symbol, con_id)
        except (UnknownTicker, ConnectionError) as error:
            log.warning("Not quoting %s: %s", symbol, error)
            return
        # Another watch, or the end of the client's, may have come meanwhile
        self.unwatch(listener)
        ticker = self.subscriptions.hold_level_1(contract)
        watch = _Watch(symbol.strip().upper(), con_id, contract, ticker)
        watch.handler = lambda _t, w=watch, c=listener: self._changed(c, w)
        ticker.updateEvent += watch.handler
        self._watches[listener] = watch
        self._send(listener, watch)

    def unwatch(self, listener: Listener):
        """Stop sending to listener and let go of its line."""
        watch = self._watches.pop(listener, None)
        if watch is None:
            return
        watch.ticker.updateEvent -= watch.handler
        if watch.pending:
            watch.pending.cancel()
        self.subscriptions.release_level_1(watch.contract)

    def interrupt(self):
        """IB dropped: resend the last quote as stale, cancelling nothing."""
        self._stale = True
        for listener, watch in list(self._watches.items()):
            self._send(listener, watch)

    def reopen(self):
        """IB is back and the lines requested again: listen to the new tickers."""
        self._stale = False
        for listener, watch in list(self._watches.items()):
            watch.ticker.updateEvent -= watch.handler
            ticker = self.subscriptions.level_1_of(watch.contract)
            if ticker is not None:
                watch.ticker = ticker
                ticker.updateEvent += watch.handler
            watch.refused = False
            self._send(listener, watch)

    def stop(self):
        for listener in list(self._watches):
            self.unwatch(listener)

    async def _contract(self, symbol: str, con_id: int | None) -> Contract:
        contracts = self.subscriptions.contracts
        if con_id is None:
            return await contracts.underlying(symbol)
        [contract] = await answered(
            contracts.ib.qualifyContractsAsync(Contract(conId=con_id, exchange="SMART")),
            f"which contract {con_id} is",
        )
        if contract is None:
            raise UnknownTicker(f"contract {con_id} is not one IB recognises")
        return contract

    def _build(self, watch: _Watch) -> dict:
        ticker = watch.ticker
        bid, ask, last = _price(ticker.bid), _price(ticker.ask), _price(ticker.last)
        mid = round((bid + ask) / 2, 4) if bid is not None and ask is not None else None
        return {
            "type": "entry_quote",
            "symbol": watch.symbol,
            "con_id": watch.con_id,
            "bid": bid,
            "ask": ask,
            "last": last,
            "mid": mid,
            "subscribed": not watch.refused,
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

    def _on_error(self, req_id: int, code: int, message: str, contract: Contract | None):
        """IB refused the instrument's market data: its prices stay empty."""
        if code not in NOT_SUBSCRIBED or contract is None:
            return
        for listener, watch in list(self._watches.items()):
            held = watch.contract
            if held is contract or (held.conId and held.conId == contract.conId):
                watch.refused = True
                self._send(listener, watch)
