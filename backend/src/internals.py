"""The market internals (spec 65): the TICK, TRIN, ADD and VOLD of the NYSE and
NASDAQ by minute, the same for every ticker, only in the regular session.

Each comes from an index IB lists (INDICES). TICK and TRIN have an IB history
of 1-minute bars; of ADD and VOLD IB has none. The page works the score out of
the minutes: nothing here does."""

import asyncio
import logging
import math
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

# How long before an index IB didn't place is asked for again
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
# Those read so far: ADD and VOLD are only defined (ticket 03)
STREAMED = tuple(index for index in INDICES if index.has_history)
SYMBOLS = frozenset(index.symbol for index in INDICES)

# Why some internals are missing: the account has no subscription to the
# indices' data, or IB is down
Notice = Literal["subscription", "disconnected"]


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


def _refuses(code: int, message: str) -> bool:
    """Whether an IB error says the account has no subscription to the data:
    one of NOT_SUBSCRIBED, or the history's 162, which is also for others
    (HMDS query returned no data)."""
    text = message.lower()
    return code in NOT_SUBSCRIBED or (code == 162 and ("permission" in text or "subscri" in text))


class _Line:
    """The Level 1 line held of an index, and since when it's followed
    without a gap: None while IB is down."""

    def __init__(self, contract: Contract, ticker: Ticker, handler: Callable[[Ticker], None]):
        self.contract = contract
        self.ticker = ticker
        self.handler = handler
        self.since: datetime | None = None


