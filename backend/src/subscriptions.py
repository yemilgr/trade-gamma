"""What each WebSocket client is subscribed to, and the IB streams behind it."""

import asyncio
import logging
import sqlite3
import time
from collections.abc import Awaitable, Callable, Iterable, Sequence
from datetime import UTC, datetime
from typing import NamedTuple

from ib_async import IB, Contract, Ticker

from .book import BookStream
from .candles import CandleCache, CandleStream, Interval
from .config import Config
from .contracts import INDICES, Contracts, UnknownTicker
from .futures import is_continuous, ticker_of
from .level1 import Level1Lines, line_key
from .liquidity import TradesStream
from .liquidity_status import Status, liquidity_message
from .models import ET
from .spot import SpotStream
from .store import Store
from .streams import Listener, Stream


log = logging.getLogger(__name__)

# IB sends the candle in progress every few seconds: this long without one,
# while the price moves, is a subscription that died. Checked this often
CANDLE_SILENCE = 30.0
CANDLE_CHECK = 10.0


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
    """Each client is subscribed to a few tickers, each at one or more
    candle intervals. Clients on the same ticker share its spot line, and
    those also on the same interval share its candle stream; each is
    cancelled once its last client leaves. The candles that close on a stream go to the candles
    cache. A stock or ETF's trades are also asked for, and shared the same
    way, while the market is open."""

    def __init__(
        self,
        ib: IB,
        contracts: Contracts,
        candle_cache: CandleCache,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        store: Store | None = None,
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        liq_watchlist: Sequence[str] = (),
        depth_rows: int = 50,
        sample_seconds: float = 2.0,
    ):
        self.ib = ib
        self._depth_rows = depth_rows
        self._sample_seconds = sample_seconds
        self._liq_watchlist = self._stocks_of(liq_watchlist)
        # The tickers whose liquidity the user loaded (spec 26)
        self._liq_loaded: dict[str, None] = {}
        # Those whose stream the watchlist holds open just now, and the tasks
        # opening them
        self._watched: set[str] = set()
        self._opening: set[asyncio.Task] = set()
        self._store = store
        # The last write of trade groups: each waits for it, so they're
        # recorded in order
        self._writing: asyncio.Task | None = None
        self._now = now
        self._sleep = sleep
        # When each ticker's trades were last requested, for IB's 15 s gap
        self._trade_requests: dict[str, datetime] = {}
        self.contracts = contracts
        self.candle_cache = candle_cache
        self._level_1 = Level1Lines(ib)
        # Others that hold a continuous future's line, and move it at a roll
        self.roll_followers: list[Callable[[], Awaitable]] = []
        # Each client's subscriptions, in the order asked for
        self._subscribed: dict[Listener, dict[Subscription, None]] = {}
        self._spots: dict[str, SpotStream] = {}
        self._candles: dict[Subscription, CandleStream] = {}
        # A contract's price by its conId, and each client's contracts (spec 31)
        self._contract_spots: dict[int, SpotStream] = {}
        self._contract_subscribed: dict[Listener, dict[int, None]] = {}
        self._trades: dict[str, TradesStream] = {}
        self._books: dict[str, BookStream] = {}
        # Whether the market is open: the trades are asked for only then
        self.market_open = False
        # What clients asked for while IB was down, to subscribe them to
        # once it's back
        self._pending: dict[Listener, tuple[list[Subscription], list[int]]] = {}
        # Called with a ticker each time its last client leaves
        self.on_inactive: list[Callable[[str], None]] = []
        # Called when IB is back and the Level 1 lines have been requested again
        self.on_reopen: list[Callable[[], None]] = []

    def candles_of(self, symbol: str, interval: Interval) -> list[dict]:
        """The candles a ticker's open stream holds; none without one."""
        stream = self._candles.get(Subscription(symbol, interval))
        return stream.candles() if stream else []

    async def subscribe(
        self,
        client: Listener,
        subscriptions: Iterable[tuple[str, Interval]],
        contracts: Iterable[int] = (),
    ):
        """Subscribe client to each (ticker, interval) of subscriptions,
        instead of whatever it was subscribed to: an empty one leaves it
        subscribed to nothing. A ticker IB doesn't recognise (or doesn't
        answer for) is left out, with a WARNING, and the rest subscribed.
        Raises ConnectionError while IB is down: they're subscribed once IB
        is back, as by resubscribe. Each con_id of contracts (spec 31) is a
        contract subscribed to by its price alone, on its Level 1 line,
        shared like a ticker's spot; one IB doesn't recognise is left out
        the same way."""
        wanted = list(dict.fromkeys(Subscription(*s) for s in subscriptions))
        con_ids = list(dict.fromkeys(contracts))
        found: dict[Subscription, Contract] = {}
        found_by_id: dict[int, Contract] = {}
        if self.ib.isConnected():
            self._pending.pop(client, None)
            # Each lookup at once: one IB is slow to answer doesn't hold the
            # rest back
            symbols = list(dict.fromkeys(symbol for symbol, _ in wanted))
            looked_up = await asyncio.gather(
                *(self.contracts.underlying(symbol, future=True) for symbol in symbols),
                *(self.contracts.by_con_id(con_id) for con_id in con_ids),
                return_exceptions=True,
            )
            by_symbol: dict[str, Contract] = {}
            for name, result in zip([*symbols, *con_ids], looked_up, strict=True):
                if isinstance(result, (UnknownTicker, ConnectionError)):
                    what = f"contract {name}" if isinstance(name, int) else name
                    log.warning("Not subscribing to %s: %s", what, result)
                elif isinstance(result, BaseException):
                    raise result
                elif isinstance(name, int):
                    found_by_id[name] = result
                else:
                    by_symbol[name] = result
            for symbol, interval in wanted:
                if symbol in by_symbol:
                    found[Subscription(ticker_of(by_symbol[symbol]), interval)] = by_symbol[symbol]
        # IB may have dropped while the tickers were looked up
        if not self.ib.isConnected():
            self._pending[client] = (wanted, con_ids)
            raise ConnectionError("IB is disconnected")
        self._set_subscriptions(client, found)
        self._set_contracts(client, found_by_id)

    def _set_contracts(self, client: Listener, contracts: dict[int, Contract]):
        """Make the contracts client is subscribed to those of contracts,
        joining the lines of the new ones before leaving those of what's
        gone."""
        old = self._contract_subscribed.pop(client, {})
        if contracts:
            self._contract_subscribed[client] = dict.fromkeys(contracts)
        for con_id, contract in contracts.items():
            if con_id not in old:
                _join(
                    self._contract_spots,
                    con_id,
                    client,
                    lambda: SpotStream(self._level_1, contract, con_id),
                )
        for con_id in old:
            if con_id not in contracts:
                _leave(self._contract_spots, con_id, client)

    def _set_subscriptions(self, client: Listener, contracts: dict[Subscription, Contract]):
        """Make client's subscriptions those of contracts (each with its
        ticker's contract): it joins the streams of what's new before
        leaving those of what's gone, so one it stays on (a ticker's spot,
        when only an interval changes) stays open. It's on each ticker's
        spot, trades and book once, whatever its intervals."""
        old = self._subscribed.pop(client, {})
        if contracts:
            self._subscribed[client] = dict.fromkeys(contracts)
        old_symbols = {s.symbol for s in old}
        new_symbols = {s.symbol for s in contracts}
        joined: set[str] = set()
        for subscription, contract in contracts.items():
            symbol = subscription.symbol
            if symbol not in old_symbols and symbol not in joined:
                joined.add(symbol)
                self._join_ticker(client, contract)
            if subscription not in old:
                _join(
                    self._candles,
                    subscription,
                    client,
                    lambda: CandleStream(
                        self.ib, contract, subscription.interval, self.candle_cache
                    ),
                )
        for subscription in old:
            if subscription not in contracts:
                _leave(self._candles, subscription, client)
        for symbol in dict.fromkeys(s.symbol for s in old):
            if symbol not in new_symbols:
                self._leave_ticker(symbol, client)

    def _join_ticker(self, client: Listener, contract: Contract):
        """Add client to the ticker's spot stream and, a stock or ETF's,
        its trades and book, if its liquidity is loaded or recorded (spec 26)."""
        symbol = ticker_of(contract)
        _join(self._spots, symbol, client, lambda: SpotStream(self._level_1, contract))
        if contract.secType == "STK" and self._liquidity_wanted(symbol):
            _join(self._books, symbol, client, lambda: self._open_book(contract))
            _join(self._trades, symbol, client, lambda: self._open_trades(contract))
        else:
            # An index has no trades taken, nor does a ticker not loaded
            client(liquidity_message(symbol, "off"))

    def _liquidity_wanted(self, symbol: str) -> bool:
        return symbol in self._liq_watchlist or symbol in self._liq_loaded

    def _clients_of(self, symbol: str) -> list[Listener]:
        return [
            client
            for client, subscriptions in self._subscribed.items()
            if any(s.symbol == symbol for s in subscriptions)
        ]

    def load_liquidity(self, symbol: str, on: bool):
        """The user loaded (or let go of) symbol's liquidity: its trades and
        book are taken like a watchlist ticker's, with no client needed and
        recorded, from now if the market is open, else from its open; its
        clients, if any, join them. Let go of, they close, unless the ticker
        is in the liquidity watchlist, and its clients are told it's off."""
        if on:
            self._liq_loaded[symbol] = None
            if self.market_open:
                self._watch_liquidity()
            else:
                self._join_clients(symbol)
            return
        self._liq_loaded.pop(symbol, None)
        if symbol not in self._liq_watchlist:
            self._close_liquidity(symbol)

    def _join_clients(self, symbol: str):
        """Put symbol's clients on its trades and book, opening them."""
        contract = self._contract_of(symbol)
        if contract is None or contract.secType != "STK":
            return
        for client in self._clients_of(symbol):
            _join(self._books, symbol, client, lambda: self._open_book(contract))
            _join(self._trades, symbol, client, lambda: self._open_trades(contract))

    def _contract_of(self, symbol: str) -> Contract | None:
        spot = self._spots.get(symbol)
        return spot.contract if spot is not None else None

    def _close_liquidity(self, symbol: str):
        """Close symbol's trades and book, with their clients, and tell
        them it's off."""
        self._watched.discard(symbol)
        for streams in (self._trades, self._books):
            stream = streams.pop(symbol, None)
            if stream is not None:
                stream.stop()
        self.send(symbol, liquidity_message(symbol, "off"))

    def interrupt(self):
        """IB dropped: the trades' groups are closed, and what they and the
        books waited for is given up."""
        for stream in [*self._trades.values(), *self._books.values()]:
            stream.interrupt()

    async def resubscribe(self):
        """IB is back: request again every line and subscription its
        previous connection held, and subscribe the clients that asked for
        a ticker while it was down."""
        self._level_1.reopen()
        for listener in self.on_reopen:
            listener()
        for stream in [
            *self._spots.values(),
            *self._contract_spots.values(),
            *self._candles.values(),
            *self._trades.values(),
            *self._books.values(),
        ]:
            stream.reopen()
        pending, self._pending = self._pending, {}
        for client, (subscriptions, con_ids) in pending.items():
            try:
                await self.subscribe(client, subscriptions, con_ids)
            except ConnectionError as error:
                log.warning(
                    "Not subscribing to %s, contracts %s: %s", subscriptions, con_ids, error
                )
        if self.market_open:
            self._watch_liquidity()

    def on_market(self, market: str):
        """The market opened or closed: ask for the trades of the tickers
        watched (the liquidity watchlist's too), or cancel them all."""
        self.market_open = market == "open"
        for stream in [*self._trades.values(), *self._books.values()]:
            if self.market_open:
                stream.start()
            else:
                stream.stop()
        if self.market_open:
            self._watch_liquidity()
            return
        self._watched.clear()
        for streams in (self._trades, self._books):
            for symbol in [s for s, stream in streams.items() if not stream.listeners]:
                del streams[symbol]

    @staticmethod
    def _stocks_of(liq_watchlist: Sequence[str]) -> tuple[str, ...]:
        """The tickers whose trades are taken while the market is open, with
        no client needed: the watchlist but for indices, which are warned of."""
        for symbol in liq_watchlist:
            if symbol in INDICES:
                log.warning("Ignoring %s in the liquidity watchlist: it's an index", symbol)
        return tuple(s for s in liq_watchlist if s not in INDICES)

    @property
    def liq_watchlist(self) -> tuple[str, ...]:
        return self._liq_watchlist

    def apply(self, config: Config):
        """Open the streams of config's tickers, with its depth rows and
        sampling, from the next market open or resubscribe; those already
        open keep what they were opened with."""
        self._liq_watchlist = self._stocks_of(config.liq_watchlist)
        self._depth_rows = config.liq_depth_rows
        self._sample_seconds = config.liq_sample_seconds

    def revive_stalled_candles(
        self, now: float, silence: float = CANDLE_SILENCE
    ) -> list[Subscription]:
        """With the market open, request again each candle subscription that
        IB stopped answering while its ticker's price goes on: more than
        silence seconds (time.monotonic) since its last bar, and the spot
        has changed since. One that died asleep or unseen doesn't come back
        on its own. Returns the ones requested again."""
        if not self.market_open:
            return []
        revived = []
        for subscription, stream in self._candles.items():
            spot = self._spots.get(subscription[0])
            if spot is None or now - stream.heard < silence or spot.heard <= stream.heard:
                continue
            log.warning(
                "No %s candles of %s for %.0f s, with the price moving: requesting them again",
                subscription[1],
                subscription[0],
                now - stream.heard,
            )
            stream.restart()
            revived.append(subscription)
        return revived

    async def watch_candles(self):
        """Every few seconds, revive the candle subscriptions that went
        quiet, and move those of a continuous future that rolled to its new
        month; runs until cancelled."""
        while True:
            await asyncio.sleep(CANDLE_CHECK)
            if not getattr(self.ib, "upstream_available", True):
                continue
            self.revive_stalled_candles(time.monotonic())
            try:
                await self.follow_rolls()
            except (UnknownTicker, ConnectionError) as error:
                log.warning("Not following the rolls of the futures: %s", error)
            for follow in self.roll_followers:
                try:
                    await follow()
                except (UnknownTicker, ConnectionError) as error:
                    log.warning("Not following the rolls of the futures: %s", error)

    async def follow_rolls(self) -> list[str]:
        """Put the streams of each continuous future whose front month
        changed (it rolls as a session begins, ADR 0031) on its new month:
        its candles and its price, with their listeners. Returns the tickers
        moved."""
        moved = []
        symbols = {s for s in (*self._spots, *(sub.symbol for sub in self._candles)) if is_continuous(s)}
        for symbol in sorted(symbols):
            front = (await self.contracts.future(symbol)).contract
            spot = self._spots.get(symbol)
            if spot is not None and spot.contract.conId != front.conId:
                listeners = set(spot.listeners)
                spot.close()
                self._spots[symbol] = new = SpotStream(self._level_1, front)
                new.listeners = listeners
                moved.append(symbol)
            for subscription, stream in list(self._candles.items()):
                if subscription.symbol == symbol and stream.contract.conId != front.conId:
                    listeners = set(stream.listeners)
                    stream.close()
                    self._candles[subscription] = fresh = CandleStream(
                        self.ib, front, subscription.interval, self.candle_cache
                    )
                    fresh.listeners = listeners
        return moved

    def reopen_candles(self):
        """After the pre-market setting changed: every candle stream asks IB
        again, now with or without extended hours (its listeners stay)."""
        for stream in self._candles.values():
            stream.restart()

    def refresh_liquidity(self, changed: set[str]):
        """After apply, for what changed: new depth rows or sampling reopen
        each book with them (its clients stay), and a new watchlist closes
        the streams of tickers it dropped that have no client and opens
        those of the new ones, with the market open."""
        if "liq_watchlist" in changed:
            wanted = set(self._liq_watchlist) | set(self._liq_loaded)
            for symbol in list(set(self._trades) | set(self._books)):
                if symbol not in wanted:
                    self._close_liquidity(symbol)
        if {"liq_depth_rows", "liq_sample_seconds"} & changed:
            for symbol, old in list(self._books.items()):
                listeners = set(old.listeners)
                old.stop()
                self._books[symbol] = new = self._open_book(old.contract)
                new.listeners = listeners
        if "liq_watchlist" in changed and self.market_open:
            self._watch_liquidity()

    def _watch_liquidity(self):
        """Open, in the background, the stream of each watchlist or loaded
        ticker that has none."""
        for symbol in dict.fromkeys([*self._liq_watchlist, *self._liq_loaded]):
            if symbol in self._watched:
                continue
            task = asyncio.create_task(self._open_watched(symbol))
            self._opening.add(task)
            task.add_done_callback(self._opening.discard)

    async def _open_watched(self, symbol: str):
        try:
            contract = await self.contracts.underlying(symbol)
        except (UnknownTicker, ConnectionError) as error:
            log.warning("Not taking the trades of %s: %s", symbol, error)
            return
        # The market may have closed meanwhile
        if not self.market_open or contract.secType != "STK" or symbol in self._watched:
            return
        self._watched.add(symbol)
        if symbol not in self._trades:
            self._trades[symbol] = self._open_trades(contract)
        if symbol not in self._books:
            self._books[symbol] = self._open_book(contract)
        # Clients that were there before it was wanted
        for client in self._clients_of(symbol):
            self._trades[symbol].add(client)
            self._books[symbol].add(client)

    def _open_trades(self, contract: Contract) -> TradesStream:
        stream = TradesStream(
            self.ib,
            self._level_1,
            contract,
            self._now,
            self._record_trades,
            self._sleep,
            self._trade_requests,
            lambda: self._book_status(contract.symbol),
        )
        if self.market_open:
            stream.start()
        return stream

    def _open_book(self, contract: Contract) -> BookStream:
        stream = BookStream(
            self.ib,
            contract,
            self._depth_rows,
            self._sample_seconds,
            self._now,
            self._record_sample,
            self._sleep,
            lambda: self._trade_status(contract.symbol),
        )
        if self.market_open:
            stream.start()
        return stream

    def _book_status(self, symbol: str) -> Status:
        stream = self._books.get(symbol)
        return stream.status if stream is not None else "off"

    def _trade_status(self, symbol: str) -> Status:
        stream = self._trades.get(symbol)
        return stream.status if stream is not None else "off"

    def _record_trades(self, symbol: str, groups: list[dict]):
        """Record the groups of trades that closed, by session, in the
        store (if any), in the background and in order."""
        if self._store is None:
            return
        previous = self._writing
        self._writing = asyncio.create_task(self._write_trades(previous, symbol, groups))

    def _record_sample(self, symbol: str, sample: dict):
        """Record a sample of the book, in the background and in order."""
        if self._store is None:
            return
        previous = self._writing
        self._writing = asyncio.create_task(self._write_sample(previous, symbol, sample))

    async def _write_sample(self, previous: asyncio.Task | None, symbol: str, sample: dict):
        assert self._store is not None
        if previous is not None:
            await asyncio.wait({previous})
        day = datetime.fromtimestamp(sample["time"], ET).date()
        try:
            await self._store.save_book_samples(symbol, day, [sample])
        except (OSError, sqlite3.Error) as error:
            log.warning("Not recording the book of %s: %s", symbol, error)

    async def _write_trades(self, previous: asyncio.Task | None, symbol: str, groups: list[dict]):
        assert self._store is not None
        if previous is not None:
            await asyncio.wait({previous})
        by_session: dict = {}
        for group in groups:
            day = datetime.fromtimestamp(group["time"], ET).date()
            by_session.setdefault(day, []).append(group)
        try:
            for day, found in by_session.items():
                await self._store.save_trade_groups(symbol, day, found)
        except (OSError, sqlite3.Error) as error:
            log.warning("Not recording the trades of %s: %s", symbol, error)

    @property
    def lines(self) -> Level1Lines:
        """The one owner of the market data lines, for whoever else opens
        some (the GEX's batches, an order's quotes)."""
        return self._level_1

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

    def level_1_of(self, contract: Contract) -> Ticker | None:
        """The ticker of contract's open Level 1 line (an option's too)."""
        return self._level_1.ticker(line_key(contract))

    def active(self) -> list[str]:
        """The tickers at least one client is subscribed to."""
        return list(self._spots)

    def send(self, symbol: str, message: dict):
        """Send message to each client subscribed to symbol, once however
        many intervals it has it at."""
        for client, subscriptions in list(self._subscribed.items()):
            if any(s.symbol == symbol for s in subscriptions):
                client(message)

    def unsubscribe(self, client: Listener):
        """Subscribe client to nothing."""
        self._pending.pop(client, None)
        self._set_subscriptions(client, {})
        self._set_contracts(client, {})

    def _leave_ticker(self, symbol: str, client: Listener):
        """Take client off symbol's spot stream, the ticker's last client
        possibly."""
        if symbol in self._trades:
            if symbol in self._watched:
                self._trades[symbol].remove(client)
            else:
                _leave(self._trades, symbol, client)
        if symbol in self._books:
            if symbol in self._watched:
                self._books[symbol].remove(client)
            else:
                _leave(self._books, symbol, client)
        _leave(self._spots, symbol, client)
        if symbol not in self._spots:
            for listener in list(self.on_inactive):
                listener(symbol)
