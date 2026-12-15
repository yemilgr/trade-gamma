"""The market internals (spec 65): the TICK, TRIN, ADD and VOLD of the NYSE and
NASDAQ by minute, the same for every ticker, only in the regular session.

Each comes from an index IB lists (INDICES). TICK and TRIN have an IB history
of 1-minute bars; of ADD and VOLD IB has none. The page works the score out of
the minutes: nothing here does."""

import asyncio
import logging
import math
import sqlite3
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, time, timedelta
from functools import partial
from typing import Literal, NamedTuple

from ib_async import Contract, Ticker
from ib_async.contract import TradingSession

from .answers import answered
from .candles import RECENT, _session_bars
from .contracts import UnknownTicker, weekday_before
from .market_session import MarketClock, fixed_hours
from .models import ET
from .spot import NOT_SUBSCRIBED
from .store import Store
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

Market = Literal["NYSE", "NASDAQ"]
MARKETS: tuple[Market, ...] = ("NYSE", "NASDAQ")

# What each market has of a minute
FIELDS = ("tick", "trin", "adv", "dec", "up_vol", "down_vol")

MINUTE = 60

# How often a client is sent the minute in progress at most, and how often the
# clock is looked at for a minute that ended
SEND_EVERY_SECONDS = 1.0
CHECK_SECONDS = 0.25

# How often what was heard of ADD and VOLD is recorded
SAMPLE_SECONDS = 5.0

# How long a market's TICK and TRIN go on as they were with nothing new of
# either: the TICK changes every few seconds, so by then they aren't coming
# (IB lost its data feed, say, with its connection up)
QUIET_SECONDS = 60.0

# How long before an index IB didn't place, or refused, is asked for again
RETRY = timedelta(seconds=60)

# When the US market closes on its half days
HALF_DAY_CLOSE = time(13)


class InternalIndex(NamedTuple):
    """Where IB lists an internal, of which market it is, and the minute's
    field each of its Level 1 fields is."""

    symbol: str
    market: Market
    fields: dict[str, str]

    @property
    def has_history(self) -> bool:
        """Whether IB has 1-minute bars of it: of AD and VOL it has none."""
        return "last" in self.fields


INDICES = tuple(
    InternalIndex(f"{kind}-{suffix}", market, fields)
    for market, suffix in (("NYSE", "NYSE"), ("NASDAQ", "NASD"))
    for kind, fields in (
        ("TICK", {"last": "tick"}),
        ("TRIN", {"last": "trin"}),
        # Advancing and declining issues, and up and down volume in shares
        ("AD", {"bid": "adv", "ask": "dec"}),
        ("VOL", {"bid": "up_vol", "ask": "down_vol"}),
    )
)
# TICK and TRIN, followed while somebody watches; and ADD and VOLD, recorded
STREAMED = tuple(index for index in INDICES if index.has_history)
RECORDED = tuple(index for index in INDICES if not index.has_history)
RECORDED_FIELDS = ("adv", "dec", "up_vol", "down_vol")
SYMBOLS = frozenset(index.symbol for index in INDICES)

# What was heard in a minute, by market and field
Values = dict[tuple[Market, str], float]

# Why some internals are missing: the account has no subscription to the
# indices' data, another session of its user's is taking the market data (the
# mobile app, another TWS), or IB is down
Refusal = Literal["subscription", "other_session"]
Notice = Literal["disconnected"] | Refusal


class _History(NamedTuple):
    """The closes of an index's 1-minute bars, by the minute they start, up
    to when, and when they were last asked for (later, if IB failed)."""

    closes: dict[int, float]
    through: datetime
    asked: datetime


NEVER = datetime.fromtimestamp(0, UTC)
NO_HISTORY = _History({}, NEVER, NEVER)


def _whole(history: _History, close: datetime) -> bool:
    """Whether it's all there is of a session that ends at close."""
    return bool(history.closes) and history.through >= close


