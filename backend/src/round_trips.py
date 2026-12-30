"""The account's executions as Round Trips (spec 77, ADR 0038): everything that
happens with a contract from flat to flat. Pure: worked out from what the
journal keeps, never stored."""

from collections.abc import Iterable
from dataclasses import dataclass, field

# A holding found this soon after closes with no entry is what was left of it
SAME_HOLDING_SECONDS = 24 * 3600
# Quantities closer than this are the same
SAME = 1e-9


@dataclass(frozen=True)
class Execution:
    """An execution kept. `commission` and `realized` are None until IB's report."""

    exec_id: str
    time: float
    con_id: int
    contract: dict
    action: str
    shares: float
    price: float
    commission: float | None = None
    realized: float | None = None
    # IB's id of the order, the same for all its executions; None if unknown
    perm_id: int | None = None

    @property
    def signed(self) -> float:
        return self.shares if self.action == "BUY" else -self.shares


@dataclass(frozen=True)
class Gap:
    """The account held `quantity` of a contract at `time`, which isn't what
    the executions kept add up to."""

    time: float
    con_id: int
    contract: dict
    quantity: float


@dataclass(frozen=True)
class Expiry:
    """An option held to its expiration, worth `value` a share then."""

    time: float
    con_id: int
    value: float


@dataclass
class RoundTrip:
    id: str
    con_id: int
    contract: dict
    # The side of what is held: a put bought is long
    long: bool
    opened: float
    closed: float | None = None
    incomplete: bool = False
    # Held before the journal knew of it: what IB realized counts, but not
    # when it opened, nor at what price
    entry_unknown: bool = False
    expired: bool = False
    # What was entered, in order: the execution, how many and at what price
    entries: list[tuple[str, float, float]] = field(default_factory=list)
    exits: list[tuple[float, float]] = field(default_factory=list)
    pnl: float | None = 0.0
    # Held now, signed
    position: float = 0.0
    # The money in and out, less commissions; None once one isn't known
    cash: float | None = 0.0

    @property
    def entered(self) -> float:
        return sum(shares for _, shares, _ in self.entries)

    @property
    def cost(self) -> float | None:
        """What all that was entered was paid or taken in for, in dollars."""
        if self.entry_unknown:
            return None
        return sum(shares * price for _, shares, price in self.entries) * self.contract["multiplier"]

    def entry_of_last(self, quantity: float) -> float | None:
        """The average price of the last `quantity` entered."""
        left, paid = quantity, 0.0
        for _, shares, price in reversed(self.entries):
            taken = min(shares, left)
            paid += taken * price
            left -= taken
            if left <= SAME:
                return paid / quantity
        return None


def revision_of(exec_id: str) -> tuple[str, int]:
    """An execution's id without its last number, which IB raises when it
    corrects the execution, and that number."""
    base, _, last = exec_id.rpartition(".")
    return (base, int(last)) if base and last.isdigit() else (exec_id, 0)


def corrected(executions: Iterable[Execution]) -> list[Execution]:
    """The executions with only the last correction of each, in its place."""
    latest: dict[str, tuple[int, Execution]] = {}
    for execution in executions:
        base, revision = revision_of(execution.exec_id)
        if base not in latest or revision >= latest[base][0]:
            latest[base] = (revision, execution)
    return [execution for _, execution in latest.values()]


def _average(pieces: Iterable[tuple[float, float]]) -> float | None:
    pieces = list(pieces)
    shares = sum(count for count, _ in pieces)
    return sum(count * price for count, price in pieces) / shares if shares else None


