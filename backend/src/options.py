"""Choosing the option contract of a Buy Call / Buy Put (spec 25, ticket 04),
ported from trade-kit's `opt_utils.py`: filter a chain on quote, volume,
spread, delta and budget, then score what's left. Pure; `orders.py` reads
the contracts' lines and acts on what this decides, and the manual selection
(ticket 05) uses `reject_reason` to mark the contracts that don't qualify."""

import math
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, replace
from math import isnan, log
from statistics import mean
from typing import NamedTuple

from ib_async import Contract, Ticker

from .config import Config
from .futures import SENT_DECIMALS, decimals
from .iv_context import IvContext

# Shares per contract
CONTRACT_MULTIPLIER = 100


def num(value, default: float = 0.0) -> float:
    """A valid float, or default for None, NaN or what isn't a number: IB
    sends NaN for what it has no data for, and NaN breaks comparisons."""
    if isinstance(value, (int, float)) and not isnan(value):
        return float(value)
    return default


@dataclass(frozen=True)
class Opt:
    """An option contract with what its market data line says."""

    contract: Contract
    bid: float
    ask: float
    volume: float
    open_interest: float
    delta: float
    gamma: float
    iv: float
    # What the premium is estimated to be with the underlying at a drawn entry
    # (`at_entry`), the quote and so the spread still those of now
    estimate: float | None = None

    @property
    def mid(self) -> float:
        """The middle of the quote, 0 if the bid or the ask is missing."""
        if self.bid <= 0 or self.ask <= 0 or self.ask < self.bid:
            return 0.0
        return (self.bid + self.ask) / 2

    @property
    def spread(self) -> float:
        return max(self.ask - self.bid, 0.0)


def opt_of(ticker: Ticker) -> Opt:
    """The contract of ticker with its quote and greeks, a missing number 0
    (the bid and ask -1 when IB has no quote)."""
    greeks = ticker.modelGreeks
    right = getattr(ticker.contract, "right", "")
    return Opt(
        contract=ticker.contract,
        bid=num(ticker.bid),
        ask=num(ticker.ask),
        volume=num(ticker.volume),
        open_interest=num(ticker.callOpenInterest if right == "C" else ticker.putOpenInterest),
        delta=num(greeks.delta) if greeks else 0.0,
        gamma=num(greeks.gamma) if greeks else 0.0,
        iv=num(greeks.impliedVol) if greeks else 0.0,
    )


def at_entry(op: Opt, move: float) -> Opt:
    """op as it is estimated with the underlying `move` dollars from where it is
    (spec 75): its premium by delta and gamma, a tick at least, and its delta,
    which stays within 0 and 1 for a call and -1 and 0 for a put. One with no
    quote is left as it is."""
    if op.mid <= 0:
        return op
    premium = op.mid + op.delta * move + op.gamma * move**2 / 2
    low, high = (-1.0, 0.0) if op.contract.right[:1] == "P" else (0.0, 1.0)
    delta = min(max(op.delta + op.gamma * move, low), high)
    return replace(op, delta=delta, estimate=max(premium, 0.01))


@dataclass(frozen=True)
class Criteria:
    """The filters and the weights of the score."""

    min_volume: int = 500
    min_oi: float = 0  # 0DTE open interest lags the session: rely on volume
    max_spread_pct: float = 0.10  # of the mid...
    max_spread_abs: float = 0.05  # ...unless the spread is tight in dollars
    min_abs_delta: float = 0.25
    target_delta: float = 0.40

    w_greeks: float = 0.5
    w_vol: float = 0.15
    w_spread: float = 0.15
    w_iv: float = 0.2

    # The IV filter's caps on the underlying (spec 36); None is disabled
    max_iv_rank: float | None = None  # 0 to 1
    max_iv_hv_ratio: float | None = None

    def __post_init__(self):
        if not 0 <= self.min_abs_delta < self.target_delta <= 1:
            raise ValueError(
                "OPT_MIN_DELTA must be under OPT_TARGET_DELTA, which is at most 1 "
                f"(got {self.min_abs_delta} and {self.target_delta})"
            )

    @property
    def delta_tolerance(self) -> float:
        return self.target_delta - self.min_abs_delta


