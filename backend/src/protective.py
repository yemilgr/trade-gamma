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
# And that of one that carries a target too (spec 75): with it, the app knows a
# condition is missing when the order comes back with one
UNDERLYING_TARGET_REF = "tk:underlying-stop+target"
# And that of one with only a target, put on a holding with no stop (spec 76)
UNDERLYING_PROFIT_REF = "tk:underlying-target"
UNDERLYING_REFS = (UNDERLYING_STOP_REF, UNDERLYING_TARGET_REF, UNDERLYING_PROFIT_REF)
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


def waiting_entries(ib: IB) -> list[Trade]:
    """The app's entries still waiting at IB, of the connected account."""
    accounts = ib.managedAccounts()
    account = accounts[0] if accounts else ""
    return [
        t
        for t in ib.openTrades()
        if drawing_of(t.order) is not None and t.order.account in ("", account)
    ]


def kind_of(order: Order) -> Kind | None:
    """What an order on the closing side protects its holding as; None for a
    Close that rests, a waiting entry and a type the app doesn't place."""
    if drawing_of(order) is not None:
        return None
    if order.orderRef in UNDERLYING_REFS:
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
    return (
        kind_of(order) in ("stop", "trail", "underlying_stop")
        and order.orderRef != UNDERLYING_PROFIT_REF
    )


def underlying_stop_order(
    action: str,
    quantity: float,
    price: float | None,
    underlying: Contract,
    above: bool,
    target: float | None = None,
) -> Order:
    """The market order that closes an option once its underlying is at or past
    `price` (over it with `above`, else under it), or at or past `target` on the
    other side of it (spec 75): one order, so it sells once. With no `price` it
    has only its target, `above` still being its stop's side (spec 76). The
    conditions only count in regular hours, when the option trades."""
    order = MarketOrder(action, quantity)
    if price is None:
        assert target is not None
        order.orderRef = UNDERLYING_PROFIT_REF
        return wait_for_underlying(order, target, underlying, not above)
    order.orderRef = UNDERLYING_STOP_REF if target is None else UNDERLYING_TARGET_REF
    wait_for_underlying(order, price, underlying, above)
    if target is not None:
        # IB reads the first condition's conjunction: "or", tried in PAPER
        [stop] = order.conditions
        stop.conjunction = "o"
        order.conditions.append(
            PriceCondition(
                isMore=not above,
                price=target,
                conId=underlying.conId,
                exch=underlying.exchange,
            )
        )
    return order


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
    return next(iter(_price_conditions(order)), None)


def _price_conditions(order: Order) -> list[PriceCondition]:
    return [c for c in order.conditions if isinstance(c, PriceCondition)]


def watches_underlying(order: Order) -> bool:
    """Whether it is an underlying stop with a price of the underlying to
    change; not a conditional order placed in TWS."""
    return order.orderRef in UNDERLYING_REFS and _price_condition(order) is not None


def _stop_and_target(
    order: Order, right: str
) -> tuple[PriceCondition | None, PriceCondition | None]:
    """The conditions of an underlying stop on an option of `right`: which is
    the stop and which the target is told by their side, never by their order in
    the list. A call's stop waits for a fall, a put's for a rise. One with no
    target has only its stop, whichever its side, and one with only a target,
    told by its reference, only that."""
    conditions = _price_conditions(order)
    if order.orderRef == UNDERLYING_PROFIT_REF:
        return None, (conditions[0] if conditions else None)
    if order.orderRef != UNDERLYING_TARGET_REF:
        return (conditions[0] if conditions else None), None
    put = right[:1] == "P"
    stop = next((c for c in conditions if c.isMore == put), None)
    target = next((c for c in conditions if c.isMore != put), None)
    return stop, target


def true_mark(order: Order, right: str) -> str:
    """The reference an underlying order's conditions make it, on an option of
    `right`. IB takes the reference of a modified order but not an added
    condition (spec 76), so the two can disagree. Any other order's, and one
    that lost every condition, is its own."""
    conditions = _price_conditions(order)
    if order.orderRef not in UNDERLYING_REFS:
        return order.orderRef
    if len({c.isMore for c in conditions}) == 2:
        return UNDERLYING_TARGET_REF
    if len(conditions) != 1 or order.orderRef != UNDERLYING_TARGET_REF:
        return order.orderRef
    stops = conditions[0].isMore == (right[:1] == "P")
    return UNDERLYING_STOP_REF if stops else UNDERLYING_PROFIT_REF


