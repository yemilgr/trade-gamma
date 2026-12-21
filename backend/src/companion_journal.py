"""The companion's journal (spec 57, ADR 0024): each recommendation in SQLite,
what the price did after it, from 1-minute candles, and whether the user found
it useful; and each call, with a recommendation or without (spec 70). Never a
quantity, an average price or a P&L."""

import asyncio
import json
import logging
import sqlite3
from collections.abc import Callable, Collection
from datetime import date, datetime, time, timedelta

from pydantic import BaseModel

from .candles import CandleCache, NoCandles
from .contracts import UnknownTicker
from .models import ET
from .store import Store

log = logging.getLogger(__name__)

# The columns the page doesn't get
_OWN = ("session_date", "settled", "held_side", "held_premium", "held_at_average")
# The least between two looks at the candles, which ask IB for them
SETTLE_EVERY = timedelta(minutes=5)
CANDLE_SECONDS = 60
# The playbook's S4: by then options are closed, and by then shares
S4_OPTIONS = time(15, 30)
S4_SHARES = time(15, 55)
ATR_PERIOD = 14


def _stored(invalidation: dict | None) -> str:
    """The invalidation as its column keeps it: its JSON, or nothing."""
    return json.dumps(invalidation) if invalidation else ""


def read_invalidation(invalidation: str) -> dict | str | None:
    """The invalidation a column holds; a row from before it was data has its
    words alone."""
    if invalidation.startswith("{"):
        return json.loads(invalidation)
    return invalidation or None


class Mark(BaseModel):
    useful: bool | None


def _price_at(candles: list[dict], instant: float, complete: bool, end: float) -> float | None:
    """The close of the candle instant falls in; None if the candles don't
    reach it, or it is past the session's end."""
    reached = complete or bool(candles) and candles[-1]["time"] + CANDLE_SECONDS > instant
    if instant >= end or not reached:
        return None
    return next((one["close"] for one in reversed(candles) if one["time"] <= instant), None)


def _last_said(row: dict) -> int:
    return row["last_time"] or row["time"]


