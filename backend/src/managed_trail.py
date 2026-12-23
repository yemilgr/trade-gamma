"""Where a Managed Trail's stop goes (spec 74, ADR 0034): pure, apart from the
engine that listens to prices (`trail_engine`). `below` says the stop is under
the price (a long share or premium), else over it (a short)."""

import math
from typing import Literal

from .options import on_tick

Mode = Literal["$", "%"]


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
