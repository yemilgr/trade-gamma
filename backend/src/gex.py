"""Gamma exposure: a snapshot's profile, worked out without IB."""

from typing import Literal

from .models import ContractRow, Snapshot, iso_utc

# N in the GEX formula: the day's volume, or the open interest
Metric = Literal["VOL", "OI"]
METRICS: tuple[Metric, ...] = ("VOL", "OI")


def _gex(row: ContractRow, metric: Metric, spot: float) -> float:
    # Dealers are taken to be long the calls and short the puts
    sign = 1 if row.right == "C" else -1
    n = row.volume if metric == "VOL" else row.oi
    return sign * row.gamma * n * row.multiplier * spot**2 * 0.01


def _bars(rows: list[ContractRow], metric: Metric, spot: float) -> list[dict]:
    """Net GEX per strike of rows, in strike order."""
    by_strike: dict[float, dict] = {}
    for row in rows:
        bar = by_strike.setdefault(
            row.strike, {"strike": row.strike, "net": 0.0, "call": 0.0, "put": 0.0}
        )
        gex = _gex(row, metric, spot)
        bar["net"] += gex
        bar["call" if row.right == "C" else "put"] += gex
    return [by_strike[strike] for strike in sorted(by_strike)]


def profile(snapshot: Snapshot) -> dict:
    """The snapshot as the chart shows it (docs/SPEC.md §7.8), for both
    metrics."""
    # The bars are the 1st expiration's contracts that have a gamma
    first = [
        row
        for row in snapshot.rows
        if row.expiration == snapshot.expirations[0] and row.gamma is not None
    ]
    return {
        "symbol": snapshot.symbol,
        # Snapshots aren't recorded yet
        "snapshot_id": None,
        "ts": iso_utc(snapshot.ts),
        "session_date": snapshot.session_date.isoformat(),
        "data_mode": snapshot.data_mode,
        "spot": snapshot.spot,
        "expirations": [
            {"date": expiration.isoformat(), "dte": (expiration - snapshot.session_date).days}
            for expiration in snapshot.expirations
        ],
        "metrics": {
            metric: {"bars": _bars(first, metric, snapshot.spot), "majors": [], "zero_gamma": None}
            for metric in METRICS
        },
    }
