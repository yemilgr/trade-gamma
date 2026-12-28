"""The market internals (spec 65): the TICK, TRIN, ADD and VOLD of the NYSE and
NASDAQ by minute, the same for every ticker, only in the regular session.

Each comes from an index IB lists (INDICES). TICK and TRIN have an IB history
of 1-minute bars; of ADD and VOLD IB has none. The page works the score out of
the minutes: nothing here does."""

import asyncio
import logging
import math
import sqlite3
from collections import defaultdict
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

# How long a market's TICK goes on as it was with nothing new of it: it changes
# every few seconds, so by then it isn't coming (IB lost its data feed, say,
# with its connection up), nor is its TRIN if it's as quiet
QUIET_SECONDS = 60.0

# And its TRIN, unless the TICK stopped coming. It can stay as it was in good health: the
# NASDAQ's, for 13 minutes in TradingView's 1-minute bars of 24 sessions
# (2026-11-11 to 12-15). How often IB sends one that doesn't change isn't known
TRIN_QUIET_SECONDS = 1800.0

# How long the TICK comes with nothing of a recorded internal before IB is taken
# to send none of it: it does that with no error (AD, VOL and TRIN, 2026-12-28)
SILENT_SECONDS = 300.0

# How long before an index IB didn't place, or refused, is asked for again
RETRY = timedelta(seconds=60)

# And a history that failed, whoever asks: IB gives few in ten minutes
HISTORY_RETRY = timedelta(minutes=3)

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
# TICK and TRIN streamed to watchers; ADD, VOLD and TRIN recorded
STREAMED = tuple(index for index in INDICES if index.has_history)
RECORDED = tuple(index for index in INDICES if "tick" not in index.fields.values())
RECORDED_FIELDS = tuple(dict.fromkeys(f for index in RECORDED for f in index.fields.values()))
SYMBOLS = frozenset(index.symbol for index in INDICES)

# What was heard in a minute, by market and field
Values = dict[tuple[Market, str], float]

# Why some internals are missing: the account has no subscription to the
# indices' data, another session of its user's is taking the market data (the
# mobile app, another TWS), IB is down, it sends nothing of them while the TICK
# comes, or a history has to be asked for again
Refusal = Literal["subscription", "other_session"]
Notice = Literal["disconnected", "history", "silent"] | Refusal


class _History(NamedTuple):
    """The closes of an index's 1-minute bars, by the minute they start, up
    to when, and when they were last asked for (later, if IB failed) and
    whether that failed: neither the bars, nor that there are none."""

    closes: dict[int, float]
    through: datetime
    asked: datetime
    failed: bool = False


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
        self._refused: dict[str, Refusal] = {}
        self._unknown: set[str] = set()
        self._held: dict[str, _Line] = {}
        self._opening: asyncio.Task | None = None
        self._retry_at = NEVER
        subscriptions.on_reopen.append(self._reopen)

    def hold(self):
        """Open the lines that aren't, and again those IB refused, which bring
        nothing even once it would serve them; in the background, unless IB is
        down or they were tried less than RETRY ago."""
        done = self._held.keys() - self._refused.keys() | self._unknown
        missing = [i for i in self.indices if i.symbol not in done]
        opening = self._opening is not None and not self._opening.done()
        now = self.now()
        if (self.up and getattr(self.subscriptions.ib, "upstream_available", True)
                and missing and not opening and now >= self._retry_at):
            self._retry_at = now + RETRY
            self._opening = asyncio.create_task(self._open(missing))

    def release(self):
        """Let go of them all."""
        if self._opening is not None:
            self._opening.cancel()
            self._opening = None
        for symbol in list(self._held):
            self._drop(symbol)
        self._refused.clear()
        self._retry_at = NEVER

    def _drop(self, symbol: str):
        line = self._held.pop(symbol, None)
        if line is not None:
            line.ticker.updateEvent -= line.handler
            self.subscriptions.release_level_1(line.contract)

    def interrupt(self):
        """IB dropped: what's heard from now on doesn't follow on what was."""
        self.up = False
        self._refused.clear()
        self._unknown.clear()
        self.pause()

    def pause(self):
        for line in self._held.values():
            line.since = None
        if self._opening is not None:
            self._opening.cancel()
        self._retry_at = NEVER

    def holds(self, symbol: str) -> bool:
        return symbol in self._held

    def since(self, symbol: str) -> datetime | None:
        """Since when an index's line is followed without a gap, None if it
        isn't."""
        line = self._held.get(symbol)
        return None if line is None or symbol in self._refused else line.since

    def refuse(self, symbol: str, refusal: Refusal) -> bool:
        """IB refused an index's line; whether that's news."""
        news = self._refused.get(symbol) != refusal
        self._refused[symbol] = refusal
        return news

    def refusals(self) -> set[Refusal]:
        """Why IB refused the lines it did."""
        return set(self._refused.values())

    def heard(self, symbol: str):
        """A value of an index came: its line isn't refused after all, and
        one that brought nothing is followed from now on."""
        line = self._held.get(symbol)
        refused = self._refused.pop(symbol, None) is not None
        if line is not None and self.up and (refused or line.since is None):
            line.since = self.now()

    def lose(self, symbol: str):
        """An index's line stopped bringing anything, with IB up."""
        if symbol in self._held:
            self._held[symbol].since = None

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
        shared = self.subscriptions.level_1_of(contract) is not None
        ticker = self.subscriptions.hold_level_1(contract)
        # A newly opened line can still have old values in ib_async. A shared
        # line is already live and must retain the other consumer’s values.
        if not shared:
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


