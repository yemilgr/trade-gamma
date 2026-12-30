"""The trading journal (spec 77, ADR 0038): keeps every execution of the
account, and what can't be known later of its Round Trips: what the first stop
risked, how an expired option settled, and where the executions kept don't add
up to what the account holds. The trades are worked out by `round_trips`.

Everything runs in one task, woken (`wake`) by the executions, the account's
messages and each answer to `reqExecutions`: it takes what's new, looks at the
stops, and compares with the account."""

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Literal

from ib_async import IB, Contract, Fill
from pydantic import BaseModel, Field

from .account import TRAIL_TYPES, _contract_fields, _number
from .contracts import FutureInfo
from .fills import executed_at
from .models import ET, multiplier
from .protective import kind_of, kind_of_row, underlying_stop_of
from .round_trips import SAME, Execution, Expiry, Gap, RoundTrip, revision_of, round_trips, told
from .store import Store

log = logging.getLogger(__name__)

# Not trades of their own: a combination (its legs come apart) and a currency exchange
SKIPPED = frozenset({"BAG", "CASH"})
# How long the account must hold something else than the executions add up to:
# IB sends the execution and the holding apart
GAP_SECONDS = 120
# After the close, when an option that expired is looked at
SETTLE_AFTER = timedelta(minutes=15)
# Between two tries at what IB didn't answer, and how many for a delta
RETRY_SECONDS = 60
DELTA_TRIES = 5
# Their monthly options settle at the open's price, which isn't the close
AM_SETTLED = frozenset({"SPX", "NDX", "RUT", "VIX"})

Setup = Literal["E1", "E2", "E3", "E4", "none"]


class SetupChoice(BaseModel):
    """The setup of a trade: the one the page detected, or the user's."""

    setup: Setup
    detected: bool = False


class Movement(BaseModel):
    """A deposit (over 0) or a withdrawal (under 0), in dollars, as its day starts."""

    date: date
    amount: float = Field(allow_inf_nan=False)


class Capital(BaseModel):
    """What the user says the account had as the journal began, and what has
    moved in and out since (spec 82)."""

    # Of the account the page shows: another may have connected meanwhile
    mode: Literal["paper", "live"]
    starting: float = Field(gt=0, allow_inf_nan=False)
    movements: list[Movement] = Field(default=[], max_length=1000)


class CapitalRefused(ValueError):
    """The capital entered can't be: why."""


@dataclass(frozen=True)
class DayTrade:
    """A trade closed today, as the Trading Brake looks at it (spec 80)."""

    closed: datetime
    # Net; None until IB's reports are in
    pnl: float | None
    risk: float | None


def close_of(day: date) -> datetime:
    """When the regular hours of a day end: 13:00 on NYSE's half days, as
    `time.ts` has them, else 16:00."""
    thanksgiving = day.month == 11 and 23 <= day.day <= 29 and day.weekday() == 4
    half = thanksgiving or (day.month, day.day) in ((7, 3), (12, 24))
    return datetime.combine(day, time(13 if half else 16), ET)


