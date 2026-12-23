"""A continuous future (spec 71, ADRs 0030 and 0031): its ticker (`MNQ1!`),
the front month it follows, and the sessions of its candles. Pure but for the
contract details it reads."""

from datetime import date, datetime, time, timedelta
from typing import NamedTuple

from ib_async import Contract, ContractDetails
from ib_async.contract import TradingSession

from .models import ET

# What makes a ticker a continuous future: its root followed by this
SUFFIX = "1!"

# The exchanges of CME Group, whose products in USD are the ones the app knows
EXCHANGES = ("CME", "CBOT", "NYMEX", "COMEX")

# The index futures the app trades (spec 72, ADR 0032), each index's three
# sizes, the largest first: each is a tenth of the one before. The page's
# `futures.ts` has the same list
INDEX_FUTURES: tuple[tuple[str, ...], ...] = (
    ("ES", "MES", "NES"),
    ("NQ", "MNQ", "NNQ"),
    ("RTY", "M2K", "N2K"),
    ("YM", "MYM", "NDOW"),
)

# The front month rolls to the next at the start of the session this many
# sessions before the last trading day of the one that goes (ADR 0031): the
# session itself counts, so 5 left is a roll
ROLL_SESSIONS = 5

# A future's session opens at this time ET and is dated by the day it ends
GLOBEX_OPEN = time(18)
GLOBEX_CLOSE = time(17)
# Its regular hours, fixed: IB's liquidHours (to 17:00) aren't used
REGULAR_OPEN = time(9, 30)
REGULAR_CLOSE = time(16)

# The most decimals a price is written with
MAX_DECIMALS = 6
# And of one sent to IB, which has to be on the tick to the last (ZT's is 1/256)
SENT_DECIMALS = 10


def is_continuous(symbol: str) -> bool:
    """Whether a ticker is a continuous future: a root and the suffix."""
    symbol = symbol.strip()
    return len(symbol) > len(SUFFIX) and symbol.endswith(SUFFIX)


def root_of(symbol: str) -> str:
    """The root of a continuous future's ticker: MNQ of MNQ1!."""
    return symbol.strip().upper().removesuffix(SUFFIX)


def sizes_of(root: str) -> tuple[str, ...] | None:
    """The three sizes of the index a root is of, None for a root that isn't
    an index future's."""
    return next((sizes for sizes in INDEX_FUTURES if root in sizes), None)


def ticker_of(contract: Contract) -> str:
    """The ticker a contract is kept by: its symbol, but for a future month,
    which is its product's continuous future (MNQ1!), so a stock of the same
    root (ES) is another ticker."""
    return f"{contract.symbol}{SUFFIX}" if contract.secType == "FUT" else contract.symbol


def session_of(at: datetime) -> date:
    """The session of a future an instant is in: the day it ends, so 18:00 ET
    on Sunday is Monday's."""
    local = at.astimezone(ET)
    return local.date() + timedelta(days=1) if local.time() >= GLOBEX_OPEN else local.date()


def regular_end(session: date, sessions: list[TradingSession]) -> datetime:
    """When the regular hours of a session end: 16:00 ET, or when the session
    does if it closes early."""
    end = datetime.combine(session, REGULAR_CLOSE, ET)
    for listed in sessions:
        if listed.end.astimezone(ET).date() == session:
            return min(end, listed.end)
    return end


def is_overnight(start: datetime, length: timedelta, sessions: list[TradingSession]) -> bool:
    """Whether a candle is of the overnight: it ends by the 9:30 open or starts
    at or after the regular close, a session's two stretches. One that
    overlaps the regular hours is regular, and so is a day's."""
    session = session_of(start)
    opens = datetime.combine(session, REGULAR_OPEN, ET)
    return start + length <= opens or start >= regular_end(session, sessions)


def decimals(min_tick: float, most: int = MAX_DECIMALS) -> int:
    """How many decimals write a price on the tick exactly, at most `most`:
    2 for 0.25, 6 for ZN's 1/64 (0.015625)."""
    for places in range(most + 1):
        if abs(round(min_tick, places) - min_tick) < 1e-9:
            return places
    return most


class Month(NamedTuple):
    """A month of a futures product: its contract, its last trading day, the
    days it doesn't trade, and (for a month that expired) the sessions it
    traded near its end, as its daily bars say, which count holidays IB's
    trading hours no longer list."""

    contract: Contract
    last: date
    closed: frozenset[date]
    traded: frozenset[date] = frozenset()


def month_of(details: ContractDetails) -> Month:
    """A month from the details IB lists it with: its last trading day, and
    the days its trading hours say are CLOSED (20261220:CLOSED)."""
    closed = {
        datetime.strptime(entry.split(":")[0], "%Y%m%d").date()
        for entry in details.tradingHours.split(";")
        if entry.endswith("CLOSED")
    }
    last = datetime.strptime(details.contract.lastTradeDateOrContractMonth[:8], "%Y%m%d").date()
    return Month(details.contract, last, frozenset(closed))


def sessions_left(month: Month, session: date) -> int:
    """How many sessions a month has from session to its last trading day,
    both counted: those its daily bars say it traded, or else weekdays that
    its hours don't say are closed. A holiday beyond the days IB lists isn't
    known."""
    if month.traded and session >= min(month.traded):
        return sum(session <= day <= month.last for day in month.traded)
    count, day = 0, session
    while day <= month.last:
        if day.weekday() < 5 and day not in month.closed:
            count += 1
        day += timedelta(days=1)
    return count


def roll_session(month: Month) -> date:
    """The first session the next month is the front: the one that has
    ROLL_SESSIONS sessions left of this month (ADR 0031)."""
    day = month.last
    while sessions_left(month, day) < ROLL_SESSIONS:
        day -= timedelta(days=1)
    return day


def front_on(months: list[Month], session: date) -> Month | None:
    """The month a continuous future follows during a session: the nearest to
    expire that hasn't reached its roll, or the last month there is if none
    has. None if none is left."""
    standing = sorted((m for m in months if m.last >= session), key=lambda m: m.last)
    for month in standing:
        if session < roll_session(month):
            return month
    return standing[-1] if standing else None


def front_month(months: list[Month], at: datetime) -> Month | None:
    """The month a continuous future follows at an instant."""
    return front_on(months, session_of(at))


def first_session(months: list[Month], front: Month) -> date | None:
    """The first session front is the front month: the roll of the month
    before it. None for the oldest month listed, whose start IB can't tell
    (its history ends where IB has no more)."""
    before = [m for m in months if m.last < front.last]
    return roll_session(max(before, key=lambda m: m.last)) if before else None


def closed_until(sessions: list[TradingSession], now: datetime) -> datetime | None:
    """When a future that isn't trading at now opens next, None while it
    trades: by the sessions IB lists of it, or by the fixed hours (18:00 to
    17:00 ET, Sunday to Friday), which know no holidays, if none tells."""
    if any(s.start <= now < s.end for s in sessions):
        return None
    ahead = [s.start for s in sessions if s.start > now]
    if ahead:
        return min(ahead)
    local = now.astimezone(ET)
    in_break = GLOBEX_CLOSE <= local.time() < GLOBEX_OPEN
    if session_of(now).weekday() < 5 and not in_break:
        return None
    day = local.date()
    while True:
        opens = datetime.combine(day, GLOBEX_OPEN, ET)
        if opens > now and session_of(opens).weekday() < 5:
            return opens
        day += timedelta(days=1)


def month_name(root: str, contract_month: str) -> str:
    """A future month as the page names it: MNQ Dec26 of 202612."""
    return f"{root} {datetime.strptime(contract_month, '%Y%m'):%b%y}"
