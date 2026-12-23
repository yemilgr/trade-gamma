"""The closed candles the Managed Trails work from (spec 74, ticket 04). A
ticker's are its history (`CandleCache.candles`) and then what its candle
stream keeps up to date, which the trails are one more listener of. A
contract has no stream: its history is asked for again as each candle closes."""

import asyncio
import logging
import sqlite3
from bisect import bisect_left
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from .candles import INTERVALS, CandleCache, Interval, NoCandles, candle_end
from .contracts import UnknownTicker
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# After its end, how long a candle may still be getting its last trades: it
# counts sooner only with a newer one behind it
SETTLE = timedelta(seconds=5)
# Between two tries at a history IB didn't give
RETRY = timedelta(seconds=30)


class Key(NamedTuple):
    """Whose candles: a ticker's (its symbol) or a contract's (its conId)."""

    of: str | int
    interval: Interval


class CandlesUnavailable(Exception):
    """The candles can't be had."""


class TrailCandles:
    def __init__(
        self,
        subscriptions: Subscriptions,
        cache: CandleCache,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ):
        self.subscriptions = subscriptions
        self.cache = cache
        self.now = now
        # The candles closed when each history was read, and as they are now
        self._history: dict[Key, list[dict]] = {}
        self._closed: dict[Key, list[dict]] = {}
        # When each history is to be read again: a contract's next candle close
        self._due: dict[Key, datetime] = {}
        self._loading: dict[Key, asyncio.Task] = {}
        self._subscribed: list[tuple[str, Interval]] = []
        self._subscribing: asyncio.Task | None = None

    def closed(self, key: Key) -> list[dict]:
        """The closed candles, oldest first; none until they have been read."""
        return self._closed.get(key, [])

    async def load(self, key: Key) -> list[dict]:
        """Read the history now and give the closed candles. Raises
        `CandlesUnavailable`."""
        try:
            await self._read(key)
        except (ConnectionError, NoCandles, UnknownTicker, OSError, sqlite3.Error) as error:
            raise CandlesUnavailable(str(error)) from error
        self._merge(key)
        return self.closed(key)

    def want(self, keys: set[Key]):
        """The candles the trails work from now: kept up to date until the next
        call, and those of any other dropped."""
        now = self.now()
        for key in [k for k in (*self._history, *self._due) if k not in keys]:
            self._history.pop(key, None)
            self._closed.pop(key, None)
            self._due.pop(key, None)
        streams = sorted((k.of, k.interval) for k in keys if isinstance(k.of, str))
        busy = self._subscribing is not None and not self._subscribing.done()
        if streams != self._subscribed and not busy:
            self._subscribing = asyncio.create_task(self._subscribe(streams))
        for key in keys:
            due = self._due.get(key)
            stale = key not in self._history or (isinstance(key.of, int) and due and now >= due)
            if stale and key not in self._loading and (due is None or now >= due):
                task = self._loading[key] = asyncio.create_task(self._refresh(key))
                task.add_done_callback(lambda _, key=key: self._loading.pop(key, None))
            self._merge(key)

    def reload(self):
        """IB was gone: every history is to be read again."""
        self._history.clear()
        self._due.clear()

    async def stop(self):
        tasks = [*self._loading.values(), *([self._subscribing] if self._subscribing else [])]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self._subscribe([])

    # --- Reading ----------------------------------------------------------------

    async def _subscribe(self, streams: list[tuple[str, Interval]]):
        if not streams and not self._subscribed:
            return
        self._subscribed = streams
        try:
            await self.subscriptions.subscribe(self._listen, streams)
        except ConnectionError:
            # Subscribed once IB is back
            pass

    def _listen(self, message: dict):
        """The streams are read where they keep their candles."""

    async def _refresh(self, key: Key):
        try:
            await self._read(key)
        except (ConnectionError, NoCandles, UnknownTicker, OSError, sqlite3.Error) as error:
            log.warning("No %s candles of %s for its trail: %s", key.interval, key.of, error)
            self._due[key] = self.now() + RETRY
            return
        self._merge(key)

    async def _read(self, key: Key):
        now = self.now()
        if isinstance(key.of, str):
            found = await self.cache.candles(key.of, key.interval)
        else:
            # Not what was kept from before the candle that has just closed
            due = self._due.get(key)
            found, _ = await self.cache.contract_candles(
                key.of, key.interval, since=due if due and due <= now else None
            )
        self._history[key] = [c for c in found if _end(c, key.interval) <= now]
        length = INTERVALS[key.interval].length
        end = candle_end(now, key.interval)
        if isinstance(key.of, int):
            self._due[key] = (end if end > now else now + length) + SETTLE
        else:
            self._due.pop(key, None)

    def _merge(self, key: Key):
        history = self._history.get(key)
        # Never worked out from the stream's alone: what was known stays
        if history is None:
            return
        live = []
        if isinstance(key.of, str):
            live = self.subscriptions.candles_of(key.of, key.interval)
        if live and _end(live[-1], key.interval) + SETTLE > self.now():
            live, cut = live[:-1], live[-1]["time"]
        else:
            cut = None
        first = live[0]["time"] if live else cut
        if first is not None:
            history = history[: bisect_left(history, first, key=lambda c: c["time"])]
        self._closed[key] = history + live


def _end(candle: dict, interval: Interval) -> datetime:
    return candle_end(datetime.fromtimestamp(candle["time"], UTC), interval)