def _reading(field: str, value: float | None) -> float | None:
    """A value IB sent of a field, None if it isn't one: a TICK of -1 is, but
    a TRIN isn't under zero, nor zero."""
    if value is None or not math.isfinite(value) or abs(value) > 1e300:
        return None
    if field == "tick":
        return value
    return value if value > 0 or (field != "trin" and value == 0) else None


def _is_empty(minute: dict) -> bool:
    return all(value is None for market in MARKETS for value in minute[market].values())


def _minute_of(at: datetime) -> int:
    return int(at.timestamp()) // MINUTE * MINUTE


def _midnight(day: date) -> float:
    """The Unix seconds a New York day starts at."""
    return datetime.combine(day, time(), ET).timestamp()


# IB's codes for what it refuses of an index: a history (162, also for others:
# HMDS query returned no data), and a line while another session has the data
HISTORY_ERROR = 162
COMPETING_SESSION = 10197


def _refusal(code: int, message: str) -> Refusal | None:
    """Why an IB error refuses the data, None if it's of something else."""
    if code == COMPETING_SESSION:
        return "other_session"
    if code in NOT_SUBSCRIBED:
        return "subscription"
    text = message.lower()
    if code == HISTORY_ERROR and "different ip address" in text:
        return "other_session"
    if code == HISTORY_ERROR and ("permission" in text or "subscri" in text):
        return "subscription"
    return None


class _Line:
    """The Level 1 line held of an index, and since when it's followed
    without a gap: None while IB is down."""

    def __init__(self, contract: Contract, ticker: Ticker, handler: Callable[[Ticker], None]):
        self.contract = contract
        self.ticker = ticker
        self.handler = handler
        self.since: datetime | None = None


class _Lines:
    """The Level 1 lines of some indices, held from hold to release and over
    IB's cuts: on_update is called with an index and its ticker each time IB
    sends something of it."""

    def __init__(
        self,
        subscriptions: Subscriptions,
        indices: tuple[InternalIndex, ...],
        on_update: Callable[[InternalIndex, Ticker], None],
        now: Callable[[], datetime],
    ):
        self.subscriptions = subscriptions
        self.indices = indices
        self.now = now
        self._on_update = on_update
        # Whether IB is there, and its Level 1 lines requested again
        self.up = subscriptions.ib.isConnected()
        # Why IB refused an index's line, by its symbol, and the ones it
        # doesn't know
        self.refused: dict[str, Refusal] = {}
        self._unknown: set[str] = set()
        self._held: dict[str, _Line] = {}
        self._opening: asyncio.Task | None = None
        self._retry_at = NEVER
        subscriptions.on_reopen.append(self._reopen)

    def hold(self):
        """Open the lines that aren't, and again those IB refused, which bring
        nothing even once it would serve them; in the background, unless IB is
        down or they were tried less than RETRY ago."""
        done = self._held.keys() - self.refused.keys() | self._unknown
        missing = [i for i in self.indices if i.symbol not in done]
        opening = self._opening is not None and not self._opening.done()
        now = self.now()
        if self.up and missing and not opening and now >= self._retry_at:
            self._retry_at = now + RETRY
            self._opening = asyncio.create_task(self._open(missing))

    def release(self):
        """Let go of them all."""
        if self._opening is not None:
            self._opening.cancel()
            self._opening = None
        for symbol in list(self._held):
            self._drop(symbol)
        self.refused.clear()
        self._retry_at = NEVER

    def _drop(self, symbol: str):
        line = self._held.pop(symbol, None)
        if line is not None:
            line.ticker.updateEvent -= line.handler
            self.subscriptions.release_level_1(line.contract)

    def interrupt(self):
        """IB dropped: what's heard from now on doesn't follow on what was."""
        self.up = False
        self.refused.clear()
        self._unknown.clear()
        for line in self._held.values():
            line.since = None
        if self._opening is not None:
            self._opening.cancel()

    def since(self, symbol: str) -> datetime | None:
        """Since when an index's line is followed without a gap, None if it
        isn't."""
        line = self._held.get(symbol)
        return None if line is None or symbol in self.refused else line.since

    def _reopen(self):
        """IB is back and the lines requested again: listen to the new
        tickers."""
        self.up = True
        self._retry_at = NEVER
        for line in self._held.values():
            line.ticker.updateEvent -= line.handler
            ticker = self.subscriptions.level_1_of(line.contract)
            assert ticker is not None, "a held line has a ticker"
            line.ticker = ticker
            line.ticker.updateEvent += line.handler
            line.since = self.now()

    async def _open(self, indices: list[InternalIndex]):
        await asyncio.gather(*(self._open_line(index) for index in indices))

    async def _open_line(self, index: InternalIndex):
        try:
            contract = await self.subscriptions.contracts.internal(index.symbol, index.market)
        except UnknownTicker as error:
            log.warning("Not following %s: %s", index.symbol, error)
            self._unknown.add(index.symbol)
            return
        except ConnectionError as error:
            log.warning("Not following %s: %s", index.symbol, error)
            return
        if not self.up:
            return
        self._drop(index.symbol)
        handler = partial(self._on_update, index)
        ticker = self.subscriptions.hold_level_1(contract)
        # ib_async hands out the same ticker each time, with the values it had
        # when the line was last held
        for sent in index.fields:
            setattr(ticker, sent, math.nan)
        ticker.updateEvent += handler
        line = self._held[index.symbol] = _Line(contract, ticker, handler)
        line.since = self.now()


