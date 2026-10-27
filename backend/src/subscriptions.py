"""What each WebSocket client is subscribed to, and the IB streams behind it."""

import logging
from collections.abc import Callable
from typing import NamedTuple

from ib_async import IB, Contract, Ticker

from .candles import CandleCache, CandleStream, Interval
from .contracts import Contracts, UnknownTicker
from .level1 import Level1Lines
from .spot import SpotStream
from .streams import Listener, Stream


log = logging.getLogger(__name__)


class Subscription(NamedTuple):
    symbol: str
    interval: Interval


def _join[K, S: Stream](
    streams: dict[K, S], key: K, client: Listener, open_stream: Callable[[], S]
):
    """Add client to the stream at key, opening it if there is none."""
    if key not in streams:
        streams[key] = open_stream()
    streams[key].add(client)


def _leave[K](streams: dict[K, Stream], key: K, client: Listener):
    """Take client off the stream at key, closing it if it was the last."""
    stream = streams[key]
    stream.remove(client)
    if not stream.listeners:
        stream.close()
        del streams[key]


class Subscriptions:
    """Each client is subscribed to one ticker at one candle interval.
    Clients on the same ticker share its spot line, and those also on the
    same interval share its candle stream; each is cancelled once its last
    client leaves. The candles that close on a stream go to the candles
    cache."""

    def __init__(self, ib: IB, contracts: Contracts, candle_cache: CandleCache):
        self.ib = ib
        self.contracts = contracts
        self.candle_cache = candle_cache
        self._level_1 = Level1Lines(ib)
        self._subscribed: dict[Listener, Subscription] = {}
        self._spots: dict[str, SpotStream] = {}
        self._candles: dict[Subscription, CandleStream] = {}
        # What clients asked for while IB was down, to subscribe them to
        # once it's back
        self._pending: dict[Listener, Subscription] = {}
        # Called with a ticker each time its last client leaves
        self.on_inactive: list[Callable[[str], None]] = []

    async def subscribe(self, client: Listener, symbol: str, interval: Interval):
        """Subscribe client to symbol at interval, instead of whatever it
        was subscribed to. Raises UnknownTicker, leaving it subscribed to
        nothing, if IB doesn't recognise symbol, and ConnectionError while
        IB is down: it's subscribed once IB is back, as by resubscribe."""
        if not self.ib.isConnected():
            self._pending[client] = Subscription(symbol, interval)
            raise ConnectionError("IB is disconnected")
        self._pending.pop(client, None)
        try:
            contract = await self.contracts.underlying(symbol)
        except UnknownTicker:
            self.unsubscribe(client)
            raise
        new = Subscription(contract.symbol, interval)
        old = self._subscribed.get(client)
        if new == old:
            return
        self._subscribed[client] = new
        # Join the new streams before leaving the old: one the client
        # stays on (the spot, when only the interval changes) stays open
        if old is None or old.symbol != new.symbol:
            _join(self._spots, new.symbol, client, lambda: SpotStream(self._level_1, contract))
            if old is not None:
                self._leave_ticker(old.symbol, client)
        _join(
            self._candles,
            new,
            client,
            lambda: CandleStream(self.ib, contract, interval, self.candle_cache),
        )
        if old is not None:
            _leave(self._candles, old, client)

    async def resubscribe(self):
        """IB is back: request again every line and subscription its
        previous connection held, and subscribe the clients that asked for
        a ticker while it was down."""
        self._level_1.reopen()
        for stream in [*self._spots.values(), *self._candles.values()]:
            stream.reopen()
        pending, self._pending = self._pending, {}
        for client, (symbol, interval) in pending.items():
            try:
                await self.subscribe(client, symbol, interval)
            except (UnknownTicker, ConnectionError) as error:
                log.warning("Not subscribing to %s: %s", symbol, error)

    def hold_level_1(self, contract: Contract) -> Ticker:
        """Keep contract's Level 1 line open, whatever the clients do (the
        ticker's bid/ask, among others), until release_level_1. It's the
        spot's line: ib_async allows one per contract. A ticker held so
        isn't active."""
        return self._level_1.hold(contract)

    def release_level_1(self, contract: Contract):
        """Let go of what hold_level_1 kept open."""
        self._level_1.release(contract)

    def level_1(self, symbol: str) -> Ticker | None:
        """The ticker of symbol's open Level 1 line, None if there is none."""
        return self._level_1.ticker(symbol)

    def active(self) -> list[str]:
        """The tickers at least one client is subscribed to."""
        return list(self._spots)

    def send(self, symbol: str, message: dict):
        """Send message to each client subscribed to symbol."""
        for client, subscription in list(self._subscribed.items()):
            if subscription.symbol == symbol:
                client(message)

    def unsubscribe(self, client: Listener):
        """Subscribe client to nothing."""
        self._pending.pop(client, None)
        old = self._subscribed.pop(client, None)
        if old is not None:
            self._leave_ticker(old.symbol, client)
            _leave(self._candles, old, client)

    def _leave_ticker(self, symbol: str, client: Listener):
        """Take client off symbol's spot stream, the ticker's last client
        possibly."""
        _leave(self._spots, symbol, client)
        if symbol not in self._spots:
            for listener in list(self.on_inactive):
                listener(symbol)
