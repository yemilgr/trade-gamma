"""The market internals (spec 43): the NYSE's TICK and TRIN, read against SPY's and
QQQ's candles. Unlike the indicators they come from IB, not from the
candles: their history is the bars of an index, their live value its Level 1
line, shared with whoever else holds it. Only for SPY and QQQ, and only in the
regular session (09:30-16:00 ET): outside it IB's values (the pre-market's -2)
mean nothing.

Each internal is one entry of INTERNALS, an index IB lists; the others (ADD,
VOLD) are meant to be added there."""

import logging
import math
from collections.abc import Callable
import asyncio
import sqlite3
from collections.abc import Awaitable
from contextlib import suppress
from datetime import UTC, date, datetime
from typing import Literal, NamedTuple

from ib_async import Contract, Ticker

from .answers import NoAnswer, answered
from .candles import CLOSE, OPEN, Interval, _session_bars
from .contracts import Contracts, UnknownTicker
from .models import ET
from .refused import Refused
from .spot import NOT_SUBSCRIBED, NotSubscribed
from .store import Store
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# The tickers whose charts offer them
SYMBOLS = ("SPY", "QQQ")
# The most sessions of history a chart asks for: its candles' own
MAX_SESSIONS = 20


class Internal(NamedTuple):
    """Where IB lists an internal, and which of its Level 1 fields is its
    value: `last` (TICK), or `bid` minus `ask` (ADD: IB sends the advancing
    issues in the bid and the declining in the ask). One of the second kind
    has no IB history: the backend records it (InternalsRecorder)."""

    symbol: str
    source: Literal["last", "bid_ask"] = "last"

    @property
    def recorded(self) -> bool:
        return self.source != "last"


INTERNALS: dict[str, Internal] = {
    "tick": Internal("TICK-NYSE"),
    "trin": Internal("TRIN-NYSE"),
    "add": Internal("AD-NYSE", "bid_ask"),
    # NYSE up volume in the bid, down volume in the ask (unchanged in bidSize), as IB documents it
    "vold": Internal("VOL-NYSE", "bid_ask"),
}

# How often the recorder samples the internals IB has no history of (s)
SAMPLE_SECONDS = 5.0


def value_of(internal: Internal, ticker: Ticker) -> float | None:
    """The internal's value in ticker's Level 1 fields, None if IB sent none yet."""
    if internal.source == "last":
        value = ticker.last
    else:
        value = ticker.bid - ticker.ask
    return float(value) if _finite(value) else None


def _refused_for_permission(code: int, message: str) -> bool:
    """Whether an IB error says the account has no subscription for the data
    asked: 354 and its kin, or 162 (the history's generic error) when it says so."""
    text = message.lower()
    return code in NOT_SUBSCRIBED or (code == 162 and ("permission" in text or "subscri" in text))


def _in_session(at: datetime) -> bool:
    local = at.astimezone(ET)
    return local.weekday() < 5 and OPEN <= local.time() < CLOSE


def _finite(value: float | None) -> bool:
    return value is not None and math.isfinite(value) and abs(value) < 1e300


def _check(symbol: str, internal: str) -> Internal:
    """The internal, if symbol may have it; Refused with the reason if not."""
    if symbol.strip().upper() not in SYMBOLS:
        raise Refused("The market internals are only for SPY and QQQ")
    if internal not in INTERNALS:
        raise Refused(f"There is no market internal {internal}")
    return INTERNALS[internal]


