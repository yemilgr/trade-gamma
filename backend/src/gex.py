"""Gamma exposure: a snapshot's profile, and the gamma of a contract IB
sends none for, worked out without IB."""

import math
from datetime import date, datetime, time
from itertools import pairwise
from typing import Literal

from .models import ET, ContractRow, Snapshot, iso_utc

# N in the GEX formula: the day's volume, or the open interest
Metric = Literal["VOL", "OI"]
METRICS: tuple[Metric, ...] = ("VOL", "OI")

MINUTES_A_YEAR = 365 * 24 * 60

# When a series expires on its expiration date: at the close, or at the
# open for the AM-settled ones (the monthlies of SPX, NDX and RUT)
PM_EXPIRY, AM_EXPIRY = time(16, 0), time(9, 30)

# A regular session, 09:30 to 16:00 ET: the least time an expected move counts
REGULAR_SESSION_MINUTES = 6.5 * 60


def black_scholes_gamma(
    spot: float, strike: float, iv: float, expiration: date, now: datetime, am: bool = False
) -> float:
    """An option's gamma by Black-Scholes, from its implied volatility, with
    no rates or dividends: negligible this close to expiration. From a
    minute before it expires on, it's taken to have a minute left."""
    expires = datetime.combine(expiration, AM_EXPIRY if am else PM_EXPIRY, ET)
    minutes = max((expires - now).total_seconds() / 60, 1)
    t = minutes / MINUTES_A_YEAR
    d1 = (math.log(spot / strike) + iv**2 * t / 2) / (iv * math.sqrt(t))
    density = math.exp(-(d1**2) / 2) / math.sqrt(2 * math.pi)
    return density / (spot * iv * math.sqrt(t))


def expected_move(snapshot: Snapshot, expiration: date) -> float | None:
    """How far the snapshot's options price the underlying to move by
    expiration, in dollars, at 1σ: S × IV_ATM × √T, or None with no IV at the
    money. T runs to the 16:00 ET close of the expiration date, an AM series's
    too, and is never less than a regular session, so that a 0DTE's doesn't
    sink towards the close."""
    iv = _atm_iv([row for row in snapshot.rows if row.expiration == expiration], snapshot.spot)
    if iv is None:
        return None
    expires = datetime.combine(expiration, PM_EXPIRY, ET)
    minutes = max((expires - snapshot.ts).total_seconds() / 60, REGULAR_SESSION_MINUTES)
    return snapshot.spot * iv * math.sqrt(minutes / MINUTES_A_YEAR)


def _atm_iv(rows: list[ContractRow], spot: float) -> float | None:
    """The IV at the spot, interpolated between the strikes of rows (one
    expiration's) on either side of it, or of the one there is or that has
    an IV; None if neither has one. A strike's IV is the mean of those of its
    contracts (call, put, every trading class) that have one."""
    ivs: dict[float, list[float]] = {}
    for row in rows:
        strike_ivs = ivs.setdefault(row.strike, [])
        # IB's IV of 0 is none
        if row.iv:
            strike_ivs.append(row.iv)
    below = max((strike for strike in ivs if strike <= spot), default=None)
    above = min((strike for strike in ivs if strike > spot), default=None)
    around = [
        (strike, sum(ivs[strike]) / len(ivs[strike]))
        for strike in (below, above)
        if strike is not None and ivs[strike]
    ]
    if not around:
        return None
    if len(around) == 1:
        return around[0][1]
    (low, iv_low), (high, iv_high) = around
    return iv_low + (spot - low) / (high - low) * (iv_high - iv_low)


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


def _strikes(rows: list[ContractRow]) -> list[dict]:
    """What IB sent of each strike's call and put in rows, in strike order,
    whether or not they have a gamma: the volume and open interest of all
    their trading classes, as in the bars, and the IV of the first that has
    one."""
    by_strike: dict[float, dict] = {}
    for row in rows:
        entry = by_strike.setdefault(
            row.strike,
            {
                "strike": row.strike,
                "call_volume": 0.0,
                "put_volume": 0.0,
                "call_oi": 0.0,
                "put_oi": 0.0,
                "call_iv": None,
                "put_iv": None,
            },
        )
        side = "call" if row.right == "C" else "put"
        entry[f"{side}_volume"] += row.volume
        entry[f"{side}_oi"] += row.oi
        if entry[f"{side}_iv"] is None:
            entry[f"{side}_iv"] = row.iv
    return [by_strike[strike] for strike in sorted(by_strike)]