class TradeJournal:
    def __init__(
        self,
        ib: IB,
        store: Store,
        account: Callable[[], dict | None],
        notify: Callable[[dict], None],
        now: Callable[[], datetime],
        underlying_price: Callable[[str, datetime], Awaitable[float | None]],
        # Of an option by its conId, and what an Open sent was reckoned to lose
        delta: Callable[[int], Awaitable[float | None]],
        loss_sent: Callable[[int], float | None],
        future_info: Callable[[Contract], FutureInfo | None] = lambda contract: None,
    ):
        self.ib = ib
        self.store = store
        # The last account message
        self.account = account
        self.notify = notify
        self.now = now
        self.underlying_price = underlying_price
        self.delta = delta
        self.loss_sent = loss_sent
        self.future_info = future_info
        # The account whose journal is loaded, and what it keeps
        self._account: str | None = None
        self._executions: dict[str, Execution] = {}
        self._gaps: list[Gap] = []
        self._expiries: list[Expiry] = []
        self._risks: dict[str, list[tuple[float, float]]] = {}
        self._setups: dict[str, tuple[str | None, str | None]] = {}
        # What the user says it had at the start, and its movements
        self._capital: tuple[float, list[Movement]] | None = None
        self._trips: list[RoundTrip] | None = None
        # What `closed_today` and `opened_today` give, and of which day
        self._day: tuple[date, list[DayTrade], set[int | str]] | None = None
        # Executions heard, and the order (client, id) of each, by its id
        # without the revision: what links an entry to its Bracket's legs
        self._heard: list[Fill] = []
        self._order_of: dict[str, tuple[int, int]] = {}
        # Whether IB has answered with the day's executions on this connection
        self._answered = False
        # The executions heard, counted, and up to which they are kept
        self._hearings = 0
        self._kept_to = 0
        # What doesn't add up: (held, ours) and since when, by conId
        self._off: dict[int, tuple[tuple[float, float], datetime]] = {}
        # When something IB didn't answer may be asked again, and the tries
        self._again: dict[str, tuple[datetime, int]] = {}
        self._changed = False
        self._woken = asyncio.Event()
        self._task: asyncio.Task | None = None
        self._lock = asyncio.Lock()

    def start(self):
        self.ib.execDetailsEvent += self._on_execution
        self.ib.commissionReportEvent += self._on_execution
        self._task = asyncio.create_task(self._run())

    def stop(self):
        self.ib.execDetailsEvent -= self._on_execution
        self.ib.commissionReportEvent -= self._on_execution
        if self._task:
            self._task.cancel()
            self._task = None

    def wake(self):
        self._woken.set()

    def on_executions(self):
        """IB has answered with the day's executions: none is missing."""
        if not self._answered:
            self._answered = True
            self._hearings += 1
        self.wake()

    def interrupt(self):
        """IB dropped: what happens meanwhile is only known once it answers again."""
        self._answered = False
        self._off.clear()

    def _on_execution(self, trade, fill, *_):
        self._heard.append(fill)
        self._hearings += 1
        self.wake()

    def current(self) -> bool:
        """Whether every execution of the day that IB has told of is kept."""
        return self._answered and self._kept_to == self._hearings and self._here()

    def _here(self) -> bool:
        """Whether the journal loaded is the connected account's."""
        return self._account is not None and self._account in self.ib.managedAccounts()[:1]

    def _is_today(self, at: float) -> bool:
        return datetime.fromtimestamp(at, ET).date() == self.now().astimezone(ET).date()

    def closed_today(self) -> list[DayTrade]:
        """The trades closed today, by their close; not the incomplete ones,
        whose P&L will never be known."""
        return self._of_today()[0]

    def opened_today(self) -> set[int | str]:
        """The orders that have entered something today, adding to what was
        held too: by IB's id, or by the execution's where it isn't known."""
        return self._of_today()[1]

    def _of_today(self) -> tuple[list[DayTrade], set[int | str]]:
        if not self._here():
            return [], set()
        today = self.now().astimezone(ET).date()
        if self._day is None or self._day[0] != today:
            self._day = (today, self._closed_today(), self._opened_today())
        return self._day[1:]

    def _closed_today(self) -> list[DayTrade]:
        closed = [t for t in self._all() if t.closed and not t.incomplete and self._is_today(t.closed)]
        trades = []
        for trip in sorted(closed, key=lambda t: t.closed or 0):
            told_as = self._told(trip)
            closed_at = datetime.fromtimestamp(trip.closed or 0, ET)
            trades.append(DayTrade(closed_at, told_as["pnl"], told_as["risk"]))
        return trades

    def _opened_today(self) -> set[int | str]:
        entered = {entry.removesuffix(":r") for trip in self._all() for entry, _, _ in trip.entries}
        return {
            execution.perm_id or base
            for execution in self._executions.values()
            if self._is_today(execution.time) and (base := revision_of(execution.exec_id)[0]) in entered
        }

    async def told(self) -> dict:
        """The trades of the connected account, or of the last one connected;
        `mode` is None while none has been."""
        async with self._lock:
            await self._load()
            trips = [self._told(trip) for trip in self._all()]
        return {"mode": self._mode(), "trades": trips}

    def _mode(self) -> Literal["paper", "live"] | None:
        return None if self._account is None else "paper" if self._account.startswith("D") else "live"

    async def capital(self) -> dict:
        """The capital the user entered for the account (`starting` None with
        none), the journal's first day, which movements can't be before, and
        the starting capital proposed."""
        async with self._lock:
            await self._load()
            starting, movements = self._capital or (None, [])
            first = self._first_day()
            return {
                "mode": self._mode(),
                "first_day": first and first.isoformat(),
                "starting": starting,
                "movements": [movement.model_dump(mode="json") for movement in movements],
                "proposed": self._proposed(),
            }

    async def set_capital(self, capital: Capital):
        """Keep the account's capital, in place of what it had. Raises
        CapitalRefused."""
        async with self._lock:
            await self._load()
            if self._account is None or self._mode() != capital.mode:
                raise CapitalRefused("Another account is connected: open the journal again")
            first, today = self._first_day(), self.now().astimezone(ET).date()
            for movement in capital.movements:
                if movement.amount == 0:
                    raise CapitalRefused("The amount must be over 0")
                if movement.date > today:
                    raise CapitalRefused("A deposit or withdrawal can't be in the future")
                if first is None or movement.date < first:
                    raise CapitalRefused(
                        "Nothing before the journal's first day: it is part of the starting capital"
                    )
            movements = sorted(capital.movements, key=lambda movement: movement.date)
            rows = json.dumps([[movement.date.isoformat(), movement.amount] for movement in movements])
            await self.store.save_journal("capital", self._account, capital.starting, rows)
            self._capital = (capital.starting, movements)
        self.notify({"type": "trading_journal"})

    def _first_day(self) -> date | None:
        """The ET date of the first thing the journal knows of; None while empty."""
        times = [*(e.time for e in self._executions.values()), *(gap.time for gap in self._gaps)]
        return datetime.fromtimestamp(min(times), ET).date() if times else None

    def _proposed(self) -> float | None:
        """What the account had as the journal began, had nothing moved in or
        out: its net liquidation less the journal's P&L and what is open. None
        if IB hasn't told all of it."""
        message = self.account()
        if not message or not message["available"] or message["stale"] or message["account"] != self._account:
            return None
        amounts = [row["unrealized"] for row in message["positions"] if row["qty"]]
        # What a trade still held has realized is in the net liquidation too
        amounts += [trip.pnl for trip in self._all() if not trip.incomplete]
        if message["net_liquidation"] is None or None in amounts:
            return None
        proposed = round(message["net_liquidation"] - sum(amounts), 2)
        return proposed if proposed > 0 else None

    async def set_setup(self, trip_id: str, choice: SetupChoice) -> bool:
        """Keep a trade's setup, and whether there is such a trade. One
        detected doesn't take the place of another, nor of the user's."""
        async with self._lock:
            await self._load()
            if all(trip.id != trip_id for trip in self._all()):
                return False
            detected, chosen = self._setups.get(trip_id, (None, None))
            if choice.detected:
                detected = detected or choice.setup
            else:
                chosen = choice.setup
            assert self._account is not None
            await self.store.save_journal("setup", self._account, trip_id, detected, chosen)
            self._setups[trip_id] = (detected, chosen)
        self.notify({"type": "trading_journal"})
        return True

    # What follows runs with the lock held

    async def _run(self):
        while True:
            await self._woken.wait()
            self._woken.clear()
            try:
                async with self._lock:
                    await self._work()
            except Exception:  # noqa: BLE001 - the next execution or poll tries again
                log.exception("The trading journal could not be brought up to date")
            if self._changed:
                self._changed = False
                self.notify({"type": "trading_journal"})

    async def _work(self):
        await self._load()
        if self._account is None:
            return
        await self._take()
        await self._look_at_stops()
        await self._compare()

    async def _load(self):
        """Read the connected account's journal, once."""
        connected = (self.ib.managedAccounts() or [None])[0]
        if connected is None or connected == self._account:
            return
        kept = await self.store.journal(connected)
        self._executions = {
            row[0]: Execution(row[0], row[1], row[2], json.loads(row[3]), *row[4:]) for row in kept["execution"]
        }
        self._gaps = [Gap(at, con_id, json.loads(contract), qty) for at, con_id, contract, qty in kept["gap"]]
        self._expiries = [Expiry(*row) for row in kept["expiry"]]
        self._risks = {}
        for trip, quantity, dollars in kept["risk"]:
            self._risks.setdefault(trip, []).append((quantity, dollars))
        self._setups = {trip: (detected, chosen) for trip, detected, chosen in kept["setup"]}
        self._capital = None
        for starting, movements in kept["capital"]:
            self._capital = (starting, [Movement(date=day, amount=amount) for day, amount in json.loads(movements)])
        self._off.clear()
        self._again.clear()
        self._trips = self._day = None
        self._account = connected

    def _all(self) -> list[RoundTrip]:
        if self._trips is None:
            self._trips = round_trips(self._executions.values(), self._gaps, self._expiries)
        return self._trips

    def _touch(self):
        self._trips = self._day = None
        self._changed = True

    def _told(self, trip: RoundTrip) -> dict:
        detected, chosen = self._setups.get(trip.id, (None, None))
        risked = sum(dollars for _, dollars in self._risks.get(trip.id, ()))
        risk = round(risked, 2) if risked > 0 and not (trip.incomplete or trip.entry_unknown) else None
        return told(trip, risk, chosen or detected, chosen is not None)

    async def _take(self):
        """Keep the executions not kept yet, and the reports that came since."""
        assert self._account is not None
        heard, self._heard = self._heard, []
        hearings = self._hearings
        for fill in [*self.ib.fills(), *heard]:
            execution = fill.execution
            if execution.acctNumber not in ("", self._account) or fill.contract.secType in SKIPPED:
                continue
            if execution.orderId:
                self._order_of[revision_of(execution.execId)[0]] = (execution.clientId, execution.orderId)
            report = fill.commissionReport
            # A report with no execution id hasn't come yet
            reported = bool(report and report.execId)
            kept = self._executions.get(execution.execId)
            perm_id = execution.permId or (kept.perm_id if kept else None)
            if (
                kept is not None
                and (kept.realized is not None or not reported)
                and kept.perm_id == perm_id
            ):
                continue
            row = kept or self._execution(fill)
            row = Execution(
                row.exec_id, row.time, row.con_id, row.contract, row.action, row.shares, row.price,
                _number(report.commission) if reported else row.commission,
                _number(report.realizedPNL) if reported else row.realized,
                perm_id,
            )  # fmt: skip
            await self.store.save_journal(
                "execution", self._account, row.exec_id, row.time, row.con_id, json.dumps(row.contract),
                row.action, row.shares, row.price, row.commission, row.realized, row.perm_id,
            )  # fmt: skip
            self._executions[row.exec_id] = row
            self._touch()
        self._kept_to = hearings

    def _execution(self, fill: Fill) -> Execution:
        execution, contract = fill.execution, fill.contract
        info = self.future_info(contract)
        return Execution(
            execution.execId,
            executed_at(fill).timestamp(),
            contract.conId,
            {
                **_contract_fields(contract),
                "multiplier": info.point_value if info else multiplier(contract),
                "trading_class": contract.tradingClass,
                **({"contract_month": info.contract_month} if info else {}),
            },
            "BUY" if execution.side == "BOT" else "SELL",
            execution.shares,
            execution.price,
        )

    # What the first stop risked

    async def _look_at_stops(self):
        """Reckon what each quantity entered risks, once it has a stop: moving
        the stop later changes nothing."""
        message = self.account()
        live = message is not None and message["available"] and not message["stale"]
        rows = message["orders"] if live else []
        for trip in self._all():
            if trip.incomplete or trip.entry_unknown:
                continue
            missing = trip.entered - sum(quantity for quantity, _ in self._risks.get(trip.id, ()))
            if missing <= SAME:
                continue
            stops = self._bracket_stops(trip) or (self._stops_among(trip, rows) if trip.closed is None else [])
            if not stops:
                continue
            loss = await self._loss_of(trip, stops, missing)
            if loss is None:
                continue
            assert self._account is not None
            dollars = round(loss * missing, 4)
            await self.store.save_journal("risk", self._account, trip.id, missing, dollars)
            self._risks.setdefault(trip.id, []).append((missing, dollars))
            self._day = None
            self._changed = True

    def _last_order(self, trip: RoundTrip) -> tuple[int, int] | None:
        """The order (client, id) that entered last, if it was heard."""
        return self._order_of.get(trip.entries[-1][0].removesuffix(":r")) if trip.entries else None

    def _bracket_stops(self, trip: RoundTrip) -> list[tuple[bool, float, float]]:
        """The stops born with the trade's last entry, done or not: a trade can
        be over before the account lists them."""
        order = self._last_order(trip)
        if order is None:
            return []
        client, parent = order
        stops = []
        for trade in self.ib.trades():
            leg = trade.order
            if leg.clientId != client or leg.parentId != parent:
                continue
            under = underlying_stop_of(leg, trade.contract.right)
            price = _number(leg.trailStopPrice if leg.orderType in TRAIL_TYPES else leg.auxPrice)
            stops += _stop(kind_of(leg), under, price, leg.totalQuantity)
        return stops

    def _stops_among(self, trip: RoundTrip, rows: list[dict]) -> list[tuple[bool, float, float]]:
        """The stops on the holding that the account lists, whoever sent them.
        A leg whose entry is still to fill protects nothing yet."""
        entering = {row["order_id"] for row in rows if row["con_id"] == trip.con_id and row["order_id"]}
        closing = "SELL" if trip.long else "BUY"
        return [
            stop
            for row in rows
            if row["con_id"] == trip.con_id and row["side"] == closing and row["parent_id"] not in entering
            for stop in _stop(kind_of_row(row), row["underlying_stop"], row["stop"], row["remaining"])
        ]

    async def _loss_of(
        self, trip: RoundTrip, stops: list[tuple[bool, float, float]], quantity: float
    ) -> float | None:
        """What a share or a contract of the last `quantity` entered loses at
        the stops (their mean if several), in dollars; 0 if they were already
        past its entry. None while an underlying stop's can't be reckoned."""
        entry = trip.entry_of_last(quantity)
        if entry is None:
            return None
        size, side = trip.contract["multiplier"], 1 if trip.long else -1
        total = 0.0
        for underlying, price, count in stops:
            loss = (
                await self._loss_at_underlying(trip, entry, price)
                if underlying
                else (entry - price) * side * size
            )
            if loss is None:
                return None
            total += max(loss, 0.0) * count
        return total / sum(count for _, _, count in stops)

    async def _loss_at_underlying(self, trip: RoundTrip, entry: float, stop: float) -> float | None:
        """The Loss per Contract (spec 69): as the Open reckoned it, else the
        delta now by the distance from the underlying's price at the entry."""
        order = self._last_order(trip)
        sent = self.loss_sent(order[1]) if order else None
        if sent is not None:
            return sent
        contract = trip.contract
        key = f"delta:{trip.id}"
        if not self._may_ask(key, DELTA_TRIES):
            return None
        try:
            spot = await self.underlying_price(contract["symbol"], self._entered_at(trip))
            delta = await self.delta(trip.con_id) if spot is not None else None
        except (LookupError, ConnectionError) as error:
            log.warning("The risk of %s can't be reckoned yet: %s", contract["symbol"], error)
            return None
        if spot is None or delta is None:
            return None
        self._again.pop(key, None)
        distance = (spot - stop) * (1 if contract["right"] == "C" else -1)
        return min(abs(delta) * max(distance, 0.0), entry) * contract["multiplier"]

    def _entered_at(self, trip: RoundTrip) -> datetime:
        last = trip.entries[-1][0].removesuffix(":r")
        times = [e.time for e in self._executions.values() if revision_of(e.exec_id)[0] == last]
        return datetime.fromtimestamp(times[-1] if times else trip.opened, ET)

    def _may_ask(self, key: str, most: int | None = None) -> bool:
        """Whether something IB didn't answer may be asked (again): not within
        RETRY_SECONDS, nor more than `most` times."""
        at, tries = self._again.get(key, (None, 0))
        if (at is not None and self.now() < at) or (most is not None and tries >= most):
            return False
        self._again[key] = (self.now() + timedelta(seconds=RETRY_SECONDS), tries + 1)
        return True

    # What the account holds

    async def _compare(self):
        """Settle the options that expired, and note what doesn't add up to
        what the account holds once it has gone on for GAP_SECONDS."""
        message = self.account()
        if not self._answered or message is None or not message["available"] or message["stale"]:
            return
        if message["account"] != self._account:
            return
        held = {
            row["id"]: row for row in message["positions"] if row["qty"] and row["sec_type"] not in SKIPPED
        }
        ours = {trip.con_id: trip for trip in self._all() if trip.closed is None}
        now = self.now()
        for con_id in held.keys() | ours.keys():
            trip = ours.get(con_id)
            pair = (held[con_id]["qty"] if con_id in held else 0.0, trip.position if trip else 0.0)
            if abs(pair[0] - pair[1]) <= SAME:
                self._off.pop(con_id, None)
                continue
            if trip is not None and pair[0] == 0 and self._expired(trip):
                await self._settle(trip)
                continue
            before = self._off.get(con_id)
            if before is None or before[0] != pair:
                self._off[con_id] = (pair, now)
            elif (now - before[1]).total_seconds() >= GAP_SECONDS:
                contract = trip.contract if trip else self._contract_of(held[con_id])
                await self._note_gap(con_id, contract, pair[0])
        for con_id in self._off.keys() - held.keys() - ours.keys():
            del self._off[con_id]

    def _contract_of(self, row: dict) -> dict:
        """What names a holding none of whose executions was kept."""
        names = ("symbol", "sec_type", "underlying", "expiry", "strike", "right")
        names += ("contract_month",) if row.get("contract_month") else ()
        size = 100.0 if row["sec_type"] == "OPT" else row.get("multiplier") or 1.0
        return {name: row[name] for name in names} | {"multiplier": size, "trading_class": ""}

    async def _note_gap(self, con_id: int, contract: dict, quantity: float):
        assert self._account is not None
        gap = Gap(self.now().timestamp(), con_id, contract, quantity)
        await self.store.save_journal("gap", self._account, gap.time, con_id, json.dumps(contract), quantity)
        self._gaps.append(gap)
        self._off.pop(con_id, None)
        self._touch()
        log.info("The journal's executions of %s don't add up to the %g held", contract["symbol"], quantity)

    def _expired(self, trip: RoundTrip) -> bool:
        expiry = _expiry_of(trip)
        return expiry is not None and self.now() >= close_of(expiry) + SETTLE_AFTER

    async def _settle(self, trip: RoundTrip):
        """Close an option held to its expiration at what it was worth then,
        by its underlying's close; with none known, what it made isn't either."""
        contract, expiry = trip.contract, _expiry_of(trip)
        assert expiry is not None and self._account is not None
        if contract["trading_class"] in AM_SETTLED:
            await self._note_gap(trip.con_id, contract, 0.0)
            return
        if not self._may_ask(f"expiry:{trip.con_id}"):
            return
        close = close_of(expiry)
        try:
            spot = await self.underlying_price(contract["symbol"], close)
        except (LookupError, ConnectionError) as error:
            log.warning("What %s closed at isn't known yet: %s", contract["symbol"], error)
            return
        if spot is None:
            await self._note_gap(trip.con_id, contract, 0.0)
            return
        value = max((spot - contract["strike"]) * (1 if contract["right"] == "C" else -1), 0.0)
        settled = Expiry(close.timestamp(), trip.con_id, round(value, 4))
        await self.store.save_journal("expiry", self._account, settled.time, settled.con_id, settled.value)
        self._expiries.append(settled)
        self._touch()


def _expiry_of(trip: RoundTrip) -> date | None:
    text = (trip.contract["expiry"] or "")[:8]
    if trip.contract["sec_type"] != "OPT" or len(text) != 8:
        return None
    return datetime.strptime(text, "%Y%m%d").date()


def _stop(
    kind: str | None, underlying: dict | None, price: float | None, quantity: float
) -> list[tuple[bool, float, float]]:
    """An order as a stop: whether its price is the underlying's, that price
    and how many it closes; none if it isn't one."""
    if kind == "underlying_stop":
        price = underlying and underlying["price"]
    elif kind not in ("stop", "trail"):
        return []
    return [(kind == "underlying_stop", price, quantity)] if price is not None and quantity else []