def criteria_of(config: Config) -> Criteria:
    """The filters of the environment's OPT_ settings; a ValueError if their
    deltas don't make sense."""
    return Criteria(
        min_volume=config.opt_min_volume,
        min_abs_delta=config.opt_min_delta,
        target_delta=config.opt_target_delta,
        max_iv_rank=config.opt_max_iv_rank,
        max_iv_hv_ratio=config.opt_max_iv_hv_ratio,
    )


def reject_reason(op: Opt, budget: float | None, criteria: Criteria) -> str | None:
    """Why op fails the filters, or None if it passes. The reason starts with
    the filter's name (quote, volume, spread, oi, delta, budget), for `tally`."""
    if op.mid <= 0:
        return "quote missing"
    if op.volume < criteria.min_volume:
        return f"volume {op.volume:.0f} < {criteria.min_volume}"
    # Wide in both % and dollars: a sub-$1 option's 2 cent spread is no reason
    spread_pct = op.spread / op.mid
    if spread_pct > criteria.max_spread_pct and op.spread > criteria.max_spread_abs:
        return f"spread {spread_pct:.0%} / ${op.spread:.2f}"
    if op.open_interest < criteria.min_oi:
        return f"oi {op.open_interest:.0f} < {criteria.min_oi:.0f}"
    if abs(op.delta) < criteria.min_abs_delta:
        return f"delta {abs(op.delta):.2f} < {criteria.min_abs_delta:.2f}"
    if budget is not None:
        ask = op.ask if op.estimate is None else op.estimate + op.spread / 2
        cost = ask * CONTRACT_MULTIPLIER
        if cost > budget:
            return f"budget ${cost:,.0f} > ${budget:,.0f}"
    return None


def risk_reason(loss: float, risk: float) -> str | None:
    """Why a contract that loses `loss` dollars at its stop is over the Risk
    (spec 69), or None if it isn't; starts with the filter's name too."""

    def dollars(value: float) -> str:
        return f"${value:,.0f}" if value == int(value) else f"${value:,.2f}"

    return f"risk {dollars(loss)} > {dollars(risk)}" if loss > risk else None


class Measure(NamedTuple):
    """One of the IV filter's measures of an underlying: its cap, its figure
    (each None if there's none) and how the two are written."""

    name: str
    cap: float | None
    figure: float | None
    scale: int  # 100 for a percent
    unit: str
    places: int  # the decimals it's ordinarily written with


def _measures(context: IvContext, criteria: Criteria) -> tuple[Measure, ...]:
    return (
        Measure("IV rank", criteria.max_iv_rank, context.rank, 100, "%", 0),
        Measure("IV / HV", criteria.max_iv_hv_ratio, context.ratio, 1, "", 1),
    )


def iv_capped(criteria: Criteria) -> bool:
    """Whether the IV filter has a cap on any measure."""
    return any(measure.cap is not None for measure in _measures(IvContext(), criteria))


def _written_over(name: str, figure: float, cap: float, unit: str, places: int) -> str:
    """`IV / HV 1.9 > 1.5`, with more decimals where those are needed for the
    cap to read as set and the figure over it."""
    cap_places = next(
        p for p in range(places, 12) if math.isclose(round(cap, p), cap, abs_tol=1e-9)
    )
    figure_places = next(
        p for p in range(places, 12) if round(figure, p) > round(cap, cap_places)
    )
    return f"{name} {figure:.{figure_places}f}{unit} > {cap:.{cap_places}f}{unit}"