def underlying_stop_of(order: Order, right: str) -> dict | None:
    """The price of the underlying an underlying stop on an option of `right`
    waits for, whether it's `above` it and, with one, its `target`; None for any
    other order, a conditional one placed in TWS included. With only a target,
    `price` is None and `above` still its stop's side."""
    if order.orderRef not in UNDERLYING_REFS:
        return None
    stop, target = _stop_and_target(order, right)
    if stop is None and target is not None and order.orderRef == UNDERLYING_PROFIT_REF:
        return {"price": None, "above": not target.isMore, "target": target.price}
    if stop is None:
        return None
    told = {"price": stop.price, "above": stop.isMore}
    return told if target is None else told | {"target": target.price}


def underlying_price_of(order: Order, right: str) -> float | None:
    """The price of the underlying an underlying stop stops at, None for any
    other order."""
    stop = underlying_stop_of(order, right)
    return stop and stop["price"]


def underlying_target_of(order: Order, right: str) -> float | None:
    """The price of the underlying an underlying stop takes its profit at,
    None with none."""
    stop = underlying_stop_of(order, right)
    return stop and stop.get("target")


def at_underlying_price(order: Order, right: str, price: float, target: bool = False) -> Order:
    """A copy of an underlying stop that waits for another price of the
    underlying, its stop's or its `target`'s, the rest of it the same. The one
    it hasn't got is added: one sell, on either of them."""
    moved = duplicate(order)
    stop, profit = _stop_and_target(moved, right)
    condition = profit if target else stop
    if condition is not None:
        condition.price = price
        return moved
    other = stop if target else profit
    assert other is not None
    added = PriceCondition(isMore=not other.isMore, price=price, conId=other.conId, exch=other.exch)
    pair = [other, added] if target else [added, other]
    # IB reads the first condition's conjunction
    pair[0].conjunction, pair[1].conjunction = "o", "a"
    moved.conditions = pair
    moved.orderRef = UNDERLYING_TARGET_REF
    return moved


def at_entry_price(order: Order, price: float) -> Order:
    """A copy of a waiting entry that waits for another price of the underlying."""
    moved = duplicate(order)
    condition = _price_condition(moved)
    assert condition is not None
    condition.price = price
    return moved


def without_target(order: Order, right: str) -> Order:
    """A copy of an underlying stop with its target taken out, the stop as it
    was (spec 75)."""
    moved = duplicate(order)
    stop, _ = _stop_and_target(moved, right)
    assert stop is not None
    stop.conjunction = "a"
    moved.conditions = [stop]
    moved.orderRef = UNDERLYING_STOP_REF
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


def refuse_wrong_side_of_target(symbol: str, put: bool, level: float, target: float):
    """Refuse an underlying target at or short of the underlying's price: it
    would fire at once. A call gains as the underlying rises, a put as it falls."""
    if target < level if put else target > level:
        return
    raise Refused(
        f"{symbol}: underlying target ${target:,.2f} must be "
        f"{'below' if put else 'above'} ${level:,.2f}"
    )


def describe_underlying_stop(contract: Contract, order: Order) -> str:
    """An underlying stop's price for a message, its target's with no stop:
    `TSLA ≤ 396.00`."""
    stop = underlying_stop_of(order, contract.right)
    if stop is None:
        return f"{contract.symbol}, price unknown"
    price, above = stop["price"], stop["above"]
    if price is None:
        price, above = stop["target"], not above
    return f"{contract.symbol} {'≥' if above else '≤'} {price:,.2f}"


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
    sides = {c.isMore for c in _price_conditions(order)}
    needed = {
        UNDERLYING_STOP_REF: 1,
        UNDERLYING_TARGET_REF: 2,
        UNDERLYING_PROFIT_REF: 1,
    }.get(order.orderRef, 0)
    if len(sides) < needed:
        raise Refused(
            "An underlying stop without its conditions would sell at once, or lose its "
            "target: it was not sent; check the order in TWS"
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
