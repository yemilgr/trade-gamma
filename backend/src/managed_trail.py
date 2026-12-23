"""Where a Managed Trail's stop goes (spec 74, ADR 0034): pure, apart from the
engine that listens to prices (`trail_engine`). `below` says the stop is under
the price (a long share or premium), else over it (a short)."""

import math
from typing import Literal

from .options import on_tick

Mode = Literal["$", "%", "atr", "candles"]

# The candles the Candle ATR is of
ATR_PERIOD = 14
# What a mode trails by with nothing typed: the other two's is the click's
DEFAULT_VALUES = {"atr": 2.0, "candles": 3.0}


def wilder_atr(candles: list[dict], period: int = ATR_PERIOD) -> float | None:
    """The average true range of closed `candles`, Wilder's: the mean of the
    first `period` ranges, smoothed over the rest; None with fewer ranges than
    that (each counts its gap from the close before)."""
    if len(candles) <= period:
        return None
    ranges = [
        max(c["high"] - c["low"], abs(c["high"] - p["close"]), abs(c["low"] - p["close"]))
        for p, c in zip(candles, candles[1:])
    ]
    value = sum(ranges[:period]) / period
    for one in ranges[period:]:
        value = (value * (period - 1) + one) / period
    return value


def mode_level(
    mode: Mode, value: float, price: float, candles: list[dict], tick: float, below: bool
) -> float | None:
    """The mode's level with the price at `price` (a candle's close, for a
    trail that moves at the close) and `candles` the closed ones; None with too
    few of them. Not yet on the tick."""
    side = 1 if below else -1
    if mode == "atr":
        atr = wilder_atr(candles)
        return None if atr is None else price - side * value * atr
    if mode == "candles":
        count = int(value)
        if len(candles) < count:
            return None
        last = candles[-count:]
        extreme = min(c["low"] for c in last) if below else max(c["high"] for c in last)
        return extreme - side * tick
    return level_of(mode, value, price, below)


def most_protective(prices: list[float], below: bool) -> float:
    """The highest of the prices for a stop under the price followed, else the
    lowest."""
    return max(prices) if below else min(prices)


def level_of(mode: Mode, value: float, price: float, below: bool) -> float:
    """The mode's level with the price at `price`, not yet on the tick."""
    distance = value if mode == "$" else price * value / 100
    return price - distance if below else price + distance


def next_stop(
    current: float, level: float, price: float, tick: float, below: bool
) -> float | None:
    """What the stop at `current` moves to for `level`, on the tick away from
    the market; None when it stays: less than a tick better, never worse, and
    never within a tick of the price."""
    side = 1 if below else -1
    steps = round(level / tick, 6)  # floats: 100.0 / 0.01 may be 10000.000000000002
    stop = on_tick((math.floor(steps) if below else math.ceil(steps)) * tick, tick)

    def ticks(gap: float) -> float:
        return round(gap / tick, 6)

    if stop <= 0 or ticks((stop - current) * side) < 1 or ticks((price - stop) * side) < 1:
        return None
    return stop


def clicked_value(mode: Mode, stop: float, price: float, tick: float) -> float:
    """The value that puts the stop at `stop` with the price at `price`."""
    distance = on_tick(abs(price - stop), tick)
    return distance if mode == "$" else round(distance / price * 100, 4)


def trailed_distance(mode: Mode, value: float, stop: float, below: bool, tick: float) -> float:
    """How far behind the price the trail keeps its stop at `stop`: a percent's
    is read off the stop, so it only changes when the stop does."""
    if mode == "$":
        return value
    return on_tick(stop * value / (100 - value if below else 100 + value), tick)


def hand_refusal(source: str, start_price: float | None) -> str | None:
    """Why a trail can't be turned into IB's `TRAIL` (`Hand to IB`), None if it
    can."""
    if source == "underlying":
        return "IB has no trailing stop that moves an Underlying stop: it stays with the app"
    if start_price is not None:
        return "The trail is waiting to start: it can go to IB once it trails"
    return None


def handed_over(
    mode: str, value: float, stop: float, price: float, tick: float
) -> tuple[float | None, float | None]:
    """What IB's `TRAIL` trails by when a trail at `stop`, with the price at
    `price`, is handed to it: an amount or a percent. `$` and `%` keep theirs;
    the other modes take the distance there is."""
    if mode == "%":
        return None, value
    return value if mode == "$" else on_tick(abs(price - stop), tick), None
