"""The tick of an instrument, asked here by every place that puts a price on
one (spec 72): an option's by its price, a future's as IB lists it, a cent for
a share."""

from collections.abc import Callable

from ib_async import Contract

from .contracts import INDICES
from .market_session import SHARE_TICK
from .options import option_tick

# The tick at a price: only an option's changes with it
TickAt = Callable[[float], float]


def tick_rule(contract: Contract, future_tick: float | None = None) -> TickAt:
    """The tick of the contract at each price. A future's is `future_tick`,
    its product's, which the contract doesn't say: a ValueError without it,
    never a guess."""
    if contract.secType == "OPT":
        index = contract.symbol in INDICES
        return lambda price: option_tick(price, index)
    if contract.secType == "FUT":
        if not future_tick or future_tick <= 0:
            raise ValueError(f"the tick of {contract.localSymbol or contract.symbol} is not known")
        return lambda _: future_tick
    return lambda _: SHARE_TICK