class Internals:
    """The history of the internals."""

    def __init__(
        self,
        ib,
        contracts: Contracts,
        store: Store | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ):
        self.ib = ib
        self.contracts = contracts
        self.store = store
        self.now = now

    async def history(
        self,
        symbol: str,
        internal: str,
        interval: Interval,
        session: date | None = None,
        sessions: int = 1,
    ) -> list[dict]:
        """The internal's value at each bar of interval, `{time, value}` with
        the bar's start in Unix seconds and its close, of the `sessions` up to
        a past session or the last one; only the regular session's. Raises
        Refused for a ticker but SPY and QQQ, an unknown internal or the
        daily interval (no daily line of an intraday measure). An internal
        IB has no history of (ADD) is the samples the backend recorded in the
        current session, as they were taken (the chart picks each candle's
        last), none for a past session."""
        listed = _check(symbol, internal)
        if interval == "1d":
            raise Refused("The market internals are not drawn on the daily interval")
        if listed.recorded:
            today = self.now().astimezone(ET).date()
            if self.store is None or (session is not None and session != today):
                return []
            return await self.store.internal_samples(internal, today)
        contract = await self.contracts.internal(listed.symbol)
        refusals: list[str] = []

        def on_error(_req_id, code, message, errored=None, *_):
            # IB's errors reach every listener: only those of this index's request count
            if (
                errored is None or getattr(errored, "symbol", None) == listed.symbol
            ) and _refused_for_permission(code, message):
                refusals.append(message)

        self.ib.errorEvent += on_error
        try:
            bars = await answered(
                _session_bars(
                    self.ib,
                    contract,
                    interval,
                    False,
                    session,
                    max(1, min(sessions, MAX_SESSIONS)),
                    rth=False,
                ),
                f"the history of {listed.symbol}",
            )
        except NoAnswer:
            raise
        except Exception as error:
            # IB may end the request with its error instead of with no bars
            if refusals:
                raise NotSubscribed(
                    f"IB has no market data subscription for {listed.symbol}: {refusals[0]}"
                ) from error
            raise
        finally:
            self.ib.errorEvent -= on_error
        if refusals and not bars:
            raise NotSubscribed(f"IB has no market data subscription for {listed.symbol}: {refusals[0]}")
        return [
            {"time": int(one.date.timestamp()), "value": float(one.close)}
            for one in bars
            if isinstance(one.date, datetime) and _in_session(one.date) and _finite(one.close)
        ]


class _Watch:
    """What one client watches: its internals' lines, each with its contract,
    ticker and the handler listening to it."""

    def __init__(self):
        self.lines: dict[str, tuple[Contract, Ticker, Callable[[Ticker], None]]] = {}


class InternalsFeed:
    """The live value of the internals a client watches: each internal's Level
    1 line (`last` is the value) is held through Subscriptions, shared with
    every other client and cancelled with the last, and each change is sent as
    an `internal` message `{id, value, time}`, only during the regular session.
    One watch per client; a new one replaces the old."""

    def __init__(self, subscriptions: Subscriptions, now: Callable[[], datetime]):
        self.subscriptions = subscriptions
        self.now = now
        self._watches: dict[Listener, _Watch] = {}
        subscriptions.on_reopen.append(self.reopen)
        subscriptions.ib.errorEvent += self._on_error

    async def watch(self, listener: Listener, symbol: str, ids: list[str]):
        """Send listener the value of each of ids (an internal's id) as it
        changes. Nothing for a ticker but SPY and QQQ, or an unknown id."""
        if symbol.strip().upper() not in SYMBOLS:
            log.warning("Not streaming the internals of %s: only SPY and QQQ have them", symbol)
            self.unwatch(listener)
            return
        wanted = [one for one in dict.fromkeys(ids) if one in INTERNALS]
        if not wanted:
            self.unwatch(listener)
            return
        try:
            contracts = [
                (one, await self.subscriptions.contracts.internal(INTERNALS[one].symbol))
                for one in wanted
            ]
        except (UnknownTicker, ConnectionError) as error:
            log.warning("Not streaming the internals %s: %s", wanted, error)
            self.unwatch(listener)
            return
        # The new lines are held before the old are let go, so one both keep isn't closed and reopened
        old = self._watches.pop(listener, None)
        watch = self._watches[listener] = _Watch()
        for one, contract in contracts:
            ticker = self.subscriptions.hold_level_1(contract)

            def handler(changed: Ticker, one: str = one):
                self._changed(listener, one, changed)

            ticker.updateEvent += handler
            watch.lines[one] = (contract, ticker, handler)
        if old:
            self._release(old)

    def unwatch(self, listener: Listener):
        """Stop sending to listener and let go of its lines."""
        watch = self._watches.pop(listener, None)
        if watch is not None:
            self._release(watch)

    def _release(self, watch: _Watch):
        for contract, ticker, handler in watch.lines.values():
            ticker.updateEvent -= handler
            self.subscriptions.release_level_1(contract)

    def reopen(self):
        """IB is back and the lines requested again: listen to the new tickers."""
        for watch in self._watches.values():
            for one, (contract, ticker, handler) in list(watch.lines.items()):
                ticker.updateEvent -= handler
                new = self.subscriptions.level_1_of(contract)
                if new is not None:
                    new.updateEvent += handler
                    watch.lines[one] = (contract, new, handler)

    def stop(self):
        self.subscriptions.ib.errorEvent -= self._on_error
        for listener in list(self._watches):
            self.unwatch(listener)

    def _on_error(self, _req_id, code, message, contract=None, *_):
        """IB refused a line a client watches for want of a subscription: tell
        the clients watching it, `{type: 'internal', id, problem: 'permission'}`."""
        if contract is None or not _refused_for_permission(code, message):
            return
        for listener, watch in list(self._watches.items()):
            for one, (held, _ticker, _handler) in watch.lines.items():
                if held.symbol == contract.symbol:
                    listener({"type": "internal", "id": one, "problem": "permission"})

    def _changed(self, listener: Listener, internal: str, ticker: Ticker):
        at = self.now()
        value = value_of(INTERNALS[internal], ticker)
        if value is None or not _in_session(at):
            return
        listener(
            {
                "type": "internal",
                "id": internal,
                "value": value,
                "time": int(at.timestamp()),
            }
        )


