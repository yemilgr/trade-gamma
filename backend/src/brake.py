"""The Trading Brake (spec 80, ADR 0040): two optional rules that refuse Opens
by how the day goes, a pause after some losses in a row and a most of Opens a
day. What the day has is worked out from the trading journal each time and
never stored; what is kept is the rules in force today, since in LIVE they
can't be loosened until the next ET day. It never has a say in a Close."""

import asyncio
import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Literal

from ib_async import IB

from .config import Config
from .models import ET
from .orders import opens
from .refused import Refused
from .store import Store
from .trade_journal import DayTrade, TradeJournal

log = logging.getLogger(__name__)

# The key of the kept state the rules in force are kept under: the backend's
# own, which no page writes
BRAKE_KEY = "brake"
# The same as the page's (`SCRATCH_R` of tradeJournal.ts)
SCRATCH_R = 0.1
# How long after a close its P&L is waited for, before the trade is skipped
PNL_SECONDS = 30
# The rules, by the settings that hold them
FIELDS = ("brake_losing_streak", "brake_pause_minutes", "brake_max_opens")

Reason = Literal["losing_streak", "open_limit"]
Listener = Callable[[dict], None]


@dataclass(frozen=True)
class Rules:
    """None is a rule switched off."""

    losing_streak: int | None = None
    pause_minutes: int = 30
    max_opens: int | None = None

    @property
    def any(self) -> bool:
        return self.losing_streak is not None or self.max_opens is not None

    def told(self) -> dict:
        return dict(zip(FIELDS, (self.losing_streak, self.pause_minutes, self.max_opens), strict=True))


def rules_of(config: Config) -> Rules:
    return Rules(config.brake_losing_streak, config.brake_pause_minutes, config.brake_max_opens)


def _lowest(a: int | None, b: int | None) -> int | None:
    return min((n for n in (a, b) if n is not None), default=None)


def strictest(a: Rules, b: Rules) -> Rules:
    """The stricter of each rule. A pause's minutes only count where there is
    a pause: they don't hold for one that was off."""
    if a.losing_streak is None or b.losing_streak is None:
        minutes = (b if a.losing_streak is None else a).pause_minutes
    else:
        minutes = max(a.pause_minutes, b.pause_minutes)
    return Rules(
        _lowest(a.losing_streak, b.losing_streak), minutes, _lowest(a.max_opens, b.max_opens)
    )


@dataclass(frozen=True)
class Day:
    """What the day has of what the rules count."""

    losses: int = 0
    # The end of the pause, and how many losses in a row it came after; None
    # with none in course
    paused_until: datetime | None = None
    paused_after: int = 0
    opens: int = 0
    # Entries sent with nothing filled: each holds a place
    waiting: int = 0


def is_loss(trade: DayTrade) -> bool | None:
    """Whether a trade lost; None for a Scratch, as the page's `outcomeOf`."""
    assert trade.pnl is not None
    if trade.risk:
        if abs(trade.pnl / trade.risk) <= SCRATCH_R + 1e-9:
            return None
    elif trade.pnl == 0:
        return None
    return trade.pnl < 0


def day_of(
    trades: Iterable[DayTrade], opened: int, waiting: int, rules: Rules, now: datetime
) -> Day:
    """`trades` are those closed today, by their close. One whose P&L isn't
    known is skipped. A winner ends the streak, but not a pause under way."""
    losses, after, until = 0, 0, None
    for trade in trades:
        lost = None if trade.pnl is None else is_loss(trade)
        if lost is None:
            continue
        losses = losses + 1 if lost else 0
        if rules.losing_streak is not None and losses >= rules.losing_streak:
            until = trade.closed + timedelta(minutes=rules.pause_minutes)
            after = losses
    if until is not None:
        midnight = datetime.combine(now.astimezone(ET).date() + timedelta(days=1), time(), ET)
        until = min(until, midnight)
        if now >= until:
            until, after = None, 0
    return Day(losses, until, after, opened, waiting)


def clock_of(at: datetime) -> str:
    """The first minute at which it is over: `11:42 ET`."""
    at = at.astimezone(ET)
    if at.second or at.microsecond:
        at += timedelta(minutes=1)
    return f"{at:%H:%M} ET"