async def _keep_looking(
    look: Callable[[], Awaitable], sleep: Callable[[float], Awaitable], what: str
):
    """look at the clock every CHECK_SECONDS, over its failures."""
    while True:
        try:
            await look()
        except Exception:
            log.exception("%s failed; trying again", what)
        await sleep(CHECK_SECONDS)


def _merged(before: dict[int, Values], after: dict[int, Values]) -> dict[int, Values]:
    """The values of each minute, after's where both have one."""
    return {at: before.get(at, {}) | after.get(at, {}) for at in before.keys() | after.keys()}


class _Recorder:
    """The ADD, VOLD and TRIN of each minute, followed and recorded while the market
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
            looking = _keep_looking(self.look, self._sleep, "Recording the market internals")
            self._looking = asyncio.create_task(looking)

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
        before = {of: v for of, (minute, v) in self._latest.items()
                  if minute == at - MINUTE and of[1] != "trin"}
        return before | heard

    def heard_minute(self, of: tuple[Market, str]) -> int | None:
        """The minute something of a value was last heard in, None if nothing
        was since IB was last lost."""
        latest = self._latest.get(of)
        return None if latest is None else latest[0]

    @property
    def first(self) -> int | None:
        """The first minute of today with anything recorded."""
        return min(self._heard, default=None)

    async def look(self):
        """One look at the clock: hold the lines if the market is open, or let
        go of them, and write what was heard if it's time to."""
        if (self.lines.up and getattr(self.lines.subscriptions.ib, "upstream_available", True)
                and _minute_of(self.now()) != self._hours.read_in):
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
                {(row["market"], f): row[f] for f in RECORDED_FIELDS if row.get(f) is not None}
            )
        return minutes

    def _on_update(self, index: InternalIndex, ticker: Ticker):
        """Keep the values heard together from an index."""
        if not getattr(self.lines.subscriptions.ib, "upstream_available", True):
            return
        heard = {
            (index.market, field): _reading(field, getattr(ticker, sent))
            for sent, field in index.fields.items()
        }
        values = {of: value for of, value in heard.items() if value is not None}
        # Both at zero is IB having nothing to count yet
        if len(values) < len(heard) or not any(values.values()):
            return
        self.lines.heard(index.symbol)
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
    once a second, and each minute once as it ends; the Level 1 line of TICK
    is held only while somebody does. From start to stop, TRIN, ADD and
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
        self._history_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        # Why IB refused an index's history, by its symbol
        self._no_history: dict[str, Refusal] = {}
        # The indices whose history IB answered with another error
        self._history_errors: set[str] = set()
        self._no_data: set[str] = set()
        self._empty_attempts: dict[tuple[str, date], int] = {}
        self._listeners: set[Listener] = set()
        self._looking: asyncio.Task | None = None
        # The live TICK and TRIN of each minute, and the last of each, which the
        # next minute starts with, until nothing new of it has come for a
        # while; and when the last did
        self._live: dict[int, Values] = {}
        self._latest: Values = {}
        self._heard_at: dict[tuple[Market, str], datetime] = {}
        # Since when each market's TICK comes without a break, and the indices
        # IB was last seen sending nothing of
        self._ticking: dict[Market, datetime] = {}
        self._silent: list[str] = []
        # Those gone quiet today, until IB's history has the minutes missed
        self._gaps: set[tuple[Market, str]] = set()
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
        """Record ADD, VOLD and TRIN from now on, whoever watches."""
        self._recorder.start()

    def watch(self, listener: Listener):
        """Send listener the minute in progress and each one that ends."""
        self._listeners.add(listener)
        self._newcomer = True
        if self._looking is None:
            looking = _keep_looking(self.look, self._sleep, "Following the market internals")
            self._looking = asyncio.create_task(looking)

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
        self._empty_attempts.clear()
        for key, history in self._histories.items():
            if history.failed:
                self._histories[key] = history._replace(asked=NEVER, failed=False)

    def pause(self):
        """The upstream connection failed, but the live subscriptions still exist."""
        if self._minute is not None:
            for field in self._carried:
                self._live[self._minute].pop(field, None)
        self._carried.clear()
        self._forget()
        self._lines.pause()
        self._recorder.lines.pause()
        self._recorder._latest.clear()
        for task in self._asking.values():
            task.cancel()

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
        if symbol not in SYMBOLS:
            return
        if refusal is None:
            if code == HISTORY_ERROR:
                if "no data" in message.lower():
                    self._no_data.add(symbol)
                else:
                    self._history_errors.add(symbol)
            return
        if code != HISTORY_ERROR and any(symbol == index.symbol for index in RECORDED):
            news = self._recorder.lines.refuse(symbol, refusal)
            if self._listeners and any(symbol == index.symbol for index in STREAMED):
                news = self._lines.refuse(symbol, refusal) or news
        elif code != HISTORY_ERROR and self._listeners:
            news = self._lines.refuse(symbol, refusal)
        else:
            news = self._no_history.get(symbol) != refusal
            self._no_history[symbol] = refusal
        # Each is asked for again while it's wanted: told once
        if news:
            log.warning("No market data for %s: error %s, %s", symbol, code, message)

    async def look(self):
        """One look at the clock: send the minute that ended and the one in
        progress, if it's time to, and open the lines that aren't."""
        if self.now().astimezone(ET).date() != self._hours.day and getattr(self.ib, "upstream_available", True):
            await self._read_hours()
        now = self.now()
        self._drop_quiet(now)
        self._turn(now)
        self._tell_silent()
        self._send_progress(now)
        if (self._lines.up and getattr(self.ib, "upstream_available", True)
                and _minute_of(now) != self._hours.read_in):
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
        if not getattr(self.ib, "upstream_available", True):
            return
        now = self.now()
        for sent, field in index.fields.items():
            value = _reading(field, getattr(ticker, sent))
            if value is None:
                continue
            self._lines.heard(index.symbol)
            if self._hours.open_at(now):
                if field == "tick" and (index.market, field) not in self._heard_at:
                    self._ticking[index.market] = now
                self._latest[index.market, field] = value
                self._heard_at[index.market, field] = now
                self._live.setdefault(_minute_of(now), {})[index.market, field] = value
                if _minute_of(now) == self._minute:
                    self._carried.discard((index.market, field))

    def _forget(self):
        """Nothing of what there was goes on into the next minute."""
        self._latest.clear()
        self._heard_at.clear()
        self._gaps.clear()

    def _drop_quiet(self, now: datetime):
        """Forget the last value of an index gone quiet, in the minute in
        progress too unless it was heard in it: its history is asked for again."""
        for index in STREAMED:
            [field] = index.fields.values()
            of = (index.market, field)
            tick = (index.market, "tick")
            tick_lost = tick in self._gaps and tick not in self._heard_at
            lasts = QUIET_SECONDS if field == "tick" or tick_lost else TRIN_QUIET_SECONDS
            at = self._heard_at.get(of)
            if at is None or (now - at).total_seconds() < lasts:
                continue
            log.warning("Nothing new of %s in %d s", index.symbol, lasts)
            del self._heard_at[of], self._latest[of]
            self._lines.lose(index.symbol)
            self._gaps.add(of)
            if of in self._carried and self._minute is not None:
                self._carried.discard(of)
                self._live[self._minute].pop(of, None)

    def _not_sent(self) -> list[str]:
        """The recorded indices IB sends nothing of while their market's TICK
        comes."""
        now = self.now()
        if not self._hours.open_at(now):
            return []
        silent = []
        for index in RECORDED:
            if ((index.market, "tick") not in self._heard_at
                    or not self._recorder.lines.holds(index.symbol)):
                continue
            field = next(iter(index.fields.values()))
            since, lasts = self._ticking[index.market], SILENT_SECONDS
            minute = self._recorder.heard_minute((index.market, field))
            if minute is not None and minute >= _minute_of(self._hours.session.start):
                since = max(since, datetime.fromtimestamp(minute, UTC))
                # A TRIN can stay as it was
                lasts = TRIN_QUIET_SECONDS if field == "trin" else SILENT_SECONDS
            if (now - since).total_seconds() >= lasts:
                silent.append(index.symbol)
        return silent

    def _tell_silent(self):
        """Log which indices IB sends nothing of, as that changes."""
        silent = self._not_sent()
        if silent and silent != self._silent:
            log.warning("IB is sending no %s while the TICK comes", ", ".join(silent))
        elif self._silent and not silent:
            log.info("The market internals IB sent nothing of are no longer told")
        self._silent = silent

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
            "notice": self._notice(self._hours.day),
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
            "notice": None if whole else self._notice(asked_for),
        }

    def _notice(self, day: date | None) -> Notice | None:
        """Why some of a day's are missing, None if nothing is known of it."""
        if not self._lines.up or not getattr(self.ib, "upstream_available", True):
            return "disconnected"
        refused = {
            *self._no_history.values(),
            *self._lines.refusals(),
            *self._recorder.lines.refusals(),
        }
        # With another session on, what's subscribed is refused too
        for why in ("other_session", "subscription"):
            if why in refused:
                return why
        if day == self._hours.day and self._not_sent():
            return "silent"
        return "history" if any(self._broken(index, day) for index in STREAMED) else None

    def _broken(self, index: InternalIndex, day: date | None) -> bool:
        """Whether an index's history of a day has to be asked for again."""
        [field] = index.fields.values()
        lost = day == self._hours.day and (index.market, field) in self._gaps
        return lost or self._histories.get((index.symbol, day), NO_HISTORY).failed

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
            if field != "trin" or minute[market][field] is None:
                minute[market][field] = value
        return minute

    def _followed(self, index: InternalIndex, day: date, history: _History) -> bool:
        """Whether the live values, today's alone, go on from where a day's
        history ends."""
        since = self._lines.since(index.symbol)
        return (
            day == self._hours.day
            and bool(history.closes)
            and since is not None
            and _minute_of(since) <= _minute_of(history.through)
        )

    async def _history(self, index: InternalIndex, day: date, close: datetime) -> _History:
        """The index's history of a session that ends at close: the one kept
        if it's up to date, or as far as it goes if IB can't give it."""
        key = (index.symbol, day)
        kept = self._histories.get(key, NO_HISTORY)
        every = HISTORY_RETRY if self._broken(index, day) else RECENT
        attempts = self._empty_attempts.get(key, 0)
        if attempts:
            every = HISTORY_RETRY * min(2 ** (attempts - 1), 20)
        recent = self.now() - kept.asked < every
        if (not self._lines.up or not getattr(self.ib, "upstream_available", True)
                or recent or _whole(kept, close)):
            return kept
        if self._followed(index, day, kept):
            return kept
        task = self._asking.get(key)
        if task is None:
            task = self._asking[key] = asyncio.create_task(self._ask(index, day))
            task.add_done_callback(lambda _: self._asking.pop(key, None))
        # Shielded: a caller giving up doesn't cancel the others' request
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            if task.cancelled() and not getattr(self.ib, "upstream_available", True):
                return kept
            raise

    async def _ask(self, index: InternalIndex, day: date) -> _History:
        # IB reports historical errors by contract, so requests for different
        # days of the same index take turns.
        async with self._history_locks[index.symbol]:
            return await self._ask_history(index, day)

    async def _ask_history(self, index: InternalIndex, day: date) -> _History:
        key = (index.symbol, day)
        asked = self.now()
        current = day == asked.astimezone(ET).date()
        self._history_errors.discard(index.symbol)
        self._no_data.discard(index.symbol)
        try:
            contract = await self.contracts.internal(index.symbol, index.market)
            bars = await answered(
                _session_bars(self.ib, contract, "1m", False, None if current else day),
                f"the history of {index.symbol}",
            )
        except (UnknownTicker, ConnectionError) as error:
            log.warning("No history of %s: %s", index.symbol, error)
            kept = self._histories.get(key, NO_HISTORY)
            if isinstance(error, UnknownTicker) or not self._lines.up:
                return kept
            self._histories[key] = kept._replace(asked=asked, failed=True)
            return self._histories[key]
        [field] = index.fields.values()
        closes = {_minute_of(one.date): _reading(field, one.close) for one in bars}
        if bars:
            self._empty_attempts.pop(key, None)
            self._no_history.pop(index.symbol, None)
            history = _History({t: c for t, c in closes.items() if c is not None}, asked, asked)
        else:
            if index.symbol in self._no_data:
                attempts = self._empty_attempts.get(key, 0)
                if attempts == 0:
                    log.info("IB has no history of %s for %s; backing off retries", index.symbol, day)
                self._empty_attempts[key] = min(attempts + 1, 6)
            # ib_async answers an error with no bars: what there was stays
            history = self._histories.get(key, NO_HISTORY)._replace(
                asked=asked, failed=index.symbol in self._history_errors
            )
        self._histories[key] = history
        if self._followed(index, day, history):
            self._gaps.discard((index.market, field))
        return history