def reject_context(context: IvContext, criteria: Criteria) -> str | None:
    """Why the underlying's options are too expensive to buy (spec 36), or
    None: a measure over its cap, by more than the noise of dividing floats.
    One without data or without a cap rejects nothing."""
    for name, cap, figure, scale, unit, places in _measures(context, criteria):
        if cap is None or figure is None:
            continue
        if figure > cap and not math.isclose(figure, cap, abs_tol=1e-9):
            return _written_over(name, figure * scale, cap * scale, unit, places)
    return None


def unavailable_measures(context: IvContext, criteria: Criteria) -> list[str]:
    """What to warn of the IV filter: each measure with a cap but no data,
    which `reject_context` lets through."""
    return [
        f"{measure.name} unavailable"
        for measure in _measures(context, criteria)
        if measure.cap is not None and measure.figure is None
    ]


def tally(reasons: Iterable[str]) -> str:
    """The reasons counted by the filter they start with, most common first:
    `3 volume, 2 delta`."""
    counts = Counter(reason.split()[0] for reason in reasons)
    return ", ".join(f"{count} {name}" for name, count in counts.most_common())


def _clip(value: float) -> float:
    return min(max(value, 0.0), 1.0)


def rank(
    options: list[Opt], budget: float | None, criteria: Criteria
) -> list[tuple[Opt, float]]:
    """The options that pass the filters with their score (0 to 1), best
    first; ties keep the order given (the nearest strike first)."""
    eligible = [op for op in options if reject_reason(op, budget, criteria) is None]
    if not eligible:
        return []
    # Volume on a log scale from the floor to the busiest strike
    floor = max(criteria.min_volume, 1)
    top = max(max(op.volume, floor) for op in eligible)
    max_gamma = max(abs(op.gamma) for op in eligible)
    ivs = [op.iv for op in eligible if op.iv > 0]
    iv_min = min(ivs, default=0.0)
    iv_mean = mean(ivs) if ivs else 0.0

    def score(op: Opt) -> float:
        volume = max(op.volume, floor)
        vol_score = log(volume / floor) / log(top / floor) if top > floor else 1.0
        spread_score = _clip(1 - op.spread / op.mid / criteria.max_spread_pct)
        iv = op.iv if op.iv > 0 else iv_mean
        iv_score = iv_min / iv if iv > 0 else 1.0
        gap = abs(abs(op.delta) - criteria.target_delta)
        delta_score = _clip(1 - gap / criteria.delta_tolerance)
        gamma_score = abs(op.gamma) / max_gamma if max_gamma > 0 else 0.0
        greeks = 0.75 * delta_score + 0.25 * gamma_score
        return (
            criteria.w_greeks * greeks
            + criteria.w_vol * vol_score
            + criteria.w_spread * spread_score
            + criteria.w_iv * iv_score
        )

    return sorted(((op, score(op)) for op in eligible), key=lambda pair: pair[1], reverse=True)


def greeks_of(ticker: Ticker) -> dict[str, float | None]:
    """The model greeks of an option's ticker (delta, gamma, theta, vega and
    implied volatility), each None when IB hasn't sent it or it is NaN."""
    greeks = ticker.modelGreeks

    def get(name: str, digits: int) -> float | None:
        value = getattr(greeks, name, None) if greeks is not None else None
        return round(value, digits) if value is not None and not isnan(value) else None

    return {
        "delta": get("delta", 4),
        "gamma": get("gamma", 4),
        "theta": get("theta", 4),
        "vega": get("vega", 4),
        "iv": get("impliedVol", 4),
    }


def option_tick(mid: float, index: bool) -> float:
    """The option's tick: a cent, or a nickel over $3 for an index's."""
    return 0.05 if index and mid >= 3 else 0.01


def on_tick(price: float, tick: float) -> float:
    # A cent at least, and what the tick of a future needs (ZT's is 0.00390625)
    return round(round(price / tick) * tick, max(2, decimals(tick, SENT_DECIMALS)))