class InternalsRecorder:
    """Records, every SAMPLE_SECONDS, the value of each internal IB has no
    history of (ADD) into the Store, in a background task like the book's
    samples. It records while IB is connected, the market is open, it's the
    regular session and some client has SPY or QQQ loaded (not when a switch
    is turned on); then it holds each such internal's Level 1 line, and lets
    go of it when any of that stops. Only the current session is kept. While
    IB is down nothing is recorded, so the series has a gap, never an
    interpolation. A store failure is a WARNING and the sample is lost."""

    def __init__(
        self,
        ib,
        subscriptions: Subscriptions,
        store: Store,
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        seconds: float = SAMPLE_SECONDS,
    ):
        self.ib = ib
        self.subscriptions = subscriptions
        self.store = store
        self.now = now
        self._sleep = sleep
        self.seconds = seconds
        self._task: asyncio.Task | None = None
        # The lines held, by internal id
        self._held: dict[str, Contract] = {}
        # The internals whose contract couldn't be had, so it's said once
        self._unavailable: set[str] = set()

    def start(self):
        if self._task is None:
            self._task = asyncio.create_task(self._run())

    async def stop(self):
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
        self._release()

    async def _run(self):
        while True:
            await self.record()
            await self._sleep(self.seconds)

    def _wanted(self, at: datetime) -> bool:
        return (
            self.subscriptions.market_open
            and _in_session(at)
            and any(symbol.upper() in SYMBOLS for symbol in self.subscriptions.active())
        )

    def _release(self):
        for contract in self._held.values():
            self.subscriptions.release_level_1(contract)
        self._held.clear()

    async def record(self):
        """One pass: hold or release the lines as the conditions say, and
        store a sample of each held internal that has a value now."""
        at = self.now()
        if not self._wanted(at):
            self._release()
            return
        if not self.ib.isConnected():
            return
        recorded = {one: listed for one, listed in INTERNALS.items() if listed.recorded}
        for one, listed in recorded.items():
            if one in self._held:
                continue
            try:
                contract = await self.subscriptions.contracts.internal(listed.symbol)
            except (UnknownTicker, ConnectionError) as error:
                if one not in self._unavailable:
                    self._unavailable.add(one)
                    log.warning("Not recording the internal %s: %s", one, error)
                continue
            self._unavailable.discard(one)
            self.subscriptions.hold_level_1(contract)
            self._held[one] = contract
        session = at.astimezone(ET).date()
        for one, contract in self._held.items():
            ticker = self.subscriptions.level_1_of(contract)
            value = None if ticker is None else value_of(recorded[one], ticker)
            if value is None:
                continue
            try:
                await self.store.save_internal_sample(one, session, int(at.timestamp()), value)
            except (OSError, sqlite3.Error) as error:
                log.warning("Not recording a sample of the internal %s: %s", one, error)
