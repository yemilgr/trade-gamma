"""The underlying's candles, from IB's historical bars: the history from the
candles cache, and the session's kept up to date."""

import asyncio
import logging
import sqlite3
import time as clock
from collections.abc import Callable
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal, NamedTuple

from ib_async import IB, BarData, BarDataList, Contract

from .answers import answered
from .config import Config
from .contracts import Contracts, NoHours
from .futures import is_overnight as future_overnight
from .futures import is_continuous, session_of, ticker_of
from .ib_conn import ib_end_time
from .models import ET
from .store import Store
from .streams import Stream

# IB's bar sizes of minutes and hours, but 8 hours (longer than a session), and
# a day
Interval = Literal["1m", "2m", "3m", "5m", "10m", "15m", "20m", "30m", "1h", "2h", "3h", "4h", "1d"]

log = logging.getLogger(__name__)


class _Bars(NamedTuple):
    """How IB names an interval's bars, and how long each lasts."""

    size: str
    length: timedelta


INTERVALS: dict[Interval, _Bars] = {
    "1m": _Bars("1 min", timedelta(minutes=1)),
    "2m": _Bars("2 mins", timedelta(minutes=2)),
    "3m": _Bars("3 mins", timedelta(minutes=3)),
    "5m": _Bars("5 mins", timedelta(minutes=5)),
    "10m": _Bars("10 mins", timedelta(minutes=10)),
    "15m": _Bars("15 mins", timedelta(minutes=15)),
    "20m": _Bars("20 mins", timedelta(minutes=20)),
    "30m": _Bars("30 mins", timedelta(minutes=30)),
    "1h": _Bars("1 hour", timedelta(hours=1)),
    "2h": _Bars("2 hours", timedelta(hours=2)),
    "3h": _Bars("3 hours", timedelta(hours=3)),
    "4h": _Bars("4 hours", timedelta(hours=4)),
    # A session's regular hours, from the 09:30 ET its candle is timed at
    "1d": _Bars("1 day", timedelta(hours=6, minutes=30)),
}

# The sessions (one candle each) a 1d chart loads: about a year
DAILY_HISTORY_SESSIONS = 252
PREMARKET_START = time(4)
OPEN = time(9, 30)
CLOSE = time(16)

# The intervals that have pre-market candles (spec 30): those whose bars
# divide the 9:30 open (570 minutes after midnight), so none mixes the
# pre-market with the regular hours. Not the daily, which has none
PREMARKET_INTERVALS: tuple[Interval, ...] = tuple(
    interval
    for interval, bars in INTERVALS.items()
    if interval != "1d" and timedelta(minutes=570) % bars.length == timedelta(0)
)


def premarket_allowed(interval: Interval) -> bool:
    """Whether interval has pre-market candles, setting on or not."""
    return interval in PREMARKET_INTERVALS


def is_premarket(candle: dict) -> bool:
    """Whether a candle (as candle() gives it) starts from 04:00 ET up to
    the 09:30 open: IB's overnight bars (useRTH off) aren't the pre-market."""
    return PREMARKET_START <= datetime.fromtimestamp(candle["time"], ET).time() < OPEN


def is_overnight(candle: dict) -> bool:
    """Whether a candle starts before the 04:00 pre-market."""
    return datetime.fromtimestamp(candle["time"], ET).time() < PREMARKET_START


def is_after_hours(candle: dict) -> bool:
    """Whether a candle starts at or after the 16:00 close."""
    return datetime.fromtimestamp(candle["time"], ET).time() >= CLOSE


class NoCandles(LookupError):
    """IB has no candles of a contract (it answers an error the same way)."""


class Candles(list):
    """Candles as the API serves them, and why the pre-market ones asked for
    are missing, if IB failed to give them (premarket_error)."""

    premarket_error: str | None = None

# The intervals the watchlist's candles cache is brought up to date at after
# each close: every one would be 12 requests of 20 sessions per ticker, and
# IB limits historical requests. The others are cached once looked at
WATCHLIST_INTERVALS: tuple[Interval, ...] = ("1m", "5m", "15m")


def candle(bar: BarData) -> dict:
    """A bar as the chart draws it, timed by its start in Unix seconds. Its
    volume is None where IB has none: 0 for an index, -1 if unset. A daily
    bar is dated by its day: timed at the session's open, 09:30 ET."""
    start = bar.date
    if not isinstance(start, datetime):
        start = datetime.combine(start, OPEN, ET)
    return {
        "time": int(start.timestamp()),
        "open": bar.open,
        "high": bar.high,
        "low": bar.low,
        "close": bar.close,
        "volume": bar.volume if bar.volume > 0 else None,
    }


