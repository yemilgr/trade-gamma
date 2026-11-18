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
from datetime import date, datetime
from typing import NamedTuple

from ib_async import Contract, Ticker

from .answers import answered
from .candles import CLOSE, OPEN, Interval, _session_bars
from .contracts import Contracts, UnknownTicker
from .models import ET
from .refused import Refused
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# The tickers whose charts offer them
SYMBOLS = ("SPY", "QQQ")
# The most sessions of history a chart asks for: its candles' own
MAX_SESSIONS = 20


class Internal(NamedTuple):
    """Where IB lists an internal."""

    symbol: str


INTERNALS: dict[str, Internal] = {
    "tick": Internal("TICK-NYSE"),
    "trin": Internal("TRIN-NYSE"),
}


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

    def __init__(self, ib, contracts: Contracts):
        self.ib = ib
        self.contracts = contracts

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
        daily interval (no daily line of an intraday measure)."""
        listed = _check(symbol, internal)
        if interval == "1d":
            raise Refused("The market internals are not drawn on the daily interval")
        contract = await self.contracts.internal(listed.symbol)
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
        for listener in list(self._watches):
            self.unwatch(listener)

    def _changed(self, listener: Listener, internal: str, ticker: Ticker):
        at = self.now()
        if not _finite(ticker.last) or not _in_session(at):
            return
        listener(
            {
                "type": "internal",
                "id": internal,
                "value": float(ticker.last),
                "time": int(at.timestamp()),
            }
        )
