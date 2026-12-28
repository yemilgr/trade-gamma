"""What a resting order is to the holding it would close, asked here by every
place that needs to know, and the copies of an order the app sends again
(spec 69, ADR 0028)."""

import copy
from typing import Literal

from ib_async import IB, Contract, MarketOrder, Order, OrderState, PriceCondition, Trade

from .answers import answered
from .refused import Refused

# The orderRef of a Close that can rest, a limit outside regular hours or a
# future's market: it tells it from a take profit
CLOSE_REF = "tk:close"
# The orderRef of an underlying stop: what it's known by, since its type is
# any market order's
UNDERLYING_STOP_REF = "tk:underlying-stop"
# What the orderRef of an entry that waits for a drawn price starts with, the
# drawing's id after it (spec 75): the app knows it by this after a restart
ENTRY_REF = "tk:entry:"

Kind = Literal["stop", "trail", "underlying_stop", "take_profit"]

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


def entry_ref(drawing_id: str) -> str:
    """The orderRef of the entry that waits for a drawing's price."""
    return ENTRY_REF + drawing_id


def drawing_of(order: Order) -> str | None:
    """The drawing whose price an entry waits for, None for any other order."""
    ref = order.orderRef or ""
    return ref[len(ENTRY_REF) :] if ref.startswith(ENTRY_REF) else None


def kind_of(order: Order) -> Kind | None:
    """What an order on the closing side protects its holding as; None for a
    Close that rests, a waiting entry and a type the app doesn't place."""
    if drawing_of(order) is not None:
        return None
    if order.orderRef == UNDERLYING_STOP_REF:
        return "underlying_stop"
    return None if order.orderRef == CLOSE_REF else _KIND_OF_TYPE.get(order.orderType)


def kind_of_row(row: dict) -> Kind | None:
    """What an order the account lists protects its holding as, whichever
    application placed it: by its type, so a Close that rests reads as a take
    profit, but for an underlying stop, which the row tells, and a waiting
    entry, which protects nothing."""
    if row["drawing_id"] is not None:
        return None
    if row["underlying_stop"]:
        return "underlying_stop"
    return _KIND_OF_TYPE.get(row["type"]) or _KIND_OF_OTHERS.get(row["type"])


def on_loss_side(order: Order) -> bool:
    """Whether it stops a loss: sent before a take profit, so the holding is
    without it the least."""
    return kind_of(order) in ("stop", "trail", "underlying_stop")


def underlying_stop_order(
    action: str, quantity: float, price: float, underlying: Contract, above: bool
) -> Order:
    """The market order that closes an option once its underlying is at or past
    `price` (over it with `above`, else under it). The condition only counts in
    regular hours, when the option trades."""
    order = MarketOrder(action, quantity)
    order.orderRef = UNDERLYING_STOP_REF
    return wait_for_underlying(order, price, underlying, above)


def wait_for_underlying(
    order: Order, price: float, underlying: Contract, above: bool
) -> Order:
    """The order, held back at IB until `underlying` is at or past `price` (over
    it with `above`, else under it), in regular hours."""
    order.conditions = [
        PriceCondition(
            isMore=above, price=price, conId=underlying.conId, exch=underlying.exchange
        )
    ]
    order.conditionsIgnoreRth = False
    return order


def waits_for(order: Order) -> dict | None:
    """The price of the underlying a waiting entry buys at and whether it waits
    for it `above`; None for any other order, an entry at its own price
    included."""
    condition = _price_condition(order)
    if drawing_of(order) is None or condition is None:
        return None
    return {"price": condition.price, "above": condition.isMore}


def _price_condition(order: Order) -> PriceCondition | None:
    return next((c for c in order.conditions if isinstance(c, PriceCondition)), None)


def underlying_stop_of(order: Order) -> dict | None:
    """The price of the underlying an underlying stop waits for and whether
    it's `above` it; None for any other order, a conditional one placed in TWS
    included."""
    condition = _price_condition(order)
    if order.orderRef != UNDERLYING_STOP_REF or condition is None:
        return None
    return {"price": condition.price, "above": condition.isMore}


def underlying_price_of(order: Order) -> float | None:
    """The price of the underlying an underlying stop waits for, None for any
    other order."""
    stop = underlying_stop_of(order)
    return stop and stop["price"]


def at_underlying_price(order: Order, price: float) -> Order:
    """A copy of an underlying stop that waits for another price of the
    underlying, the rest of it the same."""
    moved = duplicate(order)
    condition = _price_condition(moved)
    assert condition is not None
    condition.price = price
    return moved


def refuse_wrong_side_of_underlying(symbol: str, above: bool, spot: float, stop: float):
    """Refuse an underlying stop at or past the underlying's price: it would
    fire at once. A call loses as the underlying falls, a put (`above`) as it
    rises."""
    if stop > spot if above else stop < spot:
        return
    raise Refused(
        f"{symbol}: underlying stop ${stop:,.2f} must be {'above' if above else 'below'} "
        f"${spot:,.2f} for a {'put' if above else 'call'}"
    )


def describe_underlying_stop(contract: Contract, order: Order) -> str:
    """An underlying stop's price for a message: `TSLA ≤ 396.00`."""
    stop = underlying_stop_of(order)
    if stop is None:
        return f"{contract.symbol}, price unknown"
    return f"{contract.symbol} {'≥' if stop['above'] else '≤'} {stop['price']:,.2f}"


def refuse_unconditioned(order: Order):
    """Refuse an underlying stop, or a conditional buy, that has lost its
    condition: sent, it would trade at once."""
    # A waiting entry at market is always one that waits for its underlying
    conditional = drawing_of(order) is not None and order.orderType == "MKT"
    if conditional and _price_condition(order) is None:
        raise Refused(
            "A conditional buy without its condition would buy at once: it was not sent; "
            "check the order in TWS"
        )
    if order.orderRef == UNDERLYING_STOP_REF and _price_condition(order) is None:
        raise Refused(
            "An underlying stop without its condition would sell at once: it was not sent; "
            "check the order in TWS"
        )


def send(ib: IB, contract: Contract, order: Order) -> Trade:
    """Place or modify an order: every order of the app goes through here. A
    future trades from 18:00 to 17:00 ET and IB's regular hours are only part
    of that, so its stops work outside them (spec 72). A market and a limit
    order don't take the mark: they work at any hour without it, and IB warns
    of one that has it (2109), of one that rests since before too."""
    refuse_unconditioned(order)
    if contract.secType == "FUT":
        order.outsideRth = order.orderType not in ("MKT", "LMT")
    return ib.placeOrder(contract, order)


async def what_if(ib: IB, contract: Contract, order: Order) -> OrderState | None:
    """What IB says an order would do, without sending it: every simulation of
    the app goes through here, so none can leave unmarked, which would make it
    a real order. None if IB ends it with an error and no answer."""
    order.whatIf = True
    return await answered(
        ib.whatIfOrderAsync(contract, order), f"the margin of {contract.localSymbol}"
    )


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
