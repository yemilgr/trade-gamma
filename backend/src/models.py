"""Pure data: a snapshot of a ticker's option contracts."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Literal

Right = Literal["C", "P"]
DataMode = Literal["live", "frozen"]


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
    # None: IB sent no gamma, and the contract is left out of the bars
    gamma: float | None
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