def _majors(bars: list[dict]) -> dict:
    """The strikes of an expiration's bars with the largest positive net and
    the largest negative one, or None for a sign none of them has."""
    top = max(bars, key=lambda bar: bar["net"], default=None)
    bottom = min(bars, key=lambda bar: bar["net"], default=None)
    return {
        "positive": top["strike"] if top and top["net"] > 0 else None,
        "negative": bottom["strike"] if bottom and bottom["net"] < 0 else None,
    }


def _zero_gamma(bars: list[dict], spot: float) -> float | None:
    """Where the net GEX of bars, in strike order, changes sign: of several
    places, the nearest the spot; None if it never does."""
    # A strike with no net has no sign
    signed = [bar for bar in bars if bar["net"] != 0]
    crossings = [
        a["strike"] + abs(a["net"]) / (abs(a["net"]) + abs(b["net"])) * (b["strike"] - a["strike"])
        for a, b in pairwise(signed)
        if (a["net"] > 0) != (b["net"] > 0)
    ]
    return min(crossings, key=lambda crossing: abs(crossing - spot), default=None)


def _dte(snapshot: Snapshot, expiration: date) -> int:
    """Calendar days from the day the snapshot was taken (New York's) to
    expiration, so that before the open, when it's of the last session, an
    expiration today is 0DTE all the same."""
    return (expiration - snapshot.ts.astimezone(ET).date()).days


def _metric_profile(snapshot: Snapshot, metric: Metric) -> dict:
    """A metric's part of the profile: its bars, major levels and zero gamma."""
    # Each expiration's net GEX per strike, of its contracts that have a gamma
    priced = [row for row in snapshot.rows if row.gamma is not None]
    by_expiration = [
        _bars([row for row in priced if row.expiration == expiration], metric, snapshot.spot)
        for expiration in snapshot.expirations
    ]
    return {
        # The bars and the zero gamma are the 1st expiration's
        "bars": by_expiration[0],
        "majors": [
            {"dte": _dte(snapshot, expiration), **_majors(bars)}
            for expiration, bars in zip(snapshot.expirations, by_expiration)
        ],
        "zero_gamma": _zero_gamma(by_expiration[0], snapshot.spot),
        "net_gex": _net_gex(snapshot, by_expiration),
    }


def _net_gex(snapshot: Snapshot, by_expiration: list[list[dict]]) -> dict:
    """The signed sum of every strike's net GEX, in the bars' unit (dollars
    per 1 % move of the underlying): each expiration's, and both added up.
    Positive is a market where dealers' hedging steadies the price, negative
    one where it amplifies it."""
    nets = [sum(bar["net"] for bar in bars) for bars in by_expiration]
    return {
        "total": sum(nets),
        "by_expiration": [
            {"dte": _dte(snapshot, expiration), "net": net}
            for expiration, net in zip(snapshot.expirations, nets)
        ],
    }


def profile(snapshot: Snapshot) -> dict:
    """The snapshot as the chart shows it (docs/SPEC.md §7.8), for both
    metrics."""
    return {
        "symbol": snapshot.symbol,
        # None while the snapshot isn't recorded
        "snapshot_id": snapshot.id,
        "ts": iso_utc(snapshot.ts),
        "session_date": snapshot.session_date.isoformat(),
        "data_mode": snapshot.data_mode,
        "spot": snapshot.spot,
        # Contracts with neither IB's gamma nor an IV to work one out
        "discarded": sum(row.gamma is None for row in snapshot.rows),
        "expirations": [
            {
                "date": expiration.isoformat(),
                "dte": _dte(snapshot, expiration),
                # In dollars, None with no IV at the money
                "expected_move": expected_move(snapshot, expiration),
            }
            for expiration in snapshot.expirations
        ],
        # The 1st expiration's, like the bars
        "strikes": _strikes(
            [row for row in snapshot.rows if row.expiration == snapshot.expirations[0]]
        ),
        "metrics": {metric: _metric_profile(snapshot, metric) for metric in METRICS},
    }