class TradingBrake:
    def __init__(
        self,
        ib: IB,
        journal: TradeJournal,
        store: Store,
        config: Callable[[], Config],
        now: Callable[[], datetime],
        kept: Callable[[], None] = lambda: None,
    ):
        self.ib = ib
        self.journal = journal
        self.store = store
        self.config = config
        self.now = now
        # Called once the rules in force are written
        self.kept = kept
        self.listeners: set[Listener] = set()
        # The rules chosen as last seen, and the strictest of each in force
        # since the day began, with its date
        self._chosen = rules_of(config())
        self._floor: tuple[date, Rules] | None = None
        # The settings kept are applied before the rules in force are read
        self._loaded = False
        self._saving: set[asyncio.Task] = set()
        self._lock = asyncio.Lock()
        self._sent: dict | None = None
        # What was last told of: the account and day, the pause's end and
        # whether the Opens were spent. None until the day is known
        self._told: tuple[tuple, datetime | None, bool] | None = None

    # --- The rules in force -----------------------------------------------------

    def _account(self) -> str | None:
        return (self.ib.managedAccounts() or [None])[0] if self.ib.isConnected() else None

    def _paper(self) -> bool:
        """With no account connected it is taken for a live one."""
        return (self._account() or "").startswith("D")

    def _today(self) -> date:
        return self.now().astimezone(ET).date()

    async def load(self):
        """Read the rules in force kept, once the settings are applied."""
        self._chosen = rules_of(self.config())
        self._loaded = True
        try:
            row = (await self.store.kept_state()).get(BRAKE_KEY)
            if row is not None:
                self._floor = (date.fromisoformat(row["date"]), Rules(*(row[name] for name in FIELDS)))
        except Exception as error:  # noqa: BLE001 - the settings' own apply
            log.warning("The brake's rules in force were not read: %s", error)

    def _roll(self) -> Rules:
        """The strictest since the day began, which starts at those chosen."""
        today = self._today()
        if self._floor is None or self._floor[0] != today:
            self._hold(today, self._chosen)
        assert self._floor is not None
        return self._floor[1]

    def _hold(self, day: date, rules: Rules):
        if self._floor == (day, rules):
            return
        self._floor = (day, rules)
        try:
            task = asyncio.get_running_loop().create_task(self.save())
        except RuntimeError:  # not on the loop: it is kept with the next change
            return
        self._saving.add(task)
        task.add_done_callback(self._saving.discard)

    async def save(self):
        async with self._lock:
            if self._floor is None:
                return
            day, rules = self._floor
            # Nothing to hold to; one of another day doesn't count anyway
            if not rules.any:
                return
            try:
                await self.store.save_kept_state(BRAKE_KEY, {"date": day.isoformat()} | rules.told())
            except Exception as error:  # noqa: BLE001 - in force all the same, until a restart
                log.warning("The brake's rules in force were not kept: %s", error)
                return
        self.kept()

    def apply(self, config: Config):
        """The settings changed: tighter ones hold for the day, but in PAPER."""
        if not self._loaded:
            return
        floor = self._roll()
        self._chosen = rules_of(config)
        if not self._paper():
            self._hold(self._today(), strictest(floor, self._chosen))
        self.refresh()

    def rules(self) -> Rules:
        """The rules in force now."""
        floor = self._roll()
        if self._paper():
            return self._chosen
        held = strictest(floor, self._chosen)
        if self._account() is not None:
            # What applies in LIVE can't be loosened, wherever it was chosen
            self._hold(self._today(), held)
        return held

    # --- The day ----------------------------------------------------------------

    def day(self, rules: Rules | None = None) -> Day:
        trades = self.journal.closed_today()
        opened = self.journal.opened_today()
        return day_of(trades, len(opened), self._waiting(opened), rules or self.rules(), self.now())

    def _waiting(self, opened: set) -> int:
        """The app's entries at IB with nothing filled yet."""
        account = self._account()
        return sum(
            opens(trade.order.orderRef)
            and trade.order.account in ("", account)
            and not trade.orderStatus.filled
            and not trade.fills
            and (trade.order.permId or None) not in opened
            for trade in self.ib.openTrades()
        )

    def _missing(self, rules: Rules, streak_only: bool = False) -> str | None:
        """What isn't known yet of what the rules look at."""
        if rules.losing_streak is None and (streak_only or rules.max_opens is None):
            return None
        if not self.journal.current():
            return "waiting for today's executions from IB"
        if rules.losing_streak is not None:
            now = self.now()
            for trade in self.journal.closed_today():
                if trade.pnl is None and (now - trade.closed).total_seconds() < PNL_SECONDS:
                    return "waiting for the P&L of the last close from IB"
        return None

    # --- What it refuses --------------------------------------------------------

    def _refuse_paused(self, day: Day):
        if day.paused_until is not None:
            raise Refused(
                f"Paused until {clock_of(day.paused_until)} after {_losses(day.paused_after)}; order not sent"
            )

    def refuse_open(self):
        """Raise while no Open may be sent."""
        rules = self.rules()
        if not rules.any:
            return
        day = self.day(rules)
        self._refuse_paused(day)
        if rules.max_opens is not None and day.opens + day.waiting >= rules.max_opens:
            waiting = f", {day.waiting} waiting" if day.waiting else ""
            raise Refused(
                f"Max opens per day reached ({day.opens} of {rules.max_opens}{waiting}); order not sent"
            )
        if why := self._missing(rules):
            raise Refused(f"Trading Brake can't be checked yet: {why}")

    def refuse_growing(self):
        """Raise while a pending entry may not grow: in a pause. It is the
        same order, so the most of Opens doesn't matter."""
        rules = self.rules()
        self._refuse_paused(self.day(rules))
        if why := self._missing(rules, streak_only=True):
            raise Refused(f"Trading Brake can't be checked yet: {why}")

    def spoils(self) -> tuple[Reason, str] | None:
        """Why the waiting entries are to be cancelled, if they are."""
        rules = self.rules()
        if not rules.any:
            return None
        day = self.day(rules)
        if day.paused_until is not None:
            return "losing_streak", f"paused after {_losses(day.paused_after)}"
        if rules.max_opens is not None and day.opens >= rules.max_opens:
            return "open_limit", f"max opens per day reached ({day.opens} of {rules.max_opens})"
        return None

    # --- The pages --------------------------------------------------------------

    def message(self) -> dict:
        rules = self.rules()
        day = self.day(rules)
        account = self._account()
        return {
            "type": "brake",
            "mode": None if account is None else "paper" if self._paper() else "live",
            "rules": rules.told(),
            "losses": day.losses,
            "opens": day.opens,
            "waiting": day.waiting,
            "paused_until": None if day.paused_until is None else day.paused_until.timestamp(),
        }

    def add(self, listener: Listener):
        self.listeners.add(listener)
        listener(self.message())

    def remove(self, listener: Listener):
        self.listeners.discard(listener)

    def _send(self, message: dict):
        for listener in list(self.listeners):
            listener(message)

    def refresh(self):
        """Tell the pages of what has changed: called often, by whoever looks
        at the orders."""
        message = self.message()
        if message != self._sent:
            self._sent = message
            self._send(message)
        self._notice()

    def _notice(self):
        """Tell of a pause that starts and of the last Open spent, once. What
        was already so when the day became known isn't news."""
        if not self.journal.current():
            return
        rules = self.rules()
        day = self.day(rules)
        spent = rules.max_opens is not None and day.opens >= rules.max_opens
        key = (self._account(), self._today())
        before, self._told = self._told, (key, day.paused_until, spent)
        if before is None or before[0][0] != key[0]:
            return
        if day.paused_until is not None and day.paused_until != before[1]:
            text = f"Trading paused until {clock_of(day.paused_until)}: {_losses(day.paused_after)}"
            self._send({"type": "brake_notice", "event": "paused", "text": text})
        if spent and not (before[2] and before[0] == key):
            text = f"Max opens per day reached ({day.opens} of {rules.max_opens}): no more Opens today"
            self._send({"type": "brake_notice", "event": "max_opens", "text": text})


def _losses(count: int) -> str:
    return "1 loss" if count == 1 else f"{count} losses in a row"