def round_trips(
    executions: Iterable[Execution], gaps: Iterable[Gap] = (), expiries: Iterable[Expiry] = ()
) -> list[RoundTrip]:
    """Every Round Trip, by when it opened; the ones still open have no
    `closed`. Executions of the same second keep the order they are given in."""
    trips: list[RoundTrip] = []
    open_trips: dict[int, RoundTrip] = {}
    last: dict[int, RoundTrip] = {}
    # A gap or an expiry goes after the executions of its instant
    events = sorted([*corrected(executions), *gaps, *expiries], key=lambda e: (e.time, not isinstance(e, Execution)))

    def start(trip: RoundTrip) -> RoundTrip:
        trips.append(trip)
        open_trips[trip.con_id] = last[trip.con_id] = trip
        return trip

    def end(trip: RoundTrip, time: float):
        trip.closed, trip.position = time, 0.0
        del open_trips[trip.con_id]

    for event in events:
        trip = open_trips.get(event.con_id)
        if isinstance(event, Expiry):
            if trip is None:
                continue
            size = trip.contract["multiplier"]
            trip.exits.append((abs(trip.position), event.value))
            trip.pnl = None if trip.cash is None else trip.cash + trip.position * event.value * size
            trip.expired = True
            # Nor can what an unknown entry made be known without IB saying it
            trip.incomplete = trip.incomplete or trip.entry_unknown
            end(trip, event.time)
        elif isinstance(event, Gap):
            if abs((trip.position if trip else 0.0) - event.quantity) <= SAME:
                continue
            if trip is None:
                before = last.get(event.con_id)
                if (
                    _closes_only(before, event.quantity > 0)
                    and event.time - before.closed <= SAME_HOLDING_SECONDS
                ):
                    before.closed, before.position = None, event.quantity
                    open_trips[event.con_id] = before
                    continue
                trip = start(
                    RoundTrip(
                        f"gap:{event.con_id}:{event.time:.0f}",
                        event.con_id,
                        event.contract,
                        event.quantity > 0,
                        event.time,
                        entry_unknown=True,
                        cash=None,
                    )
                )
                trip.position = event.quantity
                continue
            trip.incomplete, trip.pnl = True, None
            trip.position = event.quantity
            if abs(event.quantity) <= SAME:
                end(trip, event.time)
            else:
                trip.long = event.quantity > 0
        else:
            _execute(event, trip, last.get(event.con_id), start, end)
    return trips


def _closes_only(trip: RoundTrip | None, long: bool) -> bool:
    """Whether a trade is only the closes of a holding of that side whose
    entry isn't kept."""
    return trip is not None and trip.entry_unknown and not trip.incomplete and not trip.entries and trip.long == long


def _execute(event: Execution, trip: RoundTrip | None, before: RoundTrip | None, start, end):
    """`before` is the contract's last trade, over or not."""
    size = event.contract["multiplier"]
    base, _ = revision_of(event.exec_id)
    left = event.signed
    if trip is not None and trip.position * left < 0:
        # It closes: all of it, or what there was if it reverses the holding
        closing = min(abs(left), abs(trip.position))
        signed = closing if left > 0 else -closing
        trip.exits.append((closing, event.price))
        trip.position += signed
        _pay(trip, event, signed, size)
        if trip.pnl is not None:
            trip.pnl = None if event.realized is None else trip.pnl + event.realized
        if abs(trip.position) <= SAME:
            end(trip, event.time)
            trip = None
        left -= signed
        if abs(left) <= SAME:
            return
        # What reverses it starts another, told apart from the one it ended
        base += ":r"
    elif trip is None and event.realized:
        # IB realizes nothing on what opens: this closed a holding whose
        # entry isn't kept. The closes that follow are of the same one
        if _closes_only(before, left < 0):
            before.exits.append((abs(left), event.price))
            before.closed = event.time
            before.pnl += event.realized
            return
        trip = start(
            RoundTrip(
                base, event.con_id, event.contract, left < 0, event.time,
                entry_unknown=True, pnl=event.realized, cash=None,
            )
        )  # fmt: skip
        trip.exits.append((abs(left), event.price))
        trip.position = -left
        end(trip, event.time)
        return
    if trip is None:
        trip = start(RoundTrip(base, event.con_id, event.contract, left > 0, event.time))
    trip.entries.append((base, abs(left), event.price))
    trip.position += left
    _pay(trip, event, left, size)


def _pay(trip: RoundTrip, event: Execution, signed: float, size: float):
    if trip.cash is None or event.commission is None:
        trip.cash = None
        return
    share = abs(signed) / event.shares
    trip.cash -= signed * event.price * size + event.commission * share


def told(trip: RoundTrip, risk: float | None, setup: str | None, chosen: bool) -> dict:
    """A Round Trip as the page gets it."""
    sold = sum(shares for shares, _ in trip.exits)
    contract = {key: value for key, value in trip.contract.items() if key not in ("multiplier", "trading_class")}
    return {
        **contract,
        "id": trip.id,
        "con_id": trip.con_id,
        "side": "long" if trip.long else "short",
        "quantity": sold + abs(trip.position) if trip.entry_unknown else trip.entered,
        "entry": None if trip.entry_unknown else _average((shares, price) for _, shares, price in trip.entries),
        "exit": _average(trip.exits),
        "opened": int(trip.opened),
        "closed": None if trip.closed is None else int(trip.closed),
        "incomplete": trip.incomplete,
        "entry_unknown": trip.entry_unknown,
        "expired": trip.expired,
        "pnl": None if trip.pnl is None or trip.closed is None else round(trip.pnl, 2),
        "cost": None if trip.cost is None else round(trip.cost, 2),
        "risk": risk,
        "setup": setup,
        "setup_chosen": chosen,
    }
