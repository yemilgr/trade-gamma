"""The companion's journal (spec 57, ADR 0024): each recommendation in SQLite,
what the price did after it, from 1-minute candles, and whether the user found
it useful. Never a quantity, an average price or a P&L."""

import asyncio
import logging
import sqlite3
from collections.abc import Callable
from datetime import date, datetime, timedelta

from pydantic import BaseModel

from .candles import CLOSE, CandleCache
from .contracts import UnknownTicker
from .models import ET
from .store import Store

log = logging.getLogger(__name__)

# The columns the page doesn't get
_OWN = ("session_date", "settled")
# The least between two looks at the candles, which ask IB for them
SETTLE_EVERY = timedelta(minutes=5)
CANDLE_SECONDS = 60


class Mark(BaseModel):
    useful: bool | None


def _price_at(candles: list[dict], instant: float, complete: bool, close: float) -> float | None:
    """The close of the candle instant falls in; None if the candles don't
    reach it, or it is past the session's close."""
    reached = complete or bool(candles) and candles[-1]["time"] + CANDLE_SECONDS > instant
    if instant >= close or not reached:
        return None
    return next((one["close"] for one in reversed(candles) if one["time"] <= instant), None)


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


class Journal:
    def __init__(self, store: Store, candles: CandleCache, now: Callable[[], datetime]):
        self.store = store
        self.candles = candles
        self.now = now
        self._settling: asyncio.Task | None = None
        self._settled_at: datetime | None = None

    async def record(
        self,
        recommendations: list[dict],
        *,
        symbol: str,
        price: float | None,
        at: datetime,
        woken_by: str,
        model: str,
        stale: bool,
        account_only: bool,
    ) -> list[int | None]:
        """Record what was recommended of symbol at an instant, and return
        their ids: None for each if they couldn't be written."""
        shared = {
            "session_date": at.astimezone(ET).date().isoformat(),
            "time": int(at.timestamp() * 1000),
            "symbol": symbol,
            "price": price,
            "woken_by": woken_by,
            "model": model,
            "stale": stale,
            "account_only": account_only,
        }
        try:
            return await self.store.record_recommendations([shared | one for one in recommendations])
        except (OSError, sqlite3.Error) as error:
            log.warning("The companion's recommendations couldn't be recorded: %s", error)
            return [None] * len(recommendations)

    async def today(self) -> list[dict]:
        """The day's (ET) recommendations, the newest first."""
        rows = await self.store.recommendations(self.now().astimezone(ET).date())
        return [
            {key: value for key, value in row.items() if key not in _OWN}
            | {
                "stale": bool(row["stale"]),
                "account_only": bool(row["account_only"]),
                "useful": None if row["useful"] is None else bool(row["useful"]),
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

    async def _settle(self):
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

    async def _settle_session(self, symbol: str, session: date, rows: list[dict]):
        close = datetime.combine(session, CLOSE, ET)
        bars = await self.candles.candles(symbol, "1m", session)
        candles = [
            one
            for one in bars
            if not one.get("premarket") and datetime.fromtimestamp(one["time"], ET).date() == session
        ]
        # Whether the cache holds the whole session: while it doesn't, its
        # last candle may still be forming
        cover = await self.store.cover(symbol.strip().upper(), "1m")
        complete = cover is not None and cover.through >= close
        if not complete:
            candles = candles[:-1]
        for row in rows:
            at = row["time"] / 1000
            outcome = {
                "price_15": _price_at(candles, at + 15 * 60, complete, close.timestamp()),
                "price_60": _price_at(candles, at + 60 * 60, complete, close.timestamp()),
                "first_touch": _first_touch(row, candles, complete),
            }
            known = {key: value for key, value in outcome.items() if value is not None}
            await self.store.update_recommendation(row["id"], known | {"settled": complete})