def bar_candle(contract: Contract, bar: BarData) -> dict:
    """A bar as the chart draws it, with the session it is of if it's a
    future's."""
    found = candle(bar)
    if contract.secType == "FUT":
        found["session"] = session_of(datetime.fromtimestamp(found["time"], UTC)).isoformat()
    return found


def regular_daily(candles: list[dict]) -> list[dict]:
    """A future's daily candles from its intraday ones (spec 71): each
    session's regular hours, 9:30 to 16:00 ET, as one candle timed at the
    open and carrying its session. The overnight candles, at either end of a
    session, are left out; IB's own daily bars run to 17:00."""
    days: dict[str, list[dict]] = {}
    for found in candles:
        if not found.get("overnight"):
            days.setdefault(found["session"], []).append(found)
    daily = []
    for session, held in days.items():
        volumes = [c["volume"] for c in held if c["volume"] is not None]
        daily.append(
            {
                "time": int(datetime.combine(date.fromisoformat(session), OPEN, ET).timestamp()),
                "open": held[0]["open"],
                "high": max(c["high"] for c in held),
                "low": min(c["low"] for c in held),
                "close": held[-1]["close"],
                "volume": sum(volumes) if volumes else None,
                "session": session,
            }
        )
    return daily


# The intraday candles a future's daily ones are made of: its regular hours' edges, 9:30 and 16:00, are on
# the half hours
DAILY_SOURCE: Interval = "30m"