class Internals:
    """The internals of a session by minute, and their notice: why some are
    missing.

    `session` gives those of a session, from IB's history and what was heard
    live. Who watches is sent the minute in progress as it changes, at most
    once a second, and each minute once as it ends; the Level 1 lines are held
    only while somebody does."""

    def __init__(
        self,
        subscriptions: Subscriptions,
        clock: MarketClock,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
    ):
        self.subscriptions = subscriptions
        self.ib = subscriptions.ib
        self.contracts = subscriptions.contracts
        self.clock = clock
        self.now = now
        self._sleep = sleep
        # What IB answered, by index and session, and the requests in progress
        self._histories: dict[tuple[str, date], _History] = {}
        self._asking: dict[tuple[str, date], asyncio.Task[_History]] = {}
        # The indices whose history IB refused for want of a subscription
        self._no_history: set[str] = set()
        # The same of the Level 1 lines, and the indices IB doesn't know
        self._no_line: set[str] = set()
        self._unknown: set[str] = set()
        self._listeners: set[Listener] = set()
        self._lines: dict[str, _Line] = {}
        self._looking: asyncio.Task | None = None
        self._opening: asyncio.Task | None = None
        self._retry_at = NEVER
        # The regular session of the day they were read on, and at what minute
        self._hours: TradingSession | None = None
        self._day: date | None = None
        self._hours_read = 0
        # The live values of each minute, by market and field, and the last of
        # each, which the next minute starts with
        self._live: dict[int, dict[tuple[Market, str], float]] = {}
        self._latest: dict[tuple[Market, str], float] = {}
        # The minute in progress, the last message of one, when a message was
        # last sent, and whether somebody who came later waits for one
        self._minute: int | None = None
        self._message: dict | None = None
        self._sent = NEVER
        self._newcomer = False
        # Whether IB is there, and its Level 1 lines requested again
        self._up = self.ib.isConnected()
        subscriptions.on_reopen.append(self.reopen)
        self.ib.errorEvent += self._on_error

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
        self._up = False
        self._latest.clear()
        self._no_line.clear()
        self._no_history.clear()
        self._unknown.clear()
        for line in self._lines.values():
            line.since = None
        if self._opening is not None:
            self._opening.cancel()

    def reopen(self):
        """IB is back and the lines requested again: listen to the new
        tickers."""
        self._up = True
        self._retry_at = NEVER
        for line in self._lines.values():
            line.ticker.updateEvent -= line.handler
            ticker = self.subscriptions.level_1_of(line.contract)
            assert ticker is not None, "a held line has a ticker"
            line.ticker = ticker
            line.ticker.updateEvent += line.handler
            line.since = self.now()

    def stop(self):
        """Let go of everything."""
        self._listeners.clear()
        self._close()
        for task in self._asking.values():
            task.cancel()

    def _close(self):
        for task in (self._looking, self._opening):
            if task is not None:
                task.cancel()
        self._looking = self._opening = None
        for line in self._lines.values():
            line.ticker.updateEvent -= line.handler
            self.subscriptions.release_level_1(line.contract)
        self._lines.clear()
        self._no_line.clear()
        self._latest.clear()
        self._minute = self._message = None
        self._retry_at = NEVER

    def _on_error(self, req_id: int, code: int, message: str, contract: Contract | None):
        """IB refused an index's data: the notice says so."""
        symbol = contract.symbol if contract is not None else None
        if symbol not in SYMBOLS or not _refuses(code, message):
            return
        log.warning("No market data for %s: error %s, %s", symbol, code, message)
        # 162 is the history's alone
        line = code != 162 and self._listeners
        (self._no_line if line else self._no_history).add(symbol)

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
        if self.now().astimezone(ET).date() != self._day:
            await self._read_hours()
        now = self.now()
        self._turn(now)
        self._send_progress(now)
        # They're kept once IB has told them: until then, the fixed ones
        if self._up and _minute_of(now) != self._hours_read:
            await self._read_hours()
        missing = [i for i in STREAMED if i.symbol not in self._lines.keys() | self._unknown]
        opening = self._opening is not None and not self._opening.done()
        if self._up and missing and not opening and now >= self._retry_at:
            self._retry_at = now + RETRY
            self._opening = asyncio.create_task(self._open(missing))

    async def _read_hours(self):
        now = self.now()
        day = now.astimezone(ET).date()
        self._hours = await self.clock.regular_session(day)
        self._hours_read = _minute_of(now)
        if day != self._day:
            self._day = day
            midnight = datetime.combine(day, time(), ET).timestamp()
            self._live = {at: heard for at, heard in self._live.items() if at >= midnight}

    async def _open(self, indices: list[InternalIndex]):
        await asyncio.gather(*(self._open_line(index) for index in indices))

    async def _open_line(self, index: InternalIndex):
        try:
            contract = await self.contracts.internal(index.symbol, index.market)
        except UnknownTicker as error:
            log.warning("Not following %s: %s", index.symbol, error)
            self._unknown.add(index.symbol)
            return
        except ConnectionError as error:
            log.warning("Not following %s: %s", index.symbol, error)
            return
        if not self._up:
            return
        handler = partial(self._on_update, index)
        ticker = self.subscriptions.hold_level_1(contract)
        ticker.updateEvent += handler
        line = self._lines[index.symbol] = _Line(contract, ticker, handler)
        line.since = self.now()

    def _on_update(self, index: InternalIndex, ticker: Ticker):
        """IB sent something of an index: keep its values, if it's in the
        session (the pre-market's mean nothing)."""
        now = self.now()
        for sent, field in index.fields.items():
            value = _reading(field, getattr(ticker, sent))
            if value is None:
                continue
            # The subscription is there after all
            self._no_line.discard(index.symbol)
            if self._open_at(now):
                self._latest[index.market, field] = value
                self._live.setdefault(_minute_of(now), {})[index.market, field] = value

    def _open_at(self, at: datetime) -> bool:
        return self._hours is not None and self._hours.start <= at < self._hours.end

    def _turn(self, now: datetime):
        """If a minute ended since the last look, send it as it was left and
        start the one in progress, if any, with the last values."""
        minute = _minute_of(now) if self._open_at(now) else None
        if minute == self._minute:
            return
        ended, self._minute = self._minute, minute
        if ended is not None:
            self._send(self._build(ended, closed=True), now)
        if minute is None:
            self._latest.clear()
        else:
            self._live[minute] = self._latest | self._live.get(minute, {})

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
        told = self._message is not None and self._message["notice"] is not None
        if message["notice"] is None and not told and _is_empty(message["minute"]):
            return
        self._message = message
        self._newcomer = False
        self._send(message, now)

    def _build(self, at: int, closed: bool) -> dict:
        return {
            "type": "internals",
            "minute": self._minute_at(at, self._day),
            "closed": closed,
            "recorded_from": None,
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
        times = [time for time in times if opens <= time < closes]
        half = int(datetime.combine(day, HALF_DAY_CLOSE, ET).timestamp())
        if day < today and times and times[-1] < half:
            # IB doesn't list a past day's hours
            closes = half
        return {
            "session": day.isoformat(),
            "open": opens,
            "close": closes,
            "minutes": [self._minute_at(time, asked_for) for time in times],
            "recorded_from": None,
            "notice": None if whole else self._notice(),
        }

    def _notice(self) -> Notice | None:
        if not self._up:
            return "disconnected"
        return "subscription" if self._no_history or self._no_line else None

    def _minute_at(self, at: int, day: date | None) -> dict:
        """The minute that starts at `at`, with the history asked for as day's:
        the live value of each field, or the bar's if there's none or IB gave
        the bar once the minute had ended."""
        minute: dict = {"time": at} | {market: dict.fromkeys(FIELDS) for market in MARKETS}
        live = self._live.get(at, {})
        for index in STREAMED:
            history = self._histories.get((index.symbol, day), NO_HISTORY)
            for field in index.fields.values():
                value = live.get((index.market, field))
                if value is None or at < _minute_of(history.through):
                    value = history.closes.get(at, value)
                minute[index.market][field] = value
        return minute

    def _followed(self, index: InternalIndex, history: _History) -> bool:
        """Whether the live values go on from where the history ends."""
        line = self._lines.get(index.symbol)
        return (
            bool(history.closes)
            and line is not None
            and line.since is not None
            and index.symbol not in self._no_line
            and _minute_of(line.since) <= _minute_of(history.through)
        )

    async def _history(self, index: InternalIndex, day: date, close: datetime) -> _History:
        """The index's history of a session that ends at close: the one kept
        if it's up to date, or as far as it goes if IB can't give it."""
        key = (index.symbol, day)
        kept = self._histories.get(key, NO_HISTORY)
        recent = self.now() - kept.asked < RECENT
        if not self._up or recent or _whole(kept, close) or self._followed(index, kept):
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
            self._no_history.discard(index.symbol)
            history = _History({t: c for t, c in closes.items() if c is not None}, asked, asked)
        else:
            # ib_async answers an error with no bars: what there was stays
            history = self._histories.get(key, NO_HISTORY)._replace(asked=asked)
        self._histories[key] = history
        return history
