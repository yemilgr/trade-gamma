"""Pure data: a snapshot of a ticker's option contracts."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

# Sessions and expirations are New York's
ET = ZoneInfo("America/New_York")

Right = Literal["C", "P"]
DataMode = Literal["live", "frozen"]
# Where a contract's gamma came from: IB's model, or Black-Scholes on its IV
GammaSource = Literal["ib", "bs"]


def iso_utc(ts: datetime) -> str:
    """ts in ISO 8601, in UTC to the second: 2026-10-22T19:44:00Z"""
    return ts.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


@dataclass(frozen=True)
class ContractRow:
    """One option contract's data in a snapshot."""

    expiration: date
    strike: float
    right: Right
    trading_class: str
    multiplier: int
    # None: neither IB's gamma nor an IV to work one out by Black-Scholes,
    # so the contract is discarded: left out of the bars
    gamma: float | None
    gamma_source: GammaSource | None
    # Implied volatility, None if IB worked out none
    iv: float | None
    volume: float
    oi: float


@dataclass(frozen=True)
class Snapshot:
    """The raw data of a ticker's contracts in the strike window, at one time."""

    symbol: str
    session_date: date
    ts: datetime
    spot: float
    data_mode: DataMode
    # The first two on or after the session: whether or not each has a row
    expirations: list[date]
    rows: list[ContractRow]
    # The recorded snapshot's id; None until it's recorded
    id: int | None = None


def multiplier(contract) -> float:
    """What IB's average cost of a holding is multiplied by (100 for an option),
    1 when the contract says none."""
    try:
        value = float(contract.multiplier)
    except (TypeError, ValueError):
        return 1.0
    return value if value > 0 else 1.0