class _Hours:
    """The regular session of the day they were last read on."""

    def __init__(self, clock: MarketClock, now: Callable[[], datetime]):
        self.clock = clock
        self.now = now
        self.session: TradingSession | None = None
        self.day: date | None = None
        # The minute they were last read in: they're kept once IB has told
        # them, and until then they're the fixed ones
        self.read_in = 0

    async def read(self):
        now = self.now()
        day = now.astimezone(ET).date()
        self.session = await self.clock.regular_session(day)
        self.day = day
        self.read_in = _minute_of(now)

    def open_at(self, at: datetime) -> bool:
        return self.session is not None and self.session.start <= at < self.session.end


def _merged(before: dict[int, Values], after: dict[int, Values]) -> dict[int, Values]:
    """The values of each minute, after's where both have one."""
    return {at: before.get(at, {}) | after.get(at, {}) for at in before.keys() | after.keys()}


class _Recorder:
    """The ADD and VOLD of each minute, followed and recorded while the market
    is open, whoever watches.

    A minute has what was heard in it, never a value carried over: one with
    nothing heard (IB down, the app closed) is a gap."""

    def __init__(
        self,
        subscriptions: Subscriptions,
        clock: MarketClock,
        store: Store,
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable],
    ):
        self.store = store
        self.now = now
        self._sleep = sleep
        self._hours = _Hours(clock, now)
        self.lines = _Lines(subscriptions, RECORDED, self._on_update, now)
        # What was heard in each minute of today, and the day whose minutes the
        # Store had from before are there too
        self._heard: dict[int, Values] = {}
        self._day: date | None = None
        # The last of each value and the minute it was heard in
        self._latest: dict[tuple[Market, str], tuple[int, float]] = {}
        # The minutes with something to write, and when they were last written
        self._unsaved: set[int] = set()
        self._saved = NEVER
        self._looking: asyncio.Task | None = None

    def start(self):
        if self._looking is None:
            self._looking = asyncio.create_task(self._look())

    def stop(self):
        if self._looking is not None:
            self._looking.cancel()
            self._looking = None
        self.lines.release()

    def interrupt(self):
        """IB dropped: what there was doesn't go on into the next minute."""
        self.lines.interrupt()
        self._latest.clear()

    async def minutes(self, day: date) -> dict[int, Values]:
        """What was heard in each minute of a day, by the minute it starts."""
        if day == self._day:
            return dict(self._heard)
        kept = await self._read(day) or {}
        opens = _midnight(day)
        ends = _midnight(day + timedelta(days=1))
        return _merged(kept, {at: v for at, v in self._heard.items() if opens <= at < ends})

    def values(self, at: int) -> Values:
        """What was heard in the minute of today that starts at `at`. The one
        in progress has, until something comes, what the one before left: that
        isn't recorded."""
        heard = self._heard.get(at, {})
        if at != _minute_of(self.now()):
            return heard
        before = {of: v for of, (minute, v) in self._latest.items() if minute == at - MINUTE}
        return before | heard

    @property
    def first(self) -> int | None:
        """The first minute of today with anything recorded."""
        return min(self._heard, default=None)

    async def _look(self):
        while True:
            try:
                await self.look()
            except Exception:
                log.exception("Recording the market internals failed; trying again")
            await self._sleep(CHECK_SECONDS)

    async def look(self):
        """One look at the clock: hold the lines if the market is open, or let
        go of them, and write what was heard if it's time to."""
        if self.lines.up and _minute_of(self.now()) != self._hours.read_in:
            await self._hours.read()
        if self._hours.open_at(self.now()):
            self.lines.hold()
        else:
            self.lines.release()
        now = self.now()
        if (now - self._saved).total_seconds() < SAMPLE_SECONDS:
            return
        self._saved = now
        await self._save()
        if now.astimezone(ET).date() != self._day:
            await self._start_day(now.astimezone(ET).date())

    async def _save(self):
        """Write each minute with something new heard in it."""
        minutes, self._unsaved = self._unsaved, set()
        rows = [
            {"market": market, "time": at}
            | {field: self._heard[at].get((market, field)) for field in RECORDED_FIELDS}
            for at in sorted(minutes)
            for market in MARKETS
            if any(of == market for of, _ in self._heard[at])
        ]
        if not rows:
            return
        try:
            await self.store.save_internal_minutes(rows)
        except (OSError, sqlite3.Error) as error:
            log.warning("Not recording the market internals: %s", error)
            self._unsaved |= minutes

    async def _start_day(self, day: date):
        """Forget the days before, and go on from what the Store has of this
        one: the app was running earlier."""
        kept = await self._read(day)
        today = {at: heard for at, heard in self._heard.items() if at >= _midnight(day)}
        self._heard = _merged(kept or {}, today)
        self._unsaved &= self._heard.keys()
        if kept is not None:
            self._day = day

    async def _read(self, day: date) -> dict[int, Values] | None:
        """The minutes the Store has of a day, None if it fails."""
        try:
            rows = await self.store.internal_minutes(day)
        except (OSError, sqlite3.Error) as error:
            log.warning("The recorded market internals of %s can't be read: %s", day, error)
            return None
        minutes: dict[int, Values] = {}
        for row in rows:
            minutes.setdefault(row["time"], {}).update(
                {(row["market"], f): row[f] for f in RECORDED_FIELDS if row[f] is not None}
            )
        return minutes

    def _on_update(self, index: InternalIndex, ticker: Ticker):
        """IB sent something of an index: keep its two values, never one
        without the other."""
        heard = {
            (index.market, field): _reading(field, getattr(ticker, sent))
            for sent, field in index.fields.items()
        }
        values = {of: value for of, value in heard.items() if value is not None}
        # Both at zero is IB having nothing to count yet
        if len(values) < len(heard) or not any(values.values()):
            return
        # The subscription is there after all
        self.lines.refused.pop(index.symbol, None)
        now = self.now()
        if not self._hours.open_at(now):
            return
        minute = _minute_of(now)
        self._heard.setdefault(minute, {}).update(values)
        self._latest.update({of: (minute, value) for of, value in values.items()})
        self._unsaved.add(minute)


