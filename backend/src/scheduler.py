"""The cycle: every period, during regular hours, a snapshot of each ticker in
the watchlist and each one the user loaded (spec 26), recorded and sent to its subscribers as a
profile. Outside them, only a ticker never recorded gets one, frozen; and the
watchlist's candles cache is brought up to its last session's close."""

import asyncio
import logging
import sqlite3
from collections.abc import Awaitable, Callable, Coroutine, Sequence
from contextlib import suppress
from dataclasses import replace
from datetime import UTC, datetime
from typing import Literal

from . import gex
from .candles import WATCHLIST_INTERVALS, CandleCache
from .chain import Chain, NoSpot
from .config import Config
from .models import Snapshot
from .contracts import Contracts, NoHours, UnknownTicker
from .loaded import Loaded
from .spot import NotSubscribed
from .store import Store
from .subscriptions import Subscriptions

Market = Literal["open", "closed"]

# The underlying whose regular hours say whether the market is open: those
# of every ticker profiled (US stocks, ETFs and indices) are NYSE's
MARKET_CLOCK = "SPY"

log = logging.getLogger(__name__)


class NotLoaded(LookupError):
    """A ticker's GEX isn't loaded and nothing of it is recorded."""


class Scheduler:
    def __init__(
        self,
        chain: Chain,
        contracts: Contracts,
        subscriptions: Subscriptions,
        store: Store,
        candle_cache: CandleCache,
        watchlist: Sequence[str],
        cycle_seconds: float,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        loaded: Loaded | None = None,
    ):
        self.chain = chain
        self.loaded = loaded if loaded is not None else Loaded(lambda: list(self.watchlist))
        # The snapshots taken as a ticker is loaded
        self._loading: set[asyncio.Task] = set()
        self.contracts = contracts
        self.subscriptions = subscriptions
        self.store = store
        self.candle_cache = candle_cache
        self.watchlist = watchlist
        self.cycle_seconds = cycle_seconds
        self._now = now
        self._sleep = sleep
        self.market: Market = "closed"
        # Called with the market's new state each time it changes
        self.on_market: list[Callable[[Market], None]] = []
        self._running: asyncio.Task | None = None
        # The check of the market and cycle in progress
        self._round: asyncio.Task | None = None

    async def start(self):
        """Run cycles in the background. Returns once the market's state is
        known."""
        await self.check_market()
        self._running = asyncio.create_task(self.run())

    async def stop(self):
        """Stop running cycles."""
        for task in list(self._loading):
            task.cancel()
        if self._running:
            self._running.cancel()
            with suppress(asyncio.CancelledError):
                await self._running

    async def run(self):
        """A cycle every period, from now on; one that takes longer is
        followed at once."""
        while True:
            started = self._now()
            self._round = asyncio.create_task(self._check_and_cycle())
            try:
                await asyncio.wait({self._round})
            finally:
                # Stopped while it ran
                self._round.cancel()
            if not self._round.cancelled():
                self._round.result()
            elapsed = (self._now() - started).total_seconds()
            if elapsed < self.cycle_seconds:
                await self._sleep(self.cycle_seconds - elapsed)
            else:
                log.warning(
                    "A cycle took %.0f s, longer than its period of %g s",
                    elapsed,
                    self.cycle_seconds,
                )

    def apply(self, config: Config):
        """Record config's tickers and wait its period from the next cycle."""
        self.watchlist = config.gex_watchlist
        self.cycle_seconds = config.gex_cycle_seconds

    def restart(self):
        """Start a cycle now, with the tickers and period in force: the one
        in progress, or the wait for the next, is given up."""
        if self._running is None or self._running.done():
            return
        self._running.cancel()
        self._running = asyncio.create_task(self.run())

    def load_now(self, symbol: str):
        """symbol was just loaded: take its snapshot now instead of at the
        next cycle. With IB down the cycle does it once IB is back."""
        if not self._ib_up():
            return
        task = asyncio.create_task(self._load(symbol))
        self._loading.add(task)
        task.add_done_callback(self._loading.discard)

    async def _load(self, symbol: str):
        try:
            await self._while_loaded(symbol, self._refresh(symbol))
        except asyncio.CancelledError:
            raise
        except (UnknownTicker, NoHours, NoSpot, NotSubscribed, ConnectionError) as error:
            log.warning("No profile of %s: %s", symbol, error)
        except Exception:
            log.exception("No profile of %s", symbol)

    async def _check_and_cycle(self):
        await self.check_market()
        await self.cycle()

    def interrupt(self):
        """IB went away: give up the cycle in progress and the snapshots and
        candles it waits for, which would wait on answers that never come.
        The next cycle starts on time, and skips IB until it's back."""
        self.chain.abort()
        self.candle_cache.abort()
        if self._round:
            self._round.cancel()

    def _ib_up(self) -> bool:
        return self.contracts.ib.isConnected() and getattr(self.contracts.ib, "upstream_available", True)

    async def cycle(self):
        """A snapshot of each ticker in the watchlist or loaded, in its regular
        hours, one after another: recorded, and sent to its subscribers as a
        profile message. While IB is down, none."""
        if not self._ib_up():
            log.info("IB is disconnected: no cycle until it's back")
            return
        tickers = [*self.watchlist, *self.loaded.gex()]
        for symbol in dict.fromkeys(tickers):
            watched = symbol in self.watchlist
            # It may have been let go of while the tickers before it took their turn
            if not watched and symbol not in self.loaded.gex():
                continue
            try:
                if watched:
                    # Recorded whether or not anyone is watching
                    await self._refresh(symbol)
                else:
                    await self._while_loaded(symbol, self._refresh(symbol))
            except (UnknownTicker, NoHours, NoSpot, NotSubscribed, ConnectionError) as error:
                log.warning("No profile of %s this cycle: %s", symbol, error)
            except Exception:
                # The cycle goes on for the other tickers, and the next one
                log.exception("No profile of %s this cycle", symbol)
        # After the snapshots, so as not to hold up the profiles
        await self._update_candles()

    async def _update_candles(self):
        """Bring each watchlist ticker's candles cache, at each of its
        intervals, up to date outside its regular hours: in them, a ticker
        with clients caches its live candles, and one without is brought up
        to date at the close. One after another; the cache asks IB for
        nothing once its last session is cached."""
        now = self._now()
        for symbol in self.watchlist:
            try:
                underlying = await self.contracts.underlying(symbol)
                if await self.contracts.in_regular_hours(underlying, now):
                    continue
            except (UnknownTicker, NoHours, ConnectionError) as error:
                log.warning("No candles of %s cached this cycle: %s", symbol, error)
                continue
            except Exception:
                log.exception("No candles of %s cached this cycle", symbol)
                continue
            for interval in WATCHLIST_INTERVALS:
                try:
                    await self.candle_cache.update(symbol, interval)
                except (UnknownTicker, ConnectionError) as error:
                    log.warning(
                        "No %s candles of %s cached this cycle: %s", interval, symbol, error
                    )
                except Exception:
                    log.exception("No %s candles of %s cached this cycle", interval, symbol)

    async def check_market(self):
        """Whether the market is open now, by SPY's regular hours; as it was
        while IB can't tell."""
        if not self._ib_up():
            return
        try:
            spy = await self.contracts.underlying(MARKET_CLOCK)
            in_hours = await self.contracts.in_regular_hours(spy, self._now())
        except (UnknownTicker, NoHours, ConnectionError) as error:
            log.warning("Can't tell whether the market is open: %s", error)
            return
        except Exception:
            # Neither startup nor the cycles' task ends over it
            log.exception("Can't tell whether the market is open")
            return
        market: Market = "open" if in_hours else "closed"
        if market != self.market:
            self.market = market
            for listener in list(self.on_market):
                listener(market)

    async def _refresh(self, symbol: str):
        """Record symbol's snapshot and send its profile to its subscribers:
        in its regular hours, or outside them if its latest recording is from
        before the last close (or it has none)."""
        underlying = await self.contracts.underlying(symbol)
        in_hours = await self.contracts.in_regular_hours(underlying, self._now())
        if not in_hours and not await self._needs_close_snapshot(underlying):
            return
        snapshot = await self.record(symbol, in_hours)
        self.subscriptions.send(symbol, {"type": "profile", "profile": gex.profile(snapshot)})

    async def snapshot_now(self, symbol: str) -> Snapshot:
        """What to show of symbol now. If its GEX is loaded or recorded: a
        snapshot taken now in its regular hours; outside them its latest
        recording if it is from after the last close, else (or if there's
        none) a frozen one taken now and recorded. Otherwise its latest recording, asking IB
        for nothing, or NotLoaded. While IB is down, the latest recording or
        else ConnectionError."""
        if not self.loaded.is_loaded(symbol.strip().upper(), "gex"):
            recorded = await self.store.load(symbol.strip().upper(), "latest")
            if recorded is None:
                raise NotLoaded(f"{symbol.strip().upper()}'s GEX isn't loaded")
            return recorded
        if not self._ib_up():
            # The last one is still there to see; the rest needs IB
            recorded = await self.store.load(symbol.strip().upper(), "latest")
            if recorded is None:
                raise ConnectionError("IB is disconnected")
            return recorded
        underlying = await self.contracts.underlying(symbol)
        if await self.contracts.in_regular_hours(underlying, self._now()):
            return await self.chain.snapshot(symbol)
        recorded = await self.store.load(underlying.symbol, "latest")
        if recorded is None or await self._stale(underlying, recorded):
            return await self.record(symbol, in_hours=False)
        return recorded

    async def _stale(self, underlying, recorded: Snapshot) -> bool:
        """Whether recorded was taken before the latest close, so the close's
        own (frozen) data is still to take."""
        return recorded.ts < await self.contracts.last_close(underlying, self._now())

    async def _needs_close_snapshot(self, underlying) -> bool:
        recorded = await self.store.load(underlying.symbol, "latest")
        return recorded is None or await self._stale(underlying, recorded)

    async def record(self, symbol: str, in_hours: bool) -> Snapshot:
        """Take symbol's snapshot and record it. Outside regular hours it's
        frozen: the data at the close, whatever IB marks it."""
        snapshot = await self.chain.snapshot(symbol)
        if not in_hours:
            snapshot = replace(snapshot, data_mode="frozen")
        try:
            return replace(snapshot, id=await self.store.save(snapshot))
        except (OSError, sqlite3.Error) as error:
            # The live profile doesn't depend on the recording
            log.warning("Couldn't record %s's snapshot: %s", symbol, error)
            return snapshot

    async def _while_loaded(self, symbol: str, work: Coroutine):
        """Wait for work while symbol's GEX is loaded, cancelling it
        otherwise: a ticker IB is slow to answer for, or never does, doesn't
        hold up the cycle once the user lets go of it. A snapshot being taken
        goes on for anyone else who asked for it."""
        left = asyncio.Event()

        def on_change(changed: str, kind: str, on: bool):
            if changed == symbol and kind == "gex" and not on:
                left.set()

        self.loaded.on_change.append(on_change)
        working = asyncio.create_task(work)
        leaving = asyncio.create_task(left.wait())
        try:
            done, _ = await asyncio.wait({working, leaving}, return_when=asyncio.FIRST_COMPLETED)
        finally:
            self.loaded.on_change.remove(on_change)
            working.cancel()
            leaving.cancel()
        if working in done:
            working.result()
