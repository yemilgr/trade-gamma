"""What a resting order is to the holding it would close, asked here by every
place that needs to know, and the copies of an order the app sends again
(spec 69, ADR 0028)."""

import copy
from typing import Literal

from ib_async import Order

# The orderRef of a Close outside regular hours, a limit that can rest: it
# tells it from a take profit
CLOSE_REF = "tk:close"

Kind = Literal["stop", "trail", "take_profit"]

# The types the app places, and so can send again
_KIND_OF_TYPE: dict[str, Kind] = {
    "STP": "stop",
    "STP LMT": "stop",
    "TRAIL": "trail",
    "LMT": "take_profit",
}
# Those only other applications place. MIT and LIT trigger as a take profit,
# at their stop price
_KIND_OF_OTHERS: dict[str, Kind] = {
    "TRAIL LIMIT": "trail",
    "MIT": "take_profit",
    "LIT": "take_profit",
}


def kind_of(order: Order) -> Kind | None:
    """What an order on the closing side protects its holding as; None for a
    Close that rests and for a type the app doesn't place."""
    return None if order.orderRef == CLOSE_REF else _KIND_OF_TYPE.get(order.orderType)


def kind_of_row(row: dict) -> Kind | None:
    """The same of an order as the account lists it, whichever application
    placed it."""
    return _KIND_OF_TYPE.get(row["type"]) or _KIND_OF_OTHERS.get(row["type"])


def on_loss_side(order: Order) -> bool:
    """Whether it stops a loss: sent before a take profit, so the holding is
    without it the least."""
    return kind_of(order) in ("stop", "trail")


def duplicate(order: Order) -> Order:
    """A copy of an order to change and send: all of it, with conditions of
    its own, so changing them leaves the resting order as it was."""
    again = copy.copy(order)
    again.conditions = copy.deepcopy(order.conditions)
    return again


def identity_of(order: Order) -> dict:
    """What a new order that takes another's place carries of it besides its
    type and prices: its conditions, with what IB reads beside them, and its
    reference."""
    return {
        "orderRef": order.orderRef,
        "conditions": copy.deepcopy(order.conditions),
        "conditionsIgnoreRth": order.conditionsIgnoreRth,
        "conditionsCancelOrder": order.conditionsCancelOrder,
    }