class Internals:
    """The internals of a session by minute, and their notice: why some are
    missing.

    `session` gives those of a session, from IB's history and what was heard
    live. Who watches is sent the minute in progress as it changes, at most
    once a second, and each minute once as it ends; the Level 1 lines of TICK
    and TRIN are held only while somebody does. From start to stop, ADD and
    VOLD are recorded in store whoever watches."""

    def __init__(
        self,
        subscriptions: Subscriptions,
        clock: MarketClock,
        store: Store,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
    ):
        self.subscriptions = subscriptions
        self.ib = subscriptions.ib
        self.contracts = subscriptions.contracts
        self.clock = clock
        self.now = now
        self._sleep = sleep
        self._hours = _Hours(clock, now)
        self._lines = _Lines(subscriptions, STREAMED, self._on_update, now)
        self._recorder = _Recorder(subscriptions, clock, store, now, sleep)
        # What IB answered, by index and session, and the requests in progress
        self._histories: dict[tuple[str, date], _History] = {}
        self._asking: dict[tuple[str, date], asyncio.Task[_History]] = {}
        # Why IB refused an index's history, by its symbol
        self._no_history: dict[str, Refusal] = {}
        self._listeners: set[Listener] = set()
        self._looking: asyncio.Task | None = None
        # The live TICK and TRIN of each minute, and the last of each, which the
        # next minute starts with, until nothing new of its market has come
        # for a while; and when the last did
        self._live: dict[int, Values] = {}
        self._latest: Values = {}
        self._heard_at: dict[Market, datetime] = {}
        # What the minute in progress has only from the one before
        self._carried: set[tuple[Market, str]] = set()
        # The minute in progress, the last message of one, when a message was
        # last sent, and whether somebody who came later waits for one
        self._minute: int | None = None
        self._message: dict | None = None
        self._sent = NEVER
        self._newcomer = False
        self.ib.errorEvent += self._on_error

    def start(self):
        """Record ADD and VOLD from now on, whoever watches."""
        self._recorder.start()

    def watch(self, listener: Listener):
        """Send listener the minute in progress and each one that ends."""
        self._listeners.add(listener)
        self._newcomer = True
        if self._looking is None:
            self._looking = asyncio.create_task(self._look())

    def unwatch(self, listener: Listener):
        """Stop sending to listener; with nobody left, release the lines."""
        self._listeners.discard(listener)
        if not self._listeners:
            self._close()

    def interrupt(self):
        """IB dropped: what's heard from now on doesn't follow on what was."""
        self._recorder.interrupt()
        self._lines.interrupt()
        self._forget()
        self._no_history.clear()

    def stop(self):
        """Let go of everything."""
        self._recorder.stop()
        self._listeners.clear()
        self._close()
        for task in self._asking.values():
            task.cancel()

    def _close(self):
        if self._looking is not None:
            self._looking.cancel()
            self._looking = None
        self._lines.release()
        self._forget()
        self._minute = self._message = None

    def _on_error(self, req_id: int, code: int, message: str, contract: Contract | None):
        """IB refused an index's data: the notice says so."""
        symbol = contract.symbol if contract is not None else None
        refusal = _refusal(code, message)
        if symbol not in SYMBOLS or refusal is None:
            return
        if any(symbol == index.symbol for index in RECORDED):
            refused = self._recorder.lines.refused
        elif code != HISTORY_ERROR and self._listeners:
            refused = self._lines.refused
        else:
            refused = self._no_history
        # Each is asked for again while it's wanted: told once
        if refused.get(symbol) != refusal:
            log.warning("No market data for %s: error %s, %s", symbol, code, message)
        refused[symbol] = refusal

    async def _look(self):
        while True:
            try:
                await self.look()
            except Exception:
                log.exception("Following the market internals failed; trying again")
            await self._sleep(CHECK_SECONDS)

    async def look(self):
        """One look at the clock: send the minute that ended and the one in
        progress, if it's time to, and open the lines that aren't."""
        if self.now().astimezone(ET).date() != self._hours.day:
            await self._read_hours()
        now = self.now()
        self._drop_quiet(now)
        self._turn(now)
        self._send_progress(now)
        if self._lines.up and _minute_of(now) != self._hours.read_in:
            await self._read_hours()
        self._lines.hold()

    async def _read_hours(self):
        day = self._hours.day
        await self._hours.read()
        if self._hours.day != day:
            midnight = _midnight(self._hours.day)
            self._live = {at: heard for at, heard in self._live.items() if at >= midnight}

    def _on_update(self, index: InternalIndex, ticker: Ticker):
        """IB sent something of an index: keep its values, if it's in the
        session (the pre-market's mean nothing)."""
        now = self.now()
        for sent, field in index.fields.items():
            value = _reading(field, getattr(ticker, sent))
            if value is None:
                continue
            # The subscription is there after all
            self._lines.refused.pop(index.symbol, None)
            if self._hours.open_at(now):
                self._latest[index.market, field] = value
                self._heard_at[index.market] = now
                self._live.setdefault(_minute_of(now), {})[index.market, field] = value
                if _minute_of(now) == self._minute:
                    self._carried.discard((index.market, field))

    def _forget(self):
        """Nothing of what there was goes on into the next minute."""
        self._latest.clear()
        self._heard_at.clear()

    def _drop_quiet(self, now: datetime):
        """Forget the last values of a market gone quiet, in the minute in
        progress too but for what was heard in it."""
        for market, at in list(self._heard_at.items()):
            if (now - at).total_seconds() < QUIET_SECONDS:
                continue
            log.warning("Nothing new of the TICK and TRIN of the %s in a minute", market)
            del self._heard_at[market]
            for of in [of for of in self._latest if of[0] == market]:
                del self._latest[of]
                if of in self._carried and self._minute is not None:
                    self._carried.discard(of)
                    self._live[self._minute].pop(of, None)

    def _turn(self, now: datetime):
        """If a minute ended since the last look, send it as it was left and
        start the one in progress, if any, with the last values."""
        minute = _minute_of(now) if self._hours.open_at(now) else None
        if minute == self._minute:
            return
        ended, self._minute = self._minute, minute
        if ended is not None:
            self._send(self._build(ended, closed=True), now)
        if minute is None:
            self._forget()
        else:
            heard = self._live.get(minute, {})
            self._carried = self._latest.keys() - heard.keys()
            self._live[minute] = self._latest | heard

    def _send_progress(self, now: datetime):
        """Send the minute in progress if it changed, a second after the last
        message at least; in its last second it waits for its end."""
        if self._minute is None or (now - self._sent).total_seconds() < SEND_EVERY_SECONDS:
            return
        if self._minute + MINUTE - now.timestamp() < SEND_EVERY_SECONDS:
            return
        message = self._build(self._minute, closed=False)
        if message == self._message and not self._newcomer:
            return
        before = self._message
        told = before is not None and (before["notice"] or not _is_empty(before["minute"]))
        if message["notice"] is None and not told and _is_empty(message["minute"]):
            return
        self._message = message
        self._newcomer = False
        self._send(message, now)

    def _build(self, at: int, closed: bool) -> dict:
        return {
            "type": "internals",
            "minute": self._minute_at(at, self._hours.day, {}),
            "closed": closed,
            "recorded_from": self._recorder.first,
            "notice": self._notice(),
        }

    def _send(self, message: dict, now: datetime):
        self._sent = now
        for listener in list(self._listeners):
            listener(message)

    async def session(self, day: date | None = None) -> dict:
        """The minutes of a day's regular session that have any value: by
        default today's, which has none before the open, or the last one's if
        today has none. What IB fails to give is left out, with a WARNING and,
        if it's down or the account has no subscription, the notice."""
        now = self.now()
        today = now.astimezone(ET).date()
        hours = await self.clock.regular_session(day or today)
        last = day is None and hours is None
        day = weekday_before(today) if last else day or today
        if last:
            hours = fixed_hours(day)
        histories: list[_History] = []
        if hours is not None and hours.start <= now:
            histories = await asyncio.gather(
                *(self._history(index, day, hours.end) for index in STREAMED)
            )
        # Neither a weekend nor a holiday misses anything
        whole = hours is None or (
            bool(histories) and all(_whole(history, hours.end) for history in histories)
        )
        hours = hours or fixed_hours(day)
        asked_for = day
        heard = {minute for minute, values in self._live.items() if values}
        times = sorted(heard.union(*(history.closes for history in histories)))
        if last and times:
            # IB gives the last session there was, which may be an earlier day's
            day = datetime.fromtimestamp(times[-1], ET).date()
            hours = fixed_hours(day)
        opens, closes = (int(at.timestamp()) for at in hours)
        recorded = await self._recorder.minutes(day)
        first = min((at for at in recorded if opens <= at < closes), default=None)
        times = [time for time in sorted(recorded.keys() | times) if opens <= time < closes]
        bars = any(history.closes for history in histories)
        half = int(datetime.combine(day, HALF_DAY_CLOSE, ET).timestamp())
        if day < today and bars and times and times[-1] < half:
            # IB doesn't list a past day's hours, and the minutes recorded may
            # end early for other reasons
            closes = half
        return {
            "session": day.isoformat(),
            "open": opens,
            "close": closes,
            "minutes": [
                self._minute_at(time, asked_for, recorded.get(time, {})) for time in times
            ],
            "recorded_from": first,
            "notice": None if whole else self._notice(),
        }

    def _notice(self) -> Notice | None:
        if not self._lines.up:
            return "disconnected"
        refused = {
            *self._no_history.values(),
            *self._lines.refused.values(),
            *self._recorder.lines.refused.values(),
        }
        # With another session on, what's subscribed is refused too
        return next((why for why in ("other_session", "subscription") if why in refused), None)

    def _minute_at(self, at: int, day: date | None, recorded: Values) -> dict:
        """The minute that starts at `at`, with the ADD and VOLD recorded in it
        and the history asked for as day's: of TICK and TRIN, the live value,
        or the bar's if there's none or IB gave the bar once the minute had
        ended."""
        minute: dict = {"time": at} | {market: dict.fromkeys(FIELDS) for market in MARKETS}
        live = self._live.get(at, {})
        for index in STREAMED:
            history = self._histories.get((index.symbol, day), NO_HISTORY)
            for field in index.fields.values():
                value = live.get((index.market, field))
                if value is None or at < _minute_of(history.through):
                    value = history.closes.get(at, value)
                minute[index.market][field] = value
        for (market, field), value in (recorded | self._recorder.values(at)).items():
            minute[market][field] = value
        return minute

    def _followed(self, index: InternalIndex, history: _History) -> bool:
        """Whether the live values go on from where the history ends."""
        since = self._lines.since(index.symbol)
        return (
            bool(history.closes)
            and since is not None
            and _minute_of(since) <= _minute_of(history.through)
        )

    async def _history(self, index: InternalIndex, day: date, close: datetime) -> _History:
        """The index's history of a session that ends at close: the one kept
        if it's up to date, or as far as it goes if IB can't give it."""
        key = (index.symbol, day)
        kept = self._histories.get(key, NO_HISTORY)
        recent = self.now() - kept.asked < RECENT
        if not self._lines.up or recent or _whole(kept, close) or self._followed(index, kept):
            return kept
        task = self._asking.get(key)
        if task is None:
            task = self._asking[key] = asyncio.create_task(self._ask(index, day))
            task.add_done_callback(lambda _: self._asking.pop(key, None))
        # Shielded: a caller giving up doesn't cancel the others' request
        return await asyncio.shield(task)

    async def _ask(self, index: InternalIndex, day: date) -> _History:
        key = (index.symbol, day)
        asked = self.now()
        current = day == asked.astimezone(ET).date()
        try:
            contract = await self.contracts.internal(index.symbol, index.market)
            bars = await answered(
                _session_bars(self.ib, contract, "1m", False, None if current else day),
                f"the history of {index.symbol}",
            )
        except (UnknownTicker, ConnectionError) as error:
            log.warning("No history of %s: %s", index.symbol, error)
            return self._histories.get(key, NO_HISTORY)
        [field] = index.fields.values()
        closes = {_minute_of(one.date): _reading(field, one.close) for one in bars}
        if bars:
            self._no_history.pop(index.symbol, None)
            history = _History({t: c for t, c in closes.items() if c is not None}, asked, asked)
        else:
            # ib_async answers an error with no bars: what there was stays
            history = self._histories.get(key, NO_HISTORY)._replace(asked=asked)
        self._histories[key] = history
        return history