def _repeats(recommendations: list[dict], made: list[dict], executed: list[int]) -> list[dict | None]:
    """For each recommendation, the one of `made` it repeats, or None: the same
    action and rule as what was last said of the same holding (of none, for an
    entry), with no execution of the ticker since. The price doesn't count."""
    left = list(made)
    last: dict[str | None, int] = {}
    for row in made:
        last[row["holding"]] = max(_last_said(row), last.get(row["holding"], 0))
    found = []
    for one in recommendations:
        row = next(
            (
                row
                for row in left
                if (row["holding"], row["action"], row["rule"]) == (one["holding"], one["action"], one["rule"])
                and _last_said(row) == last[row["holding"]]
                and not any(at >= _last_said(row) // 1000 for at in executed)
            ),
            None,
        )
        if row is not None:
            left.remove(row)
        found.append(row)
    return found


def _first_touch(row: dict, candles: list[dict], complete: bool) -> str | None:
    """Which of the stop and the target the price touched first, `both` if one
    candle did, `neither` once the session is over; None while it isn't known
    or if they are not the two sides of the ticker's price (an option's)."""
    price, stop, target = row["price"], row["stop"], row["target"]
    if price is None or stop is None or target is None or not min(stop, target) < price < max(stop, target):
        return None
    long = target > stop
    # From the first whole candle after it
    for one in candles:
        if one["time"] < row["time"] / 1000:
            continue
        hit_target = one["high"] >= target if long else one["low"] <= target
        hit_stop = one["low"] <= stop if long else one["high"] >= stop
        if hit_target or hit_stop:
            return "both" if hit_target and hit_stop else "target" if hit_target else "stop"
    return "neither" if complete else None


def _atr(daily: list[dict], session: date) -> float | None:
    """The daily ATR as of the close before session, as the page's (and
    TradingView's ta.atr(14)); None with fewer than 15 daily candles."""
    bars = [one for one in daily if datetime.fromtimestamp(one["time"], ET).date() < session]
    if len(bars) <= ATR_PERIOD:
        return None
    ranges = [
        max(bar["high"] - bar["low"], abs(bar["high"] - before["close"]), abs(bar["low"] - before["close"]))
        for before, bar in zip(bars, bars[1:])
    ]
    value = sum(ranges[:ATR_PERIOD]) / ATR_PERIOD
    for one in ranges[ATR_PERIOD:]:
        value = (value * (ATR_PERIOD - 1) + one) / ATR_PERIOD
    return value


def _protective(row: dict, stop: float | None) -> float | None:
    """The stop, if it is on the losing side of the price then."""
    if stop is None or (row["price"] - stop) * _sign(row) <= 0:
        return None
    return stop


def _sign(row: dict) -> int:
    return 1 if row["held_side"] == "long" else -1


def _exit(row: dict, candles: list[dict], until: float, stop: float | None, target: float | None) -> float | None:
    """Where a holding with these exits would have been left by until: at the
    one touched first (the stop if a candle touched both), else at the price
    then. None without a candle after the recommendation."""
    long = row["held_side"] == "long"
    price = None
    # From the first whole candle after it
    for one in candles:
        if not row["time"] / 1000 <= one["time"] < until:
            continue
        if stop is not None and (one["low"] <= stop if long else one["high"] >= stop):
            return stop
        if target is not None and (one["high"] >= target if long else one["low"] <= target):
            return target
        price = one["close"]
    return price


def _horizon(row: dict, minutes: int, end: float) -> float:
    """When a measure of so many minutes stops: then, at S4's hour of what is
    held if it comes first, or at the session's end."""
    at = row["time"] / 1000
    hour = S4_OPTIONS if row["held_option"] else S4_SHARES
    s4 = datetime.combine(date.fromisoformat(row["session_date"]), hour, ET).timestamp()
    return min(at + minutes * 60, end, s4 if at < s4 else end)


def _measurable(row: dict) -> bool:
    """Whether the row's action on a holding can be measured: not with an exit
    at the average price, which isn't known, so neither is what keeping it
    would have done; and a new stop has to be a price of the ticker on the
    losing side of it."""
    if row["held_side"] is None or row["price"] is None or row["held_at_average"]:
        return False
    if row["action"] != "Move stop":
        return True
    return not row["held_premium"] and _protective(row, row["stop"]) is not None


def _management(row: dict, candles: list[dict], end: float, complete: bool, atr: float | None) -> dict:
    """What the action saved (positive) or cost against keeping the holding,
    at 15 and at 60 minutes, in R from the price then to the holding's stop, or
    in the daily ATR with no stop; {} until the 60 minutes are in."""
    reached = complete or bool(candles) and candles[-1]["time"] + CANDLE_SECONDS >= _horizon(row, 60, end)
    if not reached or not _measurable(row):
        return {}
    stop = _protective(row, row["held_stop"])
    unit = atr if stop is None else abs(row["price"] - stop)
    if not unit:
        return {}
    found = {}
    for minutes in (15, 60):
        until = _horizon(row, minutes, end)
        if row["action"] == "Move stop":
            target = row["held_target"] if row["held_target"] is not None else row["target"]
            kept = _exit(row, candles, until, stop, target)
            done = _exit(row, candles, until, row["stop"], target)
        else:
            kept = _exit(row, candles, until, stop, row["held_target"])
            done = row["price"]
        if kept is None or done is None:
            return {}
        saved = (done - kept) * _sign(row) / unit
        found[f"management_{minutes}"] = round(saved * (0.5 if row["action"] == "Take partial" else 1), 4)
    return found | {"management_atr": stop is None}


class Journal:
    def __init__(self, store: Store, candles: CandleCache, now: Callable[[], datetime]):
        self.store = store
        self.candles = candles
        self.now = now
        self._settling: asyncio.Task | None = None
        self._settled_at: datetime | None = None
        # The automatic calls made since the backend started, by ET day: what
        # holds the day's cap if the table can't be written or read
        self._automatic: dict[date, int] = {}

    async def record(
        self,
        recommendations: list[dict],
        *,
        symbol: str,
        price: float | None,
        at: datetime,
        woken_by: str,
        model: str,
        call_id: int | None,
        stale: bool,
        account_only: bool,
        executed: list[int] | None,
        new: Collection[int] = (),
    ) -> list[tuple[int | None, dict | None]]:
        """Record what was recommended of symbol at an instant. For each, its id
        (None if it couldn't be written) and, if it repeats one already made
        (spec 70), that row as it now is: no other is written. `executed` are
        the times (Unix s) of the day's executions of the ticker; None if they
        aren't known, when nothing is taken to be a repeat. Those at the `new`
        places repeat none."""
        said = {
            "session_date": at.astimezone(ET).date().isoformat(),
            "time": int(at.timestamp() * 1000),
        }
        shared = {
            **said,
            "symbol": symbol,
            "price": price,
            "woken_by": woken_by,
            "model": model,
            "call_id": call_id,
            "stale": stale,
            "account_only": account_only,
        }
        try:
            repeats = [None] * len(recommendations)
            if executed is not None:
                made = await self._of_ticker(symbol, at.astimezone(ET).date())
                repeats = _repeats(recommendations, made, executed)
                repeats = [None if i in new else row for i, row in enumerate(repeats)]
            for one, row in zip(recommendations, repeats, strict=True):
                if row is None:
                    continue
                changed = {"times": row["times"] + 1, "last_time": said["time"], "why": one["why"]}
                row.update(changed)
                await self.store.update_recommendation(row["id"], changed)
            new = [shared | one | {"invalidation": _stored(one["invalidation"])} for one, row in zip(recommendations, repeats, strict=True) if row is None]
            ids = iter(await self.store.record_recommendations(new))
        except (OSError, sqlite3.Error) as error:
            log.warning("The companion's recommendations couldn't be recorded: %s", error)
            return [(None, None)] * len(recommendations)
        return [(next(ids), None) if row is None else (row["id"], row) for row in repeats]

    async def executions(self) -> list[dict] | None:
        """The day's (ET) executions; None if they can't be read."""
        try:
            return await self.store.executions(self.now().astimezone(ET).date())
        except (OSError, sqlite3.Error) as error:
            log.warning("The day's executions couldn't be read: %s", error)
            return None

    async def first_of_the_last(self, symbol: str, count: int) -> int | None:
        """When the oldest of the ticker's last `count` recommendations of the
        day was first made (Unix s); None with none."""
        try:
            made = await self._of_ticker(symbol, self.now().astimezone(ET).date())
        except (OSError, sqlite3.Error) as error:
            log.warning("The companion's recommendations couldn't be read: %s", error)
            return None
        last = sorted(made, key=_last_said, reverse=True)[:count]
        return min((row["time"] // 1000 for row in last), default=None)

    async def _of_ticker(self, symbol: str, session: date) -> list[dict]:
        return [row for row in await self.store.recommendations(session) if row["symbol"] == symbol]

    async def start_call(
        self,
        *,
        symbol: str,
        price: float | None,
        at: datetime,
        woken_by: str,
        model: str,
        asked: bool,
        in_words: bool,
        bench: bool = False,
    ) -> int | None:
        """Record a call about to be made, so that it counts though it never
        ends; None if it couldn't be written."""
        session = at.astimezone(ET).date()
        if not asked:
            self._automatic[session] = self._automatic.get(session, 0) + 1
        row = {
            "session_date": session.isoformat(),
            "time": int(at.timestamp() * 1000),
            "symbol": symbol,
            "price": price,
            "woken_by": woken_by,
            "model": model,
            "asked": asked,
            "in_words": in_words,
            "bench": bench,
        }
        try:
            return await self.store.record_call(row)
        except (OSError, sqlite3.Error) as error:
            log.warning("The companion's call couldn't be recorded: %s", error)
            return None

    async def finish_call(
        self,
        call_id: int | None,
        *,
        latency: float,
        recommendations: int = 0,
        reason: str = "",
        waits: list[dict] | None = None,
        repeated: list[int] | None = None,
        error: str | None = None,
    ):
        """What a call came to, after latency seconds."""
        if call_id is None:
            return
        values = {
            "latency_ms": round(latency * 1000),
            "recommendations": recommendations,
            "reason": reason,
            "waits": json.dumps(waits or []),
            "repeated": json.dumps(repeated or []),
            "error": error,
        }
        try:
            await self.store.update_call(call_id, values)
        except (OSError, sqlite3.Error) as failure:
            log.warning("What came of the companion's call couldn't be recorded: %s", failure)

    async def automatic_calls(self) -> int:
        """The day's (ET) calls the user didn't ask for."""
        session = self.now().astimezone(ET).date()
        made = self._automatic.get(session, 0)
        try:
            return max(made, await self.store.automatic_calls(session))
        except (OSError, sqlite3.Error) as error:
            log.warning("The companion's calls couldn't be counted: %s", error)
            return made

    async def calls(self) -> list[dict]:
        """The day's (ET) calls, the newest first; the test bench's aren't the day's."""
        rows = await self.store.calls(self.now().astimezone(ET).date())
        return [
            {key: value for key, value in row.items() if key not in ("session_date", "bench")}
            | {
                "waits": json.loads(row["waits"]),
                "repeated": json.loads(row["repeated"]),
                "asked": bool(row["asked"]),
                "in_words": bool(row["in_words"]),
            }
            for row in rows
        ]

    async def today(self) -> list[dict]:
        """The day's (ET) recommendations, the newest first."""
        rows = await self.store.recommendations(self.now().astimezone(ET).date())
        return [
            {key: value for key, value in row.items() if key not in _OWN}
            | {
                "invalidation": read_invalidation(row["invalidation"]),
                "stale": bool(row["stale"]),
                "account_only": bool(row["account_only"]),
                "useful": None if row["useful"] is None else bool(row["useful"]),
                "held_option": None if row["held_option"] is None else bool(row["held_option"]),
                "management_atr": None if row["management_atr"] is None else bool(row["management_atr"]),
            }
            for row in rows
        ]

    async def mark(self, recommendation_id: int, useful: bool | None) -> bool:
        return await self.store.update_recommendation(recommendation_id, {"useful": useful})

    def settle_soon(self):
        """Work out, aside, what the candles now tell of the outcomes."""
        if self._settling and not self._settling.done():
            return
        if self._settled_at and self.now() - self._settled_at < SETTLE_EVERY:
            return
        self._settling = asyncio.create_task(self._settle())

    def stop(self):
        if self._settling:
            self._settling.cancel()

    async def _settle(self):
        try:
            await self._settle_due()
        except (OSError, sqlite3.Error) as error:
            log.warning("The companion's outcomes couldn't be worked out: %s", error)

    async def _settle_due(self):
        # Only those with something to learn: 15 minutes have passed
        due = (self.now() - timedelta(minutes=15)).timestamp() * 1000
        sessions: dict[tuple[str, str], list[dict]] = {}
        for row in await self.store.unsettled_recommendations():
            if row["time"] <= due:
                sessions.setdefault((row["symbol"], row["session_date"]), []).append(row)
        if not sessions:
            return
        self._settled_at = self.now()
        for (symbol, session), rows in sessions.items():
            try:
                await self._settle_session(symbol, date.fromisoformat(session), rows)
            except (ConnectionError, UnknownTicker, OSError, sqlite3.Error) as error:
                log.warning("What %s did after the %s recommendations isn't known yet: %s", symbol, session, error)

    async def _daily_atr(self, symbol: str, session: date) -> float | None:
        try:
            return _atr(await self.candles.daily(symbol, session), session)
        except NoCandles:
            return None

    async def _settle_session(self, symbol: str, session: date, rows: list[dict]):
        candles, end, complete = await self.candles.session_minutes(symbol, session)
        # Only what has no stop to measure by needs it
        atr = None
        if any(_measurable(row) and _protective(row, row["held_stop"]) is None for row in rows):
            atr = await self._daily_atr(symbol, session)
        for row in rows:
            at = row["time"] / 1000
            outcome = {
                "price_15": _price_at(candles, at + 15 * 60, complete, end),
                "price_60": _price_at(candles, at + 60 * 60, complete, end),
                "first_touch": _first_touch(row, candles, complete),
            }
            known = {key: value for key, value in outcome.items() if value is not None}
            known |= _management(row, candles, end, complete, atr)
            await self.store.update_recommendation(row["id"], known | {"settled": complete})