def _duration(interval: Interval, sessions: int) -> str:
    """IB's duration for that many sessions: "N D" counts sessions with
    intraday bars (useRTH), calendar days with daily ones, so those get the
    weekdays' calendar (enough days, over a year in years)."""
    if interval != "1d":
        return f"{sessions} D"
    days = -(-sessions * 7 // 5) + 2
    return f"{days} D" if days <= 365 else f"{-(-days // 365)} Y"


async def _session_bars(
    ib: IB,
    contract: Contract,
    interval: Interval,
    keep_up_to_date: bool,
    session: date | None = None,
    days: int = 1,
    rth: bool = True,
    what: str = "TRADES",
) -> BarDataList:
    # A future's whole electronic session, whatever the caller asks
    future = contract.secType == "FUT"
    rth = rth and not future
    # The days up to the session's close (the regular hours' last bar, early
    # on a half day too; a future's, its 17:00), or up to now
    end = ib_end_time(_close(session, future)) if session else ""
    # formatDate=2: bars dated in UTC, whatever TWS's time zone
    return await ib.reqHistoricalDataAsync(
        contract,
        endDateTime=end,
        durationStr=_duration(interval, days),
        barSizeSetting=INTERVALS[interval].size,
        whatToShow=what,
        useRTH=rth,
        formatDate=2,
        keepUpToDate=keep_up_to_date,
    )


# IB refuses a request identical to one made less than 15 s before: a cache
# brought up to now that recently is up to date
RECENT = timedelta(seconds=15)

class _Sessions(NamedTuple):
    """Sessions to ask IB for ("N D", with useRTH IB counts sessions): this
    many, up to the close of last, or up to now if last is None."""

    count: int
    last: date | None


def _close(session: date, future: bool = False) -> datetime:
    # 16:00 ET, the regular hours' close (later than a half day's); a
    # future's session ends at 17:00
    return datetime.combine(session, time(17 if future else 16), ET)


def candle_end(start: datetime, interval: Interval) -> datetime:
    """When the candle that starts at start ends. IB aligns its bars to
    multiples of the interval since midnight UTC, not to the 9:30 open (spec
    11, ticket 05): a session's first 1h candle is 9:30 to 10:00, and none
    goes past the close."""
    length = INTERVALS[interval].length
    if interval == "1d":
        return start + length
    seconds = length.total_seconds()
    end = datetime.fromtimestamp((start.timestamp() // seconds + 1) * seconds, UTC)
    return min(end, _close(start.astimezone(ET).date()))


def _weekdays(first: date, last: date) -> int:
    """How many weekdays there are from first to last, both included: the
    most sessions there can be (holidays aren't known ahead)."""
    return sum((first + timedelta(days=n)).weekday() < 5 for n in range((last - first).days + 1))


# How long a contract's candles are served again without asking IB (spec 31)
CONTRACT_CANDLES_TTL = timedelta(seconds=15)


class CandleCache:
    """The history of a ticker's candles at an interval, served from the
    candles cache, asking IB only for what's missing from it."""

    def __init__(
        self,
        ib: IB,
        store: Store,
        contracts: Contracts,
        history_sessions: int,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        premarket: bool = False,
    ):
        self.ib = ib
        self.store = store
        self.contracts = contracts
        self.history_sessions = history_sessions
        # Whether the pre-market candles are loaded too (spec 30)
        self.premarket = premarket
        self._now = now
        # The requests to IB in progress, by (ticker, interval), and (ticker,
        # interval, "pre") for the pre-market's
        self._fetching: dict[tuple[str, ...], asyncio.Task[Any]] = {}
        # What IB last said of a contract's candles (spec 31), by (con_id,
        # interval), and until when it serves: a click or an interval switch
        # again soon asks IB nothing, which paces historical requests
        self._contract_cache: dict[tuple[int, Interval], tuple[datetime, list[dict], str]] = {}

    def apply(self, config: Config):
        """Bring config's sessions of history, and its pre-market candles,
        from the next load."""
        self.history_sessions = config.candle_history_sessions
        self.premarket = config.premarket_candles

    def _with_premarket(self, interval: Interval, symbol: str = "") -> bool:
        """Whether the pre-market candles are loaded at interval: not a
        future's, whose overnight is always served as part of its session."""
        return self.premarket and premarket_allowed(interval) and not is_continuous(symbol)

    def _sessions(self, interval: Interval) -> int:
        """How many sessions of history an interval loads."""
        return DAILY_HISTORY_SESSIONS if interval == "1d" else self.history_sessions

    async def forget_cover(self):
        """Drop what the cache knows of how far it reaches, so the next load
        asks IB for the whole history again (new sessions of it)."""
        await self.store.drop_covers()

    async def candles(
        self, symbol: str, interval: Interval, session: date | None = None
    ) -> list[dict]:
        """The candles of the history up to a past session, or up to the
        last one, regular trading hours only. Raises UnknownTicker if IB
        doesn't recognise symbol. While IB is down, or if it fails to answer,
        those in the cache; ConnectionError if it has none, as whether symbol
        exists can't be told. With the pre-market setting on, and an interval
        that has it, the pre-market candles are in too, marked; if IB fails to
        give them the regular ones are served, with the reason in
        premarket_error."""
        key = symbol.strip().upper()
        if not self.ib.isConnected():
            return await self._cached(key, interval, session, "IB is disconnected")
        error = None
        try:
            contract = await self.contracts.underlying(symbol, future=True)
            session = await self._past(contract, session)
            await self._update(contract, interval, session)
            if self._with_premarket(interval, ticker_of(contract)):
                error = await self._update_premarket(contract, interval, session)
        except ConnectionError as failure:
            candles = await self._cached(key, interval, session, str(failure))
            log.warning("Candles of %s at %s from the cache: %s", key, interval, failure)
            return candles
        candles = Candles(
            await self.store.candles(
                ticker_of(contract),
                interval,
                self._sessions(interval),
                session,
                premarket=self._with_premarket(interval, ticker_of(contract)),
            )
        )
        candles.premarket_error = error
        self.mark(ticker_of(contract), interval, candles)
        return candles

    async def daily(self, symbol: str, session: date | None = None) -> list[dict]:
        """The daily candles the indicators work from (the ATR, the previous
        close, the moving averages on the daily source): a stock's own, and
        a future's made of its regular hours' candles (regular_daily), which
        IB's daily bars of it, up to 17:00, are not. Raises as candles does."""
        if not is_continuous(symbol):
            return await self.candles(symbol, "1d", session)
        return regular_daily(await self.candles(symbol, DAILY_SOURCE, session))

    async def session_minutes(self, symbol: str, session: date) -> tuple[list[dict], float, bool]:
        """A session's 1-minute candles, regular hours, those that closed
        within what the cache covers; when it ends (Unix seconds); and whether
        they are all of it. Raises as candles does."""
        bars = await self.candles(symbol, "1m", session)
        contract = await self.contracts.underlying(symbol, future=True)
        cover = await self.store.cover(ticker_of(contract), "1m")
        close = datetime.combine(session, CLOSE, ET)
        # A half day closes early, as IB lists it while it is the last session
        try:
            last = await self.contracts.last_close(contract, self._now())
            if last.astimezone(ET).date() == session:
                close = last
        except NoHours:
            pass
        through = cover.through.timestamp() if cover else 0
        candles = [
            one
            for one in bars
            if not one.get("premarket")
            and datetime.fromtimestamp(one["time"], ET).date() == session
            and one["time"] + 60 <= through
        ]
        complete = through >= close.timestamp()
        # IB has no bar past a close it didn't list
        end = candles[-1]["time"] + 60 if complete and candles else close.timestamp()
        return candles, end, complete

    async def contract_candles(
        self, con_id: int, interval: Interval, since: datetime | None = None
    ) -> tuple[list[dict], str]:
        """The candles of the contract IB knows by con_id (an option position's
        id), regular hours, as many sessions as a ticker's, and what they were
        built from: IB's TRADES, or its MIDPOINT if it has no trades (no
        volume then). What was kept from before `since` isn't served. Straight from IB, not the candles cache, which is
        keyed by ticker. Raises UnknownTicker if IB doesn't recognise it,
        NoCandles if it has none of either kind, and ConnectionError while IB
        is down or if it fails to answer."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        kept = self._contract_cache.get((con_id, interval))
        if kept is not None and self._now() < kept[0]:
            if since is None or kept[0] - CONTRACT_CANDLES_TTL >= since:
                return list(kept[1]), kept[2]
        contract = await self.contracts.by_con_id(con_id)
        for what in ("TRADES", "MIDPOINT"):
            bars = await answered(
                _session_bars(
                    self.ib,
                    contract,
                    interval,
                    keep_up_to_date=False,
                    days=self._sessions(interval),
                    what=what,
                ),
                f"the {interval} {what} candles of contract {con_id}",
            )
            if bars:
                candles = [candle(bar) for bar in bars]
                until = self._now() + CONTRACT_CANDLES_TTL
                self._contract_cache[(con_id, interval)] = (until, candles, what)
                return list(candles), what
        raise NoCandles(f"IB has no candles for contract {con_id}")

    async def update(self, symbol: str, interval: Interval):
        """Bring the cache of the history up to now, as a load would, serving
        nothing: asking IB nothing if it's up to date. Raises UnknownTicker if
        IB doesn't recognise symbol, and ConnectionError if IB is down or
        fails to answer."""
        contract = await self.contracts.underlying(symbol, future=True)
        await self._update(contract, interval, None)

    async def _past(self, contract: Contract, session: date | None) -> date | None:
        """session, or None if it's the latest to have opened: its history is
        the live view's."""
        if session is None:
            return None
        try:
            latest = await self.contracts.session(contract, self._now())
        except NoHours:
            return session
        return None if session == latest else session

    async def earlier(
        self, symbol: str, interval: Interval, before: int
    ) -> tuple[list[dict], bool]:
        """The candles of the `history_sessions` sessions before the one before (Unix
        seconds) is in, in time order, and whether IB has no more before them.
        Those the cache holds; the rest asked of IB, contiguous to the first
        cached session, and saved without moving the cover. While IB is down,
        the cache alone and False (unknown). Raises UnknownTicker, and
        ConnectionError if IB fails to answer. IB sending some sessions but
        fewer than asked is its end; sending none is a ConnectionError, since
        ib_async answers an error with no bars too (an error isn't told from
        the end of the history, and an end taken for an error is retried when
        the view returns to the edge, while the reverse would be final)."""
        key = symbol.strip().upper()
        at = datetime.fromtimestamp(before, UTC)
        session = session_of(at) if is_continuous(key) else at.astimezone(ET).date()
        # Read once: a setting changed meanwhile applies to the next stretch
        sessions = self._sessions(interval)
        premarket = self._with_premarket(interval, key)
        if not self.ib.isConnected():
            return await self._earlier_cached(key, interval, session, sessions, premarket), False
        contract = await self.contracts.underlying(symbol, future=True)
        try:
            ended = await self._update(
                contract, interval, None, lambda: self._fetch_earlier(contract, interval, session, sessions)
            )
        except ConnectionError as error:
            log.warning("Earlier candles of %s at %s: %s", key, interval, error)
            raise
        error = None
        if premarket:
            regular = await self._earlier_cached(
                ticker_of(contract), interval, session, sessions, False
            )
            error = await self._update_premarket_earlier(contract, interval, regular)
        candles = await self._earlier_cached(
            ticker_of(contract), interval, session, sessions, premarket
        )
        candles.premarket_error = error
        return candles, bool(ended)

    async def _earlier_cached(
        self, symbol: str, interval: Interval, session: date, sessions: int, premarket: bool
    ) -> Candles:
        return Candles(
            self.mark(
                symbol,
                interval,
                await self.store.candles(
                    symbol, interval, sessions, session - timedelta(days=1), premarket=premarket
                ),
            )
        )

    async def _fetch_earlier(
        self, contract: Contract, interval: Interval, session: date, sessions: int
    ) -> bool:
        """Ask IB for the sessions missing of the stretch before session;
        whether it has no more before."""
        symbol = ticker_of(contract)
        cover = await self.store.cover(symbol, interval)
        if cover is None:
            return False
        held = await self.store.cached_sessions(symbol, interval, session - timedelta(days=1))
        if held >= sessions:
            return False
        # Up to the session before the first cached, so there's no gap
        end = cover.first - timedelta(days=1)
        while end.weekday() >= 5:
            end -= timedelta(days=1)
        # Plus the weekdays between session and the cached ones, if the cache
        # starts after it (0 when it starts before: the range is empty)
        count = sessions - held + _weekdays(session, end)
        candles, exhausted = await self._history(contract, interval, end, count)
        if not candles:
            raise ConnectionError(f"IB sent no earlier candles of {symbol} at {interval}")
        got = len({c.get("session") or datetime.fromtimestamp(c["time"], ET).date() for c in candles})
        # The cover stays: it already reaches now
        await self.store.save_candles(symbol, interval, candles, cover.through)
        return exhausted or got < count

    async def _update(
        self,
        contract: Contract,
        interval: Interval,
        session: date | None,
        fetch: Callable[[], Any] | None = None,
        kind: tuple[str, ...] = (),
    ):
        key = (ticker_of(contract), interval, *kind)
        # One request to IB at a time per (ticker, interval), shared: a
        # caller arriving meanwhile waits for it, then asks only for what its
        # own history still misses (nothing, if it's the same)
        while (fetching := self._fetching.get(key)) is not None:
            await self._shared(fetching)
        fetching = self._fetching[key] = asyncio.create_task(
            fetch() if fetch else self._fetch(contract, interval, session)
        )
        fetching.add_done_callback(lambda _: self._fetching.pop(key))
        return await self._shared(fetching)

    @staticmethod
    async def _shared(fetching: asyncio.Task[Any]):
        try:
            # A caller that gives up mustn't cancel it for the others
            return await asyncio.shield(fetching)
        except asyncio.CancelledError:
            # Cancelled by abort, not the caller being cancelled too
            if fetching.cancelled() and not asyncio.current_task().cancelling():
                raise ConnectionError("IB disconnected while asked for candles") from None
            raise

    def abort(self):
        """Give up the requests to IB in progress, as it went away: they'd
        wait for answers that never come, and hold up the next ones. Their
        callers get a ConnectionError."""
        for fetching in list(self._fetching.values()):
            fetching.cancel()

    async def _cached(
        self, symbol: str, interval: Interval, session: date | None, reason: str
    ) -> list[dict]:
        """The candles of the history in the cache, or ConnectionError (for
        reason) if it has none."""
        candles = Candles(
            self.mark(
                symbol,
                interval,
                await self.store.candles(
                    symbol,
                    interval,
                    self._sessions(interval),
                    session,
                    premarket=self._with_premarket(interval, symbol),
                ),
            )
        )
        if not any(not c.get("premarket") for c in candles):
            raise ConnectionError(reason)
        return candles

    async def save_closed(self, symbol: str, interval: Interval, closed: dict):
        """Cache a live candle (as candle() gives it) that just closed, and
        move the cover on to its end if it already reached its start: never
        over a gap, which the next load asks IB for. A pre-market candle
        (marked) moves the pre-market cover instead."""
        start = datetime.fromtimestamp(closed["time"], UTC)
        await self.store.save_candles(
            symbol,
            interval,
            [closed],
            candle_end(start, interval),
            since=start,
            premarket=bool(closed.get("premarket")),
        )

    async def _update_premarket(
        self, contract: Contract, interval: Interval, session: date | None
    ) -> str | None:
        """Bring the pre-market candles of the sessions the regular history
        has up to session (or now); why IB failed to give them, if it did."""
        return await self._guarded_premarket(
            "Pre-market",
            contract,
            interval,
            session,
            lambda: self._fetch_premarket(contract, interval, session),
        )

    async def _update_premarket_earlier(
        self, contract: Contract, interval: Interval, regular: list[dict]
    ) -> str | None:
        return await self._guarded_premarket(
            "Earlier pre-market",
            contract,
            interval,
            None,
            lambda: self._fetch_premarket_earlier(contract, interval, regular),
        )

    async def _guarded_premarket(self, what: str, contract, interval, session, fetch) -> str | None:
        """Run fetch as the pre-market's update; the reason, logged, if IB
        fails: the regular candles are served anyway."""
        try:
            await self._update(contract, interval, session, fetch, kind=("pre",))
        except ConnectionError as error:
            log.warning("%s candles of %s at %s: %s", what, ticker_of(contract), interval, error)
            return str(error)
        return None

    async def _fetch_premarket(self, contract: Contract, interval: Interval, session: date | None):
        """Ask IB, outside regular hours, for the pre-market the cache is
        missing of the sessions of the regular history up to session."""
        symbol, now = ticker_of(contract), self._now()
        loaded = await self.store.candles(symbol, interval, self._sessions(interval), session)
        if not loaded:
            return
        first = datetime.fromtimestamp(loaded[0]["time"], ET).date()
        last = session or now.astimezone(ET).date()
        while last.weekday() >= 5:
            last -= timedelta(days=1)
        cover = await self.store.premarket_cover(symbol, interval)
        start = first
        if cover is not None and cover.first <= first:
            opens = datetime.combine(last, OPEN, ET)
            # The cover reaches the last open, or while it's not open yet,
            # now (or very nearly)
            if cover.through >= (opens if opens <= now else now - RECENT):
                return
            start = max(first, cover.through.astimezone(ET).date())
        through = now if session is None else min(_close(session), now)
        await self._save_premarket(contract, interval, start, session, last, through, first)

    async def _fetch_premarket_earlier(
        self, contract: Contract, interval: Interval, regular: list[dict]
    ):
        """Ask IB for the pre-market of an earlier stretch's sessions that
        the pre-market cover doesn't reach back to, leaving the cover's end."""
        if not regular:
            return
        cover = await self.store.premarket_cover(ticker_of(contract), interval)
        if cover is None:
            # The loaded window's own pre-market failed or was never asked
            # (the setting turned on after it): bring it first, so the
            # cover has a start to reach back from
            await self._fetch_premarket(contract, interval, None)
            cover = await self.store.premarket_cover(ticker_of(contract), interval)
            if cover is None:
                return
        first = datetime.fromtimestamp(regular[0]["time"], ET).date()
        if cover.first <= first:
            return
        end = cover.first - timedelta(days=1)
        while end.weekday() >= 5:
            end -= timedelta(days=1)
        await self._save_premarket(contract, interval, first, end, end, cover.through, first)

    async def _save_premarket(
        self,
        contract: Contract,
        interval: Interval,
        start: date,
        end_session: date | None,
        last: date,
        through: datetime,
        first: date,
    ):
        """Ask IB for the days from start to last outside regular hours and
        save the pre-market candles of what it sends."""
        symbol = ticker_of(contract)
        bars = await answered(
            _session_bars(
                self.ib,
                contract,
                interval,
                keep_up_to_date=False,
                session=end_session,
                days=max(1, _weekdays(start, last)),
                rth=False,
            ),
            f"the {interval} pre-market candles of {symbol}",
        )
        # The regular hours come with them, and so does the after-hours; an
        # empty answer is an error, as with the regular candles
        if not bars:
            raise ConnectionError(f"IB sent no pre-market {interval} candles of {symbol}")
        candles = [
            c | {"premarket": True} for c in (candle(bar) for bar in bars) if is_premarket(c)
        ]
        await self.store.save_candles(
            symbol, interval, candles, through, premarket=True, first=first
        )

    async def _fetch(self, contract: Contract, interval: Interval, session: date | None):
        """Ask IB for what the cache is missing of the history up to session."""
        now = self._now()
        missing = await self._missing(contract, interval, session, now)
        if missing is None:
            return
        candles, _ = await self._history(contract, interval, missing.last, missing.count)
        # ib_async answers an error, or a request IB didn't answer in time,
        # with no bars: the cache can't be said to hold those sessions
        if not candles:
            raise ConnectionError(f"IB sent no {interval} candles of {ticker_of(contract)}")
        through = now if missing.last is None else min(_close(missing.last), now)
        await self.store.save_candles(ticker_of(contract), interval, candles, through)

    async def _history(
        self, contract: Contract, interval: Interval, last: date | None, count: int
    ) -> tuple[list[dict], bool]:
        """The candles of count sessions up to last (up to now if None), in
        time order, and whether IB has no more before them. A stock's are one
        request. A continuous future's are stitched (ADR 0031): each session
        is asked of the month that was the front that session, unadjusted, so
        a stretch across a roll takes one request for each month."""
        if contract.secType != "FUT":
            bars = await _session_bars(
                self.ib, contract, interval, keep_up_to_date=False, session=last, days=count
            )
            return [bar_candle(contract, bar) for bar in bars], False
        symbol = ticker_of(contract)
        live = last is None
        end = last or session_of(self._now())
        candles: list[dict] = []
        need = count
        while need > 0:
            month, first = await self.contracts.future_on(symbol, end)
            days = need if first is None else min(need, _weekdays(first, end))
            bars = await _session_bars(
                self.ib,
                month,
                interval,
                keep_up_to_date=False,
                session=None if live else end,
                days=days,
            )
            # Only the sessions this month was the front: it traded before, too
            found = [
                c
                for c in (bar_candle(month, bar) for bar in bars)
                if (first is None or c["session"] >= first.isoformat()) and c["session"] <= end.isoformat()
            ]
            if not found:
                # No bars at all is an error; none further back is the end of the history
                return candles, bool(candles)
            candles = found + candles
            need -= len({c["session"] for c in found})
            if first is None:
                return candles, need > 0
            live = False
            end = first - timedelta(days=1)
            while end.weekday() >= 5:
                end -= timedelta(days=1)
        return candles, False

    async def _missing(
        self, contract: Contract, interval: Interval, session: date | None, now: datetime
    ) -> _Sessions | None:
        """The sessions to ask IB for so that the cache holds the history up
        to session (or now), and still has no gaps; None if it already does."""
        symbol, history = ticker_of(contract), self._sessions(interval)
        cover = await self.store.cover(symbol, interval)
        if cover is None:
            return _Sessions(history, session)
        whole = await self.store.cached_sessions(symbol, interval, session) >= history
        if whole and await self._covered(contract, cover.through, session, now):
            return None
        # A history that ends before the cache starts goes on up to it (a
        # session more, at most, as its last is counted twice)
        if session is not None and session < cover.first:
            return _Sessions(history + _weekdays(session, cover.first), cover.first)
        # The session the cache ends in and those since, and the whole
        # history if it has less
        last = session or now.astimezone(ET).date()
        since = _weekdays(cover.through.astimezone(ET).date(), last)
        count = since if whole else max(since, history)
        return _Sessions(count, session) if count else None

    async def _covered(
        self, contract: Contract, through: datetime, session: date | None, now: datetime
    ) -> bool:
        """Whether a cover up to through holds every candle IB has of the
        history up to session: past its close. Up to now: within RECENT of
        it, or past the last close while no session is open."""
        future = contract.secType == "FUT"
        if session is not None:
            return through >= min(_close(session, future), now)
        if through >= now - RECENT:
            return True
        if future:
            return self._closed(contract, through, now)
        try:
            if await self.contracts.in_regular_hours(contract, now):
                return False
            return through >= await self.contracts.last_close(contract, now)
        except NoHours:
            # Its hours unknown, IB is asked
            return False


    def _closed(self, contract: Contract, through: datetime, now: datetime) -> bool:
        """Whether a future is shut now with its cache reaching the end of the
        last session to have ended: nothing newer to ask for."""
        info = self.contracts.future_info(contract)
        sessions = info.sessions if info else []
        if not sessions or any(s.start <= now < s.end for s in sessions):
            return False
        ended = [s.end for s in sessions if s.end <= now]
        return bool(ended) and through >= max(ended)

    def mark(self, symbol: str, interval: Interval, candles: list[dict]) -> list[dict]:
        """The candles of a continuous future with the session each is of
        and, if it falls outside the regular hours, its overnight mark;
        those of any other ticker as they are."""
        if not is_continuous(symbol):
            return candles
        info = self.contracts.known_future(symbol)
        sessions = info.sessions if info else []
        length = INTERVALS[interval].length
        for found in candles:
            start = datetime.fromtimestamp(found["time"], UTC)
            found["session"] = session_of(start).isoformat()
            if interval != "1d" and future_overnight(start, length, sessions):
                found["overnight"] = True
        return candles


class CandleStream(Stream):
    """IB's bars for one (ticker, interval), kept up to date: each update of
    the candle in progress goes to every listener as a candle message, and
    each candle that closes to the candles cache."""

    def __init__(self, ib: IB, contract: Contract, interval: Interval, cache: CandleCache):
        super().__init__()
        self.ib = ib
        self.symbol = ticker_of(contract)
        self.interval = interval
        self.contract = contract
        self.cache = cache
        self._bars: BarDataList | None = None
        self._extended = False
        self._closed = False
        # The candles that closed being cached: a minute apart at least
        self._saving: set[asyncio.Task[None]] = set()
        # When IB last sent a bar, or the subscription was last requested
        # (clock.monotonic): a subscription that dies silently, as after the
        # machine sleeps, is told by this staying behind the spot's
        self.heard = clock.monotonic()
        self._opening = asyncio.create_task(self._open())

    async def _open(self):
        # Outside regular hours too, while the pre-market is on (spec 30); the
        # after-hours bars that come with it are dropped
        self._extended = (
            self.cache.premarket
            and premarket_allowed(self.interval)
            and self.contract.secType != "FUT"
        )
        try:
            bars = await _session_bars(
                self.ib,
                self.contract,
                self.interval,
                keep_up_to_date=True,
                rth=not self._extended,
            )
        except ConnectionError as error:
            # Requested again when IB is back
            log.warning("No candles of %s this time: %s", self.symbol, error)
            return
        # The subscription starts with the request: closed before IB
        # answered, it can only be cancelled now
        if self._closed:
            self._cancel(bars)
            return
        self._bars = bars
        bars.updateEvent += self._on_update
        for message in self.catch_up():
            self._send(message)

    def candles(self) -> list[dict]:
        """The candles the subscription holds, the one in progress last."""
        return [found for bar in self._bars or [] if (found := self._candle(bar))]

    def catch_up(self) -> list[dict]:
        """The last two candles: a listener loaded the session's candles
        before subscribing, and since then the one in progress may have
        changed, or closed and been followed by a new one."""
        kept = [m for bar in self._bars or [] if (m := self._message(bar))]
        return kept[-2:]

    def restart(self):
        """Cancel the subscription and request it again, as the pre-market
        setting changed what it asks for."""
        if self._bars is not None:
            self._cancel(self._bars)
        self.reopen()

    def reopen(self):
        """Request the subscription again, dropping what's left of the one
        the ended connection held, and send the last two candles again."""
        self._opening.cancel()
        self.heard = clock.monotonic()
        if self._bars is not None:
            self._bars.updateEvent -= self._on_update
            self._bars = None
        self._opening = asyncio.create_task(self._open())

    def close(self):
        """Cancel the subscription, now or as soon as IB answers, and the
        caching of a candle not yet written: the next load asks IB for it."""
        self._closed = True
        for saving in self._saving:
            saving.cancel()
        if self._bars is not None:
            self._bars.updateEvent -= self._on_update
            self._cancel(self._bars)

    def _cancel(self, bars: BarDataList):
        # The connection that held it may have ended: IB forgot it
        if self.ib.isConnected():
            self.ib.cancelHistoricalData(bars)

    def _candle(self, bar: BarData) -> dict | None:
        """The bar as a candle, marked if it's the pre-market's; None for
        an after-hours or overnight one, which isn't drawn nor cached."""
        found = bar_candle(self.contract, bar)
        if self.contract.secType == "FUT":
            return self.cache.mark(self.symbol, self.interval, [found])[0]
        if not self._extended:
            return found
        if is_after_hours(found) or is_overnight(found):
            return None
        return found | {"premarket": True} if is_premarket(found) else found

    def _message(self, bar: BarData) -> dict | None:
        found = self._candle(bar)
        if found is None:
            return None
        return {
            "type": "candle",
            "symbol": self.symbol,
            "interval": self.interval,
            "bar": found,
        }

    def _on_update(self, bars: BarDataList, has_new_bar: bool):
        self.heard = clock.monotonic()
        # The one before the new candle has closed: the one in progress
        # isn't cached, as it changes every few seconds
        if has_new_bar and len(bars) > 1 and (closed := self._candle(bars[-2])):
            saving = asyncio.create_task(self._save(closed))
            self._saving.add(saving)
            saving.add_done_callback(self._saving.discard)
        if message := self._message(bars[-1]):
            self._send(message)

    async def _save(self, closed: dict):
        try:
            await self.cache.save_closed(self.symbol, self.interval, closed)
        except (OSError, sqlite3.Error) as error:
            # The live candles don't depend on the cache
            log.warning(
                "Couldn't cache the %s candle of %s: %s", self.interval, self.symbol, error
            )
