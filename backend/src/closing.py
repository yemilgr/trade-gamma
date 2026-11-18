"""Close and Close Half of a holding (spec 25, ADR 0006), after trade-kit's
`close_position` and `close_half_position`; and its protective orders, a stop,
a take profit or a trailing stop placed from the chart (spec 37, ADR 0010).

Neither is ever refused for risk: only while orders of other applications
that this client can't manage rest on the holding, or the holding isn't the
one the trader confirmed. The orders of this client are its Brackets' legs
(`openTrades`), which a Close cancels and a Close Half shrinks.
"""

import asyncio
import copy
import logging
import math
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, replace
from datetime import datetime

from ib_async import IB, MarketOrder, Order, Trade

from .answers import all_open_orders
from .contracts import INDICES
from .models import multiplier
from .options import on_tick, option_tick
from .refused import Refused
from .rejections import WARNING_CODES

log = logging.getLogger(__name__)

# How long IB has to confirm a cancel or a shrunk leg
CANCEL_TIMEOUT_SECONDS = 5.0
# The same for an order cancelled from the orders list: IB has taken 20 s to
# confirm a resting limit, which a Close can't wait for (it holds the position)
CANCEL_ORDER_TIMEOUT_SECONDS = 30.0
POLL_SECONDS = 0.1
# IB echoes a shrunk leg (`openOrder`) before its risk check counts the new
# size: a market sent at once is judged against the old legs, as a short sale
# (error 201). A Close Half waits this long after the shrink, and if IB still
# answers 201 resends the market up to `HALF_RETRIES` times, each after the
# same pause, watching each one for `HALF_WATCH_SECONDS`.
SHRINK_SETTLE_SECONDS = 0.7
HALF_RETRIES = 2
HALF_WATCH_SECONDS = 5.0
SHORT_SALE_REJECTION = 201
# A Close Half's market in one of these states was not turned down (`Inactive`,
# which `Trade.isDone` counts as done, is how IB shows a rejection)
ACCEPTED = {"Filled", "Cancelled", "ApiCancelled"}


# The order types whose price can be changed from the chart, and the order
# field that holds it: a limit's price, a stop's trigger
PRICE_FIELDS = {"LMT": "lmtPrice", "STP": "auxPrice"}


def modifiable(order, client_id: int) -> bool:
    """Whether this connection can change the order's price: one with a single
    price, with a client id (a TWS order has none until that client binds it),
    its own or, as the master client (ID 0), anyone's."""
    return (
        order.orderType in PRICE_FIELDS
        and order.orderId != 0
        and (order.clientId == client_id or client_id == 0)
    )


def routable(contract):
    """A copy of a portfolio contract that IB accepts an order on.

    IB's portfolio updates carry the contract with no `exchange` (error 321,
    "Missing order exchange"), so an empty one is routed through SMART; the
    `conId` says which instrument it is.
    """
    if contract.exchange:
        return contract
    routed = copy.copy(contract)
    routed.exchange = "SMART"
    return routed


class Closer:
    def __init__(
        self,
        ib: IB,
        client_id: Callable[[], int],
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable],
        reject: Callable[[Trade, int, str], None] | None = None,
        live_unrealized: Callable[[int], float | None] | None = None,
    ):
        self.ib = ib
        # IB's live P&L of a holding (`AccountStream.live_unrealized`): the
        # portfolio's `marketPrice` updates slowly, so the last price is
        # worked back from it when there is one
        self.live_unrealized = live_unrealized
        # Tells the pages an order of ours IB turned down without an error
        # (`Rejections.report`)
        self.reject = reject
        # The effective client ID, which a settings change may move
        self.client_id = client_id
        self.now = now
        self.sleep = sleep
        # The holdings being closed: a second Close of one, while the first
        # checks it, cancels its legs and sends, would flip the position
        self._closing: set[int] = set()
        # The market orders of a Close Half that shrank its Bracket, by order
        # id, with the resends left: their 201 is the race above, not news
        self._half_retries: dict[int, int] = {}
        self._watchers: set[asyncio.Task] = set()
        # One price change at a time per order: two resent from the same stale
        # copy would undo each other
        self._changing: dict[int, asyncio.Lock] = {}

    async def close(self, con_id: int, quantity: float, half: bool) -> dict:
        """Close the holding (or half of it, rounded up) at market. `quantity`
        is the signed holding the trader confirmed. One at a time per
        holding: another meanwhile is refused."""
        if con_id in self._closing:
            raise Refused("This holding is already being closed: wait for IB to answer")
        self._closing.add(con_id)
        try:
            return await self._close(con_id, quantity, half)
        finally:
            self._closing.discard(con_id)

    async def _close(self, con_id: int, quantity: float, half: bool) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, quantity)
        contract = routable(item.contract)
        name = contract.localSymbol or contract.symbol
        if quantity != int(quantity):
            raise Refused(
                f"{name}: the holding is {quantity:,} and only whole shares or contracts "
                "can be closed here; close it in TWS"
            )
        action = "SELL" if quantity > 0 else "BUY"
        size = abs(int(quantity))
        await self._refuse_if_outside_legs(contract, action, name)

        amount = math.ceil(size / 2) if half else size
        shrunk = False
        if amount == size:
            # Closing everything (a single share or contract has no half)
            await self._cancel_bracket(contract, name)
        else:
            shrunk = await self._shrink_for_half(contract, action, name, size - amount)
            if shrunk:
                await self.sleep(SHRINK_SETTLE_SECONDS)

        order = MarketOrder(action, amount)
        # Said outright: with no TIF, TWS applies its order preset and cancels
        # the order with error 10349 ("TIF was set to DAY based on order preset")
        order.tif = "DAY"
        trade = self.ib.placeOrder(contract, order)
        log.info(
            "%s: %s %s %s @ MKT (ID: %s)",
            "Close Half" if half and amount != size else "Close",
            action,
            amount,
            name,
            trade.order.orderId,
        )
        if shrunk:
            self._watch_half(contract, trade, quantity, name)
        return {"action": action, "quantity": amount, "order_id": trade.order.orderId}

    def holds_rejection(self, order_id: int, code: int) -> bool:
        """Whether `Rejections` should keep quiet about this error: a Close
        Half's market, turned down as a short sale while it has resends left."""
        return code == SHORT_SALE_REJECTION and self._half_retries.get(order_id, 0) > 0

    def _watch_half(self, contract, trade: Trade, quantity: float, name: str):
        self._half_retries[trade.order.orderId] = HALF_RETRIES
        # Listening from now on, not from when the task first runs
        refused: list[tuple[int, str]] = []
        current = [trade.order.orderId]

        def on_error(req_id: int, code: int, text: str, _contract=None):
            if req_id == current[0] and code == SHORT_SALE_REJECTION:
                refused.append((code, text))

        self.ib.errorEvent += on_error
        task = asyncio.ensure_future(
            self._resend_half(contract, trade, quantity, name, refused, current, on_error)
        )
        self._watchers.add(task)
        task.add_done_callback(self._watchers.discard)

    async def _resend_half(
        self, contract, trade: Trade, quantity: float, name: str, refused, current, on_error
    ):
        """Resend the market of a Close Half that IB turned down with 201 (the
        race with the shrunk legs), up to `HALF_RETRIES` times; the one left
        is reported as any rejection."""
        order = trade.order
        try:
            while True:
                if not await self._wait_until(
                    lambda: bool(refused) or trade.orderStatus.status in ACCEPTED or trade.orderStatus.filled > 0,
                    HALF_WATCH_SECONDS,
                ):
                    return  # IB took it, or said nothing within the window
                if not refused:
                    return
                code, text = refused.pop()
                left = self._half_retries.get(order.orderId, 0)
                if left <= 0:
                    return  # Rejections reported this one
                log.warning("%s: Close Half rejected (%s: %s); resending (%s left)", name, code, text, left - 1)
                await self.sleep(SHRINK_SETTLE_SECONDS)
                try:
                    self._holding(contract.conId, quantity)
                    again = MarketOrder(order.action, order.totalQuantity)
                    again.tif = "DAY"
                    new = self.ib.placeOrder(contract, again)
                except Exception as error:
                    log.warning("%s: Close Half not resent: %s", name, error)
                    self._report(trade, code, text)
                    return
                self._half_retries[new.order.orderId] = left - 1
                self._half_retries.pop(order.orderId, None)
                trade, order = new, new.order
                current[0] = order.orderId
        finally:
            self.ib.errorEvent -= on_error
            self._half_retries.pop(order.orderId, None)

    def _report(self, trade: Trade, code: int, text: str):
        if self.reject is not None:
            self.reject(trade, code, text)

    async def break_even_preview(self, con_id: int) -> dict:
        """What BE Stop would do now, for the dialog: nothing is sent. A holding
        no longer held is refused; any other reason it can't run is returned
        with `eligible` false."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, None)
        plan = BreakEven.of(item)
        try:
            self._check_free(con_id)
            await self._check_break_even(item, plan)
            reason = None
        except Refused as refused:
            reason = str(refused)
        stops = self._stop_legs(item.contract, plan.action)
        covered = sum(int(t.order.totalQuantity) for t in stops)
        return {
            "eligible": reason is None,
            "reason": reason,
            "break_even": plan.price,
            "quantity": item.position,
            "last": self._last(item),
            "action": "move" if stops else "create",
            "uncovered": max(0, plan.size - covered) if stops else 0,
        }

    def _check_free(self, con_id: int):
        if con_id in self._closing:
            raise Refused("This holding is already being worked on: wait for IB to answer")

    async def break_even_stop(self, con_id: int, quantity: float) -> dict:
        """Protect the holding at its break-even (spec 35, ADR 0009): the stop
        legs of this client's Brackets are moved to it, else a GTC `STP` for the
        whole holding is created. `quantity` is the signed holding the trader
        confirmed. Never refused for risk. One action at a time per holding."""
        self._check_free(con_id)
        self._closing.add(con_id)
        try:
            return await self._break_even_stop(con_id, quantity)
        finally:
            self._closing.discard(con_id)

    async def _break_even_stop(self, con_id: int, quantity: float) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, quantity)
        plan = BreakEven.of(item)
        await self._check_break_even(item, plan)
        contract = routable(item.contract)
        name = contract.localSymbol or contract.symbol
        stops = self._stop_legs(contract, plan.action)
        if stops:
            ids = await self._move_stops(stops, plan.price, name)
            covered = sum(int(t.order.totalQuantity) for t in stops)
            uncovered = max(0, plan.size - covered)
            done = "move"
        else:
            ids = [await self._create_stop(contract, plan, name)]
            uncovered = 0
            done = "create"
        notice = f"Stop at {plan.price:,.2f}"
        if uncovered:
            notice += f"; {uncovered:,} of {plan.size:,} {name} are not covered by it"
        return {
            "action": done,
            "break_even": plan.price,
            "quantity": item.position,
            "order_ids": ids,
            "uncovered": uncovered,
            "notice": notice,
        }

    async def _check_break_even(self, item, plan: "BreakEven", label: str = "BE Stop"):
        contract = item.contract
        name = contract.localSymbol or contract.symbol
        if item.position < 0 and contract.secType == "OPT":
            raise Refused(f"{name} is a short option: {label} only protects long options")
        if item.position != int(item.position):
            raise Refused(
                f"{name}: the holding is {item.position:,} and only whole shares or "
                "contracts can be protected here; use TWS"
            )
        await self._refuse_if_outside_legs(contract, plan.action, name)
        if any(
            t.order.orderType == "TRAIL" and t.order.action == plan.action
            for t in self._resting(contract)
        ):
            raise Refused("Already trailing")
        if not plan.in_profit(self._last(item)):
            raise Refused("Not in profit yet")

    def _stop_legs(self, contract, action: str) -> list[Trade]:
        """This client's resting stops on the closing side that protect what is
        held (a stop under an Open that hasn't filled does not)."""
        return [
            t for t in _active_legs(self._resting(contract), action) if t.order.orderType == "STP"
        ]

    async def _move_stops(self, stops: list[Trade], price: float, name: str) -> list[int]:
        """Resend each stop with its trigger at `price`; the take profit is
        not touched. Waits for IB to show the new trigger."""
        return await self._move_orders(stops, price, name)

    async def _move_orders(
        self,
        orders: list[Trade],
        price: float,
        name: str,
        field: str = "auxPrice",
        what: str = "stop",
        label: str = "BE Stop",
    ) -> list[int]:
        """Resend each order with its price (`field`: a stop's trigger or a
        limit's price) at `price`. Waits for IB to show it; if one is turned
        down, the ones already moved go back."""
        errors: list[str] = []
        old = {t.order.orderId: getattr(t.order, field) for t in orders}
        sent: list[Trade] = []

        def on_error(req_id: int, code: int, text: str, _contract=None):
            if code not in WARNING_CODES and any(t.order.orderId == req_id for t in orders):
                errors.append(text)

        def rejected() -> bool:
            return bool(errors) or any(
                t.isDone() or t.orderStatus.status == "Inactive" for t in orders
            )

        self.ib.errorEvent += on_error
        try:
            for trade in orders:
                if getattr(trade.order, field) == price:
                    continue
                sent.append(trade)
                moved = copy.copy(trade.order)
                setattr(moved, field, price)
                moved.transmit = True  # legs of a Bracket were placed untransmitted
                self.ib.placeOrder(routable(trade.contract), moved)
                log.info(
                    "%s: %s [%s] on %s: %s -> %s",
                    label, moved.orderType, moved.orderId, name, getattr(trade.order, field), price,
                )
            await self._wait_until(
                lambda: rejected() or all(getattr(t.order, field) == price for t in orders)
            )
        finally:
            self.ib.errorEvent -= on_error
        failure = None
        if errors:
            failure = f"IB rejected the {what} on {name}: {errors[0]}"
        elif rejected():
            failure = f"IB rejected the {what} on {name}"
        elif not all(getattr(t.order, field) == price for t in orders):
            failure = f"IB did not confirm moving the {what} on {name}"
        if failure:
            raise Refused(failure + self._unmove(sent, old, name, field, what, label))
        return [_ident(t.order) for t in orders]

    def _unmove(
        self,
        sent: list[Trade],
        old: dict,
        name: str,
        field: str = "auxPrice",
        what: str = "stop",
        label: str = "BE Stop",
    ) -> str:
        """Send the orders this call moved back to the price they had; returns
        what to add to the refusal ('' when none had been sent)."""
        back = [t for t in sent if not t.isDone()]
        for trade in back:
            restored = copy.copy(trade.order)
            setattr(restored, field, old[trade.order.orderId])
            restored.transmit = True
            self.ib.placeOrder(routable(trade.contract), restored)
            log.info(
                "%s: %s [%s] on %s put back to %s",
                label, restored.orderType, restored.orderId, name, getattr(restored, field),
            )
        if not back:
            return ""
        if len(sent) > 1:
            return f"; the {what}s already moved were put back"
        return "; it was put back"

    async def _create_stop(self, contract, plan: "BreakEven", name: str) -> int:
        order = Order(
            action=plan.action,
            totalQuantity=plan.size,
            orderType="STP",
            auxPrice=plan.price,
            tif="GTC",
            outsideRth=False,
        )
        targets = self._take_profits(contract, plan)
        before = {}
        if targets:
            # One OCA group with the take profit, or both could fill and leave
            # an option short
            group = self._group_for(contract, targets)
            before = await self._regroup(targets, group, name)
            order.ocaGroup, order.ocaType = group, 1
        try:
            trade = await self._send(contract, order, name, "the stop")
        except OrderFailed as failed:
            await self._drop_failed(failed, name)
            self._ungroup(targets, before)
            raise
        return _ident(trade.order)

    def _new_group(self, contract) -> str:
        return f"BE-{contract.conId}-{int(self.now().timestamp() * 1000)}"

    def _group_for(self, contract, targets: list[Trade]) -> str:
        """The OCA group the take profits go into: the one they already share
        when it is ours (an earlier BE Stop made it, and IB refuses to revise
        the group of an order that has one), else a new one; '' with none."""
        if not targets:
            return ""
        shared = {t.order.ocaGroup for t in targets}
        if len(shared) == 1 and (g := shared.pop()).startswith(f"BE-{contract.conId}-"):
            return g
        return self._new_group(contract)

    async def _drop_failed(self, failed: "OrderFailed", name: str):
        """Cancel an order IB did not accept (it may still take it late) and
        tell the page when IB gave no reason."""
        trade = failed.trade
        if not trade.isDone():
            self.ib.cancelOrder(trade.order)
            await self._wait_until(trade.isDone)
        if self.reject and not failed.reported:
            self.reject(trade, 0, failed.text or f"IB did not accept the {trade.order.orderType} order on {name}")

    async def _send(self, contract, order: Order, name: str, what: str) -> Trade:
        """Place a new order and wait until IB accepts it. Refused (`OrderFailed`)
        with IB's reason when it turns it down, or when it doesn't answer."""
        errors: list[str] = []

        def on_error(req_id: int, code: int, text: str, _contract=None):
            if req_id == order.orderId and code not in WARNING_CODES:
                errors.append(text)

        self.ib.errorEvent += on_error
        try:
            trade = self.ib.placeOrder(contract, order)
            log.info(
                "BE: %s %s %s %s @ %s (ID: %s)",
                order.orderType, order.action, order.totalQuantity, name, order.auxPrice,
                trade.order.orderId,
            )
            settled = await self._wait_until(
                lambda: bool(errors)
                or trade.orderStatus.status in ("Submitted", "PreSubmitted", "Filled")
                or trade.orderStatus.status in ("Inactive", "Cancelled", "ApiCancelled")
            )
        finally:
            self.ib.errorEvent -= on_error
        if errors:
            raise OrderFailed(f"IB rejected {what} on {name}: {errors[0]}", trade, errors[0], True)
        if trade.orderStatus.status in ("Inactive", "Cancelled", "ApiCancelled"):
            raise OrderFailed(f"IB rejected {what} on {name}", trade, "", False)
        if not settled:
            raise OrderFailed(f"IB did not confirm {what} on {name}", trade, "", False)
        return trade

    async def break_even_trail_preview(self, con_id: int) -> dict:
        """What BE Trail would do now, for the dialog: nothing is sent. A holding
        no longer held is refused; any other reason it can't run is returned
        with `eligible` false."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, None)
        plan = BreakEven.of(item)
        try:
            self._check_free(con_id)
            await self._check_break_even(item, plan, "BE Trail")
            reason = None
        except Refused as refused:
            reason = str(refused)
        return {
            "eligible": reason is None,
            "reason": reason,
            "break_even": plan.price,
            "quantity": item.position,
            "last": self._last(item),
            "distance": None if reason else plan.distance(self._last(item)),
            "take_profit_kept": False if reason else bool(self._take_profits(item.contract, plan)),
        }

    async def break_even_trail(self, con_id: int, quantity: float) -> dict:
        """Replace the holding's stop with a GTC trailing stop that starts at
        its break-even (spec 35, ADR 0009). The take profit and the `TRAIL`
        share an OCA group so only one can close the holding (an option is
        never left short): the take profit is regrouped, the stop legs are
        cancelled and confirmed, then the `TRAIL` is sent; if it fails the stops
        are put back. `quantity` is the signed holding the trader confirmed.
        One action at a time per holding."""
        self._check_free(con_id)
        self._closing.add(con_id)
        try:
            return await self._break_even_trail(con_id, quantity)
        finally:
            self._closing.discard(con_id)

    async def _break_even_trail(self, con_id: int, quantity: float) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, quantity)
        plan = BreakEven.of(item)
        await self._check_break_even(item, plan, "BE Trail")
        contract = routable(item.contract)
        name = contract.localSymbol or contract.symbol
        distance = plan.distance(self._last(item))
        if distance < plan.tick:
            raise Refused("Not in profit yet")
        targets = self._take_profits(contract, plan)
        stops = self._stop_legs(contract, plan.action)
        group = self._group_for(contract, targets)

        before = {}
        if targets:
            before = await self._regroup(targets, group, name)
        if stops:
            await self._cancel_stops(stops, contract, targets, before, name)

        trail = Order(
            action=plan.action,
            totalQuantity=plan.size,
            orderType="TRAIL",
            auxPrice=distance,
            trailStopPrice=plan.price,
            tif="GTC",
            outsideRth=False,
            ocaGroup=group,
            ocaType=1 if group else 0,
        )
        try:
            sent = await self._send(contract, trail, name, "the trailing stop")
        except OrderFailed as failed:
            await self._give_up_trail(failed, stops, targets, before, contract, name)
            raise
        return {
            "action": "trail",
            "break_even": plan.price,
            "quantity": item.position,
            "order_ids": [_ident(sent.order)],
            "distance": distance,
            "take_profit_kept": bool(targets),
            "notice": f"Trailing from {plan.price:,.2f}, {distance:,.2f} behind",
        }

    def _take_profits(self, contract, plan: "BreakEven") -> list[Trade]:
        return [
            t
            for t in _active_legs(self._resting(contract), plan.action)
            if t.order.orderType == "LMT"
        ]

    async def _regroup(
        self, targets: list[Trade], group: str, name: str, what: str = "take profit"
    ) -> dict:
        """Resend the take profits in the OCA group, and return the groups they
        left. If IB turns any down, the ones already moved go back to their
        group and everything is refused."""
        before = {t.order.orderId: (t.order.ocaGroup, t.order.ocaType) for t in targets}
        moving = [t for t in targets if t.order.ocaGroup != group]
        errors: list[str] = []

        def on_error(req_id: int, code: int, text: str, _contract=None):
            if code not in WARNING_CODES and any(t.order.orderId == req_id for t in targets):
                errors.append(text)

        def rejected() -> bool:
            return bool(errors) or any(
                t.isDone() or t.orderStatus.status == "Inactive" for t in targets
            )

        self.ib.errorEvent += on_error
        try:
            for trade in moving:
                moved = copy.copy(trade.order)
                moved.ocaGroup = group
                moved.ocaType = 1
                moved.transmit = True  # legs of a Bracket were placed untransmitted
                self.ib.placeOrder(routable(trade.contract), moved)
                log.info(
                    "BE Trail: %s [%s] on %s into OCA group %s",
                    moved.orderType, moved.orderId, name, group,
                )
            await self._wait_until(
                lambda: rejected() or all(t.order.ocaGroup == group for t in targets)
            )
        finally:
            self.ib.errorEvent -= on_error
        if all(t.order.ocaGroup == group for t in targets) and not rejected():
            return before
        self._ungroup(targets, before)
        rest = "; nothing else was touched"
        if errors:
            raise Refused(f"IB rejected the {what} change on {name}: {errors[0]}{rest}")
        if rejected():
            raise Refused(f"IB rejected the {what} change on {name}{rest}")
        raise Refused(f"IB did not confirm the {what} change on {name}{rest}")

    def _ungroup(self, targets: list[Trade], before: dict):
        """Send the take profits back to the OCA groups they were in."""
        for trade in targets:
            old = before[trade.order.orderId]
            if trade.order.ocaGroup == old[0] or trade.isDone():
                continue
            back = copy.copy(trade.order)
            back.ocaGroup, back.ocaType = old
            back.transmit = True
            self.ib.placeOrder(routable(trade.contract), back)

    async def _cancel_stops(self, stops: list[Trade], contract, targets, before, name: str):
        for trade in stops:
            self.ib.cancelOrder(trade.order)
            log.info(
                "BE Trail: cancelling %s [%s] on %s",
                trade.order.orderType, trade.order.orderId, name,
            )
        if await self._wait_until(lambda: all(t.isDone() for t in stops)):
            return
        # The take profit goes back beside the stop it was tied to (else both
        # could fill); a stop IB did cancel is put back, one it didn't still
        # protects
        self._ungroup(targets, before)
        problems = await self._restore(
            [t for t in stops if t.isDone()], None, contract, name
        )
        raise Refused(
            f"IB did not confirm cancelling the stop on {name}; the trailing stop was "
            f"not sent and the stop may still protect it{problems}"
        )

    async def _give_up_trail(self, failed: "OrderFailed", stops, targets, before, contract, name):
        """The `TRAIL` did not go through: cancel it (IB may still accept it
        late), send the take profits back to the OCA group they were in, put
        each cancelled stop back in that same group (its Bracket parent, long
        filled, is not restored) and say so."""
        await self._drop_failed(failed, name)
        self._ungroup(targets, before)
        problems = await self._restore(stops, None, contract, name)
        if not stops:
            raise Refused(f"{failed}; the holding has no trailing stop")
        if problems:
            raise Refused(f"{failed}; the holding has NO stop now{problems}")
        raise Refused(f"{failed}; the stop was put back")

    async def _restore(self, stops: list[Trade], group: str | None, contract, name: str) -> str:
        """Put a `STP` back where each cancelled stop was, in `group` (None: in
        the OCA group it had). Returns what went wrong, for the message ('' when
        all are back)."""
        problems = []
        for old in stops:
            order = Order(
                action=old.order.action,
                totalQuantity=old.order.totalQuantity,
                orderType=old.order.orderType,
                auxPrice=old.order.auxPrice,
                lmtPrice=old.order.lmtPrice,
                tif="GTC",
                outsideRth=old.order.outsideRth,
                ocaGroup=old.order.ocaGroup if group is None else group,
                ocaType=old.order.ocaType if group is None else (1 if group else 0),
            )
            if old.order.orderType == "TRAIL":
                order.trailStopPrice = old.order.trailStopPrice
            try:
                await self._send(contract, order, name, "the restored stop")
            except OrderFailed as failed:
                if self.reject and not failed.reported:
                    self.reject(
                        failed.trade, 0, failed.text or f"IB did not accept the STP order on {name}"
                    )
                problems.append(str(failed))
                log.error("BE Trail: could not restore the stop on %s: %s", name, failed)
        return "; " + "; ".join(problems) if problems else ""

    # --- Protective orders from the chart (spec 37, ADR 0010) -----------------

    async def protect_preview(self, con_id: int, kind: str, price: float) -> dict:
        """What placing a `kind` ('stop', 'take_profit' or 'trail') at `price`
        would do to the holding now, for the dialog: nothing is sent. A holding
        no longer held is refused; any other reason it can't run is returned
        with `eligible` false."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        _check_kind(kind)
        item = self._holding(con_id, None)
        plan = self._plan_at(item, price)
        try:
            self._check_free(con_id)
            await self._check_protect(item, plan, kind)
            reason = None
        except Refused as refused:
            reason = str(refused)
        stops, trails, targets = self._protective(item.contract, plan)
        return {
            "eligible": reason is None,
            "reason": reason,
            "price": plan.price,
            "quantity": item.position,
            "last": self._last(item),
            "action": _protect_action(kind, stops, trails, targets),
            "distance": plan.distance(self._last(item)) if kind == "trail" and not reason else None,
            "replaces": "trail" if trails and kind == "stop" else (
                "stop" if stops and kind == "trail" else None
            ),
        }

    async def protect(self, con_id: int, kind: str, price: float, quantity: float) -> dict:
        """Place a stop, a take profit or a trailing stop for the whole holding
        at `price` (spec 37, ADR 0010): the orders of that kind it already has
        are moved, else one is created; a stop and a trailing stop replace each
        other. `quantity` is the signed holding the trader confirmed. Never
        refused for risk. One action at a time per holding."""
        _check_kind(kind)
        self._check_free(con_id)
        self._closing.add(con_id)
        try:
            return await self._protect(con_id, kind, price, quantity)
        finally:
            self._closing.discard(con_id)

    async def _protect(self, con_id: int, kind: str, price: float, quantity: float) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, quantity)
        plan = self._plan_at(item, price)
        await self._check_protect(item, plan, kind)
        contract = routable(item.contract)
        name = contract.localSymbol or contract.symbol
        stops, trails, targets = self._protective(contract, plan)
        action = _protect_action(kind, stops, trails, targets)
        uncovered = 0
        distance = None
        if kind == "take_profit":
            if targets:
                ids = await self._move_orders(
                    targets, plan.price, name, "lmtPrice", "take profit", "Take profit"
                )
                uncovered = max(0, plan.size - sum(int(t.order.totalQuantity) for t in targets))
            else:
                order = Order(
                    action=plan.action,
                    totalQuantity=plan.size,
                    orderType="LMT",
                    lmtPrice=plan.price,
                    tif="GTC",
                    outsideRth=False,
                )
                ids = [await self._swap(contract, name, [], stops + trails, order, "the take profit", "stop")]
            notice = f"Take profit at {plan.price:,.2f}"
        elif kind == "stop":
            if action == "move":
                ids = await self._move_orders(stops, plan.price, name, label="Stop")
                uncovered = max(0, plan.size - sum(int(t.order.totalQuantity) for t in stops))
            else:
                order = Order(
                    action=plan.action,
                    totalQuantity=plan.size,
                    orderType="STP",
                    auxPrice=plan.price,
                    tif="GTC",
                    outsideRth=False,
                )
                ids = [await self._swap(contract, name, stops + trails, targets, order, "the stop")]
            notice = f"Stop at {plan.price:,.2f}"
        else:
            distance = plan.distance(self._last(item))
            order = Order(
                action=plan.action,
                totalQuantity=plan.size,
                orderType="TRAIL",
                auxPrice=distance,
                trailStopPrice=plan.price,
                tif="GTC",
                outsideRth=False,
            )
            ids = [await self._swap(contract, name, stops + trails, targets, order, "the trailing stop")]
            notice = f"Trailing from {plan.price:,.2f}, {distance:,.2f} behind"
        if uncovered:
            notice += f"; {uncovered:,} of {plan.size:,} {name} are not covered by it"
        return {
            "action": action,
            "kind": kind,
            "price": plan.price,
            "quantity": item.position,
            "order_ids": ids,
            "uncovered": uncovered,
            "distance": distance,
            "notice": notice,
        }

    # --- A Bracket put on a holding (spec 45, ADR 0015) -----------------------

    async def bracket_preview(self, con_id: int) -> dict:
        """What the Bracket dialog needs of the holding now: its average price,
        last price and tick, the prices of the stop and take profit it already
        has (the dialog edits them), and whether it is `eligible`, else the
        `reason`. Sends nothing."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, None)
        plan = BreakEven.of(item)
        last = self._last(item)
        try:
            self._check_free(con_id)
            await self._refuse_if_outside_legs(item.contract, plan.action, _name(item.contract))
            reason = None
        except Refused as refused:
            reason = str(refused)
        stops, trails, targets = self._protective(item.contract, plan)
        stop = next(iter(stops), None)
        target = next(iter(targets), None)
        return {
            "eligible": reason is None,
            "reason": reason,
            "quantity": item.position,
            "average": item.averageCost / multiplier(item.contract),
            "last": last,
            "tick": option_tick(last, plan.index) if plan.option and last else plan.tick,
            "option": plan.option,
            "stop": stop.order.auxPrice if stop else None,
            "take_profit": target.order.lmtPrice if target else None,
            "trailing": bool(trails),
        }

    async def bracket(
        self, con_id: int, stop: float | None, take_profit: float | None, quantity: float
    ) -> dict:
        """Put a stop and a take profit on the whole holding at once (spec 45,
        ADR 0015), each as `protect` does: moved if the holding has one, else
        created, the two in one OCA group. Both prices are checked before
        anything is sent. The stop goes first; if the take profit is then
        refused the stop stays, and the error says so. Never refused for risk."""
        if stop is None and take_profit is None:
            raise Refused("A Bracket needs a stop, a take profit or both")
        self._check_free(con_id)
        self._closing.add(con_id)
        try:
            return await self._bracket(con_id, stop, take_profit, quantity)
        finally:
            self._closing.discard(con_id)

    async def _bracket(
        self, con_id: int, stop: float | None, take_profit: float | None, quantity: float
    ) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, quantity)
        for kind, price in (("stop", stop), ("take_profit", take_profit)):
            if price is not None:
                await self._check_protect(item, self._plan_at(item, price), kind)
        contract = routable(item.contract)
        plan = BreakEven.of(item)
        stops, trails, targets = self._protective(contract, plan)
        existing = stops + trails + targets
        groups = {t.order.ocaGroup for t in existing}
        shared = len(groups) == 1 and next(iter(groups)).startswith(f"BE-{contract.conId}-")
        if not existing or not shared:
            # IB never revises the OCA group of a live order (10327), so the
            # legs are born in a group of their own, and the orders the holding
            # has outside one are cancelled and sent again beside them
            return await self._bracket_in_new_group(item, contract, existing, stop, take_profit)
        notices, ids, placed = [], [], None
        for kind, price in (("stop", stop), ("take_profit", take_profit)):
            if price is None:
                continue
            try:
                done = await self._protect(con_id, kind, price, quantity)
            except Refused as refused:
                if placed is None:
                    raise
                raise Refused(f"{placed}; the {_LABELS[kind]} was not placed: {refused}") from refused
            placed = done["notice"]
            notices.append(done["notice"])
            ids += done["order_ids"]
        return {"quantity": item.position, "order_ids": ids, "notice": "; ".join(notices)}

    async def _bracket_in_new_group(
        self, item, contract, existing: list[Trade], stop: float | None, take_profit: float | None
    ) -> dict:
        if existing and (stop is None or take_profit is None):
            raise Refused(
                f"{_name(contract)} has orders outside an OCA group: set both legs of the "
                "Bracket so they can be sent again together"
            )
        name = _name(contract)
        group = self._new_group(contract)
        notices, ids, old = [], [], existing
        for kind, price, order_type in (("stop", stop, "STP"), ("take_profit", take_profit, "LMT")):
            if price is None:
                continue
            plan = self._plan_at(item, price)
            order = Order(
                action=plan.action,
                totalQuantity=plan.size,
                orderType=order_type,
                tif="GTC",
                outsideRth=False,
            )
            if kind == "stop":
                order.auxPrice = plan.price
            else:
                order.lmtPrice = plan.price
            try:
                ids.append(
                    await self._swap(
                        contract, name, old, [], order, f"the {_LABELS[kind]}", group=group
                    )
                )
            except Refused as refused:
                if not notices:
                    raise
                raise Refused(f"{notices[-1]}; the {_LABELS[kind]} was not placed: {refused}") from refused
            old = []
            notices.append(f"{_LABELS[kind].capitalize()} at {plan.price:,.2f}")
        return {"quantity": item.position, "order_ids": ids, "notice": "; ".join(notices)}

    def _plan_at(self, item, price: float) -> "BreakEven":
        """The holding's side, size and tick, with `price` snapped to the tick
        of that price (an option's tick changes with its price)."""
        plan = BreakEven.of(item)
        tick = option_tick(price, plan.index) if plan.option else plan.tick
        return replace(plan, price=on_tick(price, tick), tick=tick)

    def _protective(self, contract, plan: "BreakEven") -> tuple[list[Trade], list[Trade], list[Trade]]:
        """This client's resting stops, trailing stops and take profits that
        protect the holding."""
        active = _active_legs(self._resting(contract), plan.action)
        return (
            [t for t in active if t.order.orderType == "STP"],
            [t for t in active if t.order.orderType == "TRAIL"],
            [t for t in active if t.order.orderType == "LMT"],
        )

    async def _check_protect(self, item, plan: "BreakEven", kind: str):
        contract = item.contract
        name = contract.localSymbol or contract.symbol
        if item.position < 0 and contract.secType == "OPT":
            raise Refused(f"{name} is a short option: only long options are protected")
        if item.position != int(item.position):
            raise Refused(
                f"{name}: the holding is {item.position:,} and only whole shares or "
                "contracts can be protected here; use TWS"
            )
        await self._refuse_if_outside_legs(contract, plan.action, name)
        last = self._last(item)
        if not last or last <= 0:
            raise Refused(f"No market price for {name} yet")
        # A stop (and the start of a trail) is on the loss side of the market
        # and a take profit on the profit side, at least a tick away
        below = plan.long == (kind != "take_profit")
        gap = round((plan.price - last) / plan.tick, 6)
        if below and gap > -1:
            raise Refused(f"A {_LABELS[kind]} must be below the market ({last:,.2f})")
        if not below and gap < 1:
            raise Refused(f"A {_LABELS[kind]} must be above the market ({last:,.2f})")
        if kind == "trail" and plan.distance(last) < plan.tick:
            raise Refused("The trailing distance is under a tick")

    async def _swap(
        self,
        contract,
        name: str,
        old: list[Trade],
        partners: list[Trade],
        order: Order,
        what: str,
        partner_what: str = "take profit",
        group: str | None = None,
    ) -> int:
        """Send `order`, replacing the `old` orders, in one OCA group with the
        `partners` (the other side of the holding's protection: only one of
        them may close it, or an option is left short). Same order of
        operations as BE Trail (ADR 0009): regroup the partners, cancel `old`
        and wait for IB, send; if the new order fails, put everything back."""
        # An explicit `group` is a new one the order is born in: no live order
        # is revised, which IB refuses (10327)
        group = self._group_for(contract, partners) if group is None else group
        before = {}
        if partners:
            before = await self._regroup(partners, group, name, partner_what)
        if old:
            await self._cancel_old(old, contract, partners, before, name, what)
        order.ocaGroup = group
        order.ocaType = 1 if group else 0
        try:
            sent = await self._send(contract, order, name, what)
        except OrderFailed as failed:
            await self._drop_failed(failed, name)
            self._ungroup(partners, before)
            problems = await self._restore(old, None, contract, name)
            if not old:
                raise
            if problems:
                raise Refused(f"{failed}; the holding has NO stop now{problems}")
            raise Refused(f"{failed}; the previous order was put back")
        return _ident(sent.order)

    async def _cancel_old(self, old: list[Trade], contract, partners, before, name: str, what: str):
        for trade in old:
            self.ib.cancelOrder(trade.order)
            log.info(
                "Protect: cancelling %s [%s] on %s", trade.order.orderType, trade.order.orderId, name
            )
        if await self._wait_until(lambda: all(t.isDone() for t in old)):
            return
        # The partners go back beside what they were tied to; an order IB did
        # cancel is put back, one it didn't still protects
        self._ungroup(partners, before)
        problems = await self._restore([t for t in old if t.isDone()], None, contract, name)
        raise Refused(
            f"IB did not confirm cancelling the previous order on {name}; {what} was "
            f"not sent and it may still protect the holding{problems}"
        )

    def _last(self, item) -> float:
        """The holding's last price per share or contract. From IB's live P&L
        (what the page shows) when known: (cost + P&L) / (size x multiplier);
        else the portfolio's `marketPrice`, which IB refreshes slowly."""
        live = self.live_unrealized(item.contract.conId) if self.live_unrealized else None
        size = item.position * multiplier(item.contract)
        if live is not None and size:
            last = round((item.averageCost * item.position + live) / size, 4)
            if last > 0:
                return last
        return item.marketPrice

    def _holding(self, con_id: int, quantity: float | None):
        accounts = self.ib.managedAccounts()
        items = self.ib.portfolio(accounts[0] if accounts else "")
        item = next((i for i in items if i.contract.conId == con_id), None)
        if item is None or item.position == 0:
            raise Refused("The holding is no longer held; nothing was sent")
        if quantity is not None and item.position != quantity:
            raise Refused(
                f"The holding is now {item.position:,.0f}, not {quantity:,.0f}; nothing was sent"
            )
        return item

    def _manageable(self, trade: Trade) -> bool:
        """An order this client may modify or cancel: its own, with an id."""
        order = trade.order
        return order.clientId == self.client_id() and order.orderId != 0

    async def _refuse_if_outside_legs(self, contract, action: str, name: str):
        """Closing-side orders this client can't manage (an SL/TP placed by
        hand in TWS) can't be shrunk or cancelled, and selling on top of them
        sells more than is held."""
        outside = [
            trade
            for trade in await all_open_orders(self.ib)
            if trade.contract.conId == contract.conId
            and not trade.isDone()
            and trade.order.action == action
            and not self._manageable(trade)
        ]
        if outside:
            orders = ", ".join(f"{t.order.orderType} [{t.order.permId}]" for t in outside)
            raise Refused(
                f"{name} has orders placed outside this app ({orders}): cancel or "
                "resize them in TWS first; nothing was sent"
            )

    def _resting(self, contract) -> list[Trade]:
        return [
            t
            for t in self.ib.openTrades()
            if t.contract.conId == contract.conId and self._manageable(t)
        ]

    async def _wait_until(
        self, condition: Callable[[], bool], seconds: float | None = None
    ) -> bool:
        deadline = self.now().timestamp() + (seconds or CANCEL_TIMEOUT_SECONDS)
        while not condition():
            if self.now().timestamp() >= deadline:
                return False
            await self.sleep(POLL_SECONDS)
        return True

    async def cancel(self, order_id: int) -> dict:
        """Cancel a live order of the account, whichever application placed it,
        with its Bracket: a leg takes its sibling and a parent still resting
        with it, a parent its legs. `order_id` is the one the orders list
        shows (the permanent id, else the client's). Refused when IB doesn't
        confirm every cancel."""
        trades = await self._live_orders()
        target = next(
            (t for t in trades if (t.order.permId or t.order.orderId) == order_id), None
        )
        if target is None:
            raise Refused("That order is no longer open")
        group = self._bracket_of(target, trades)
        name = target.contract.symbol
        # IB cancels an order by its client's id: another client's, only for the
        # master client (ID 0), and a TWS order has none until that client binds it
        outside = [t for t in group if not self._manageable(t)]
        if any(t.order.orderId == 0 for t in outside) and self.client_id() != 0:
            raise Refused(
                f"The order on {name} was placed in TWS: IB only lets the master API "
                "client (client ID 0) cancel those; set IB_CLIENT_ID=0 or cancel it in TWS"
            )
        for trade in group:
            self.ib.cancelOrder(trade.order)
            log.info(
                "Cancelling %s [%s] of client %s on %s",
                trade.order.orderType,
                trade.order.orderId or trade.order.permId,
                trade.order.clientId,
                name,
            )
        if not await self._wait_until(
            lambda: all(t.isDone() for t in group), CANCEL_ORDER_TIMEOUT_SECONDS
        ):
            hint = (
                "; IB only lets the master API client (client ID 0) cancel the orders "
                "of other applications"
                if outside and self.client_id() != 0
                else ""
            )
            raise Refused(f"IB did not confirm cancelling the order on {name}{hint}")
        return {"cancelled": [_ident(t.order) for t in group]}

    async def change_price(self, order_id: int, price: float) -> dict:
        """Resend a live order with only its price changed (spec 32, ADR 0007):
        a limit's price or a stop's trigger, snapped to the tick. Quantity,
        side, type and the rest of its Bracket are untouched. `order_id` is the
        one the orders list shows. Refused when this connection can't modify
        it, the price is on the wrong side for a take profit or a stop loss,
        or IB doesn't take the change."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        lock = self._changing.setdefault(order_id, asyncio.Lock())
        try:
            async with lock:
                return await self._change_price(order_id, price)
        finally:
            if not lock.locked() and self._changing.get(order_id) is lock:
                del self._changing[order_id]

    async def _change_price(self, order_id: int, price: float) -> dict:
        trades = await self._live_orders()
        target = next(
            (t for t in trades if (t.order.permId or t.order.orderId) == order_id), None
        )
        if target is None:
            raise Refused("That order is no longer open")
        order, contract = target.order, target.contract
        name = contract.localSymbol or contract.symbol
        field = PRICE_FIELDS.get(order.orderType)
        if field is None:
            raise Refused(f"A {order.orderType} order has no single price to change here")
        if order.orderId == 0:
            raise Refused(
                f"The order on {name} was placed in TWS and has no API id: change it in TWS"
            )
        if order.clientId != self.client_id() and self.client_id() != 0:
            raise Refused(
                f"The order on {name} belongs to another application: IB only lets the "
                "master API client (client ID 0) change it; set IB_CLIENT_ID=0 or change it in TWS"
            )
        tick = option_tick(price, contract.symbol in INDICES) if contract.secType == "OPT" else 0.01
        snapped = on_tick(price, tick)
        if snapped <= 0:
            raise Refused("The price must be above zero")
        if snapped == getattr(order, field):
            return {"order_id": order.orderId, "price": snapped}
        self._refuse_wrong_side(target, trades, snapped, name)

        def same_order(t: Trade) -> bool:
            return t.order.orderId == order.orderId and t.order.clientId == order.clientId

        # IB confirms by sending the order back with the new price (an
        # openOrder, which replaces `trade.order`: placeOrder's Trade may not be
        # the one kept), or turns it down: a status that ends it, or an error
        # for the order's id
        seen = {"price": False, "done": False, "error": None}
        placed: list[Trade] = []

        def on_open(t: Trade):
            if same_order(t) and getattr(t.order, field) == snapped:
                seen["price"] = True

        def on_status(t: Trade):
            if same_order(t) and t.isDone():
                seen["done"] = True

        def on_error(req_id: int, code: int, text: str, _contract=None):
            if req_id == order.orderId and code not in WARNING_CODES:
                seen["error"] = text

        def known() -> list[Trade]:
            return [*placed, *(t for t in self.ib.trades() if same_order(t))]

        def settled() -> bool:
            return (
                seen["error"] is not None
                or seen["done"]
                or seen["price"]
                or any(t.isDone() or getattr(t.order, field) == snapped for t in known())
            )

        self.ib.openOrderEvent += on_open
        self.ib.orderStatusEvent += on_status
        self.ib.errorEvent += on_error
        try:
            new = copy.copy(order)
            setattr(new, field, snapped)
            new.transmit = True  # legs of a Bracket were placed untransmitted
            placed.append(self.ib.placeOrder(routable(contract), new))
            log.info(
                "Changing %s [%s] on %s: %s %s -> %s",
                order.orderType, order.orderId, name, field, getattr(order, field), snapped,
            )
            confirmed = await self._wait_until(settled, CANCEL_ORDER_TIMEOUT_SECONDS)
        finally:
            self.ib.openOrderEvent -= on_open
            self.ib.orderStatusEvent -= on_status
            self.ib.errorEvent -= on_error
        if seen["error"] is not None:
            raise Refused(f"IB rejected the new price of the order on {name}: {seen['error']}")
        if seen["done"] or any(t.isDone() for t in known()):
            raise Refused(f"IB rejected the new price of the order on {name}")
        if not confirmed:
            raise Refused(f"IB did not confirm the new price of the order on {name}")
        return {"order_id": order.orderId, "price": snapped}

    def _refuse_wrong_side(self, target: Trade, trades: list[Trade], price: float, name: str):
        """A take profit (limit) stays beyond what it protects and a stop loss
        short of it: of its entry while the entry rests (a Bracket's legs), else
        of the holding's average price when it closes it. Orders that protect
        nothing are free."""
        order = target.order
        if not order.parentId:
            self._refuse_past_legs(target, trades, price, name)
        reference = None
        parent = next(
            (
                t
                for t in trades
                if order.parentId
                and t.order.clientId == order.clientId
                and t.order.orderId == order.parentId
            ),
            None,
        )
        if parent is not None:
            for kind, field in PRICE_FIELDS.items():
                if parent.order.orderType == kind:
                    reference = getattr(parent.order, field)
        else:
            accounts = self.ib.managedAccounts()
            held = next(
                (
                    i
                    for i in self.ib.portfolio(accounts[0] if accounts else "")
                    if i.contract.conId == target.contract.conId
                ),
                None,
            )
            closes = held is not None and (
                (held.position > 0 and order.action == "SELL")
                or (held.position < 0 and order.action == "BUY")
            )
            if closes:
                reference = held.averageCost / multiplier(held.contract)
        if reference is None:
            return
        # Selling closes a long, whose profit lies above what it cost
        up = order.action == "SELL"
        if order.orderType == "LMT":
            if price <= reference if up else price >= reference:
                raise Refused(
                    f"A take profit on {name} must be {'above' if up else 'below'} "
                    f"{reference:,.2f}, where it was entered"
                )
        elif price >= reference if up else price <= reference:
            raise Refused(
                f"A stop loss on {name} must be {'below' if up else 'above'} "
                f"{reference:,.2f}, where it was entered"
            )

    @staticmethod
    def _refuse_past_legs(target: Trade, trades: list[Trade], price: float, name: str):
        """The entry of a Bracket still resting stays short of its take profit
        and beyond its stop loss (a long entry, whose legs sell; the other way
        round for a short), as its legs are judged against it."""
        order = target.order
        for leg in trades:
            if leg.order.parentId != order.orderId or leg.order.clientId != order.clientId:
                continue
            up = leg.order.action == "SELL"
            if leg.order.orderType == "LMT":
                other = leg.order.lmtPrice
                bad = price >= other if up else price <= other
                what = "take profit"
            elif leg.order.orderType == "STP":
                other = leg.order.auxPrice
                bad = price <= other if up else price >= other
                what = "stop loss"
            else:
                continue
            if bad:
                raise Refused(
                    f"The entry of {name} can't be moved to {price:,.2f}: its {what} at "
                    f"{other:,.2f} would be on the wrong side of it"
                )

    async def _live_orders(self) -> list[Trade]:
        """The live orders of the account of every application: this client's
        (`openTrades`) and the rest IB lists, one each."""
        accounts = self.ib.managedAccounts()
        seen: dict[tuple, Trade] = {}
        for trade in [*self.ib.openTrades(), *await all_open_orders(self.ib)]:
            order = trade.order
            if trade.isDone() or (order.account and accounts and order.account not in accounts):
                continue
            key = (order.clientId, order.orderId) if order.orderId else (order.permId,)
            seen.setdefault(key, trade)
        return list(seen.values())

    @staticmethod
    def _bracket_of(target: Trade, trades: list[Trade]) -> list[Trade]:
        """The order with the Bracket it belongs to: those of its client that
        share the parent (or are it or its legs), and those in its OCA group
        (a Bracket put on a holding, spec 45, has no parent)."""
        order = target.order
        root = order.parentId or order.orderId
        if not root:
            return [target]
        return [
            t
            for t in trades
            if t.order.clientId == order.clientId
            and t.contract.conId == target.contract.conId
            and (
                root in (t.order.orderId, t.order.parentId)
                or (order.ocaGroup and t.order.ocaGroup == order.ocaGroup)
            )
        ]

    async def _cancel_bracket(self, contract, name: str):
        """Cancel the holding's resting legs first: a stop left behind would
        open the position again, reversed, when triggered."""
        bracket = self._resting(contract)
        for trade in bracket:
            self.ib.cancelOrder(trade.order)
            log.info("Cancelling %s [%s] on %s", trade.order.orderType, trade.order.orderId, name)
        if not await self._wait_until(lambda: all(t.isDone() for t in bracket)):
            raise Refused(
                f"IB did not confirm cancelling the SL/TP on {name}; the close was "
                "not sent and the stop still protects it"
            )

    async def _shrink_for_half(self, contract, action: str, name: str, remaining: int) -> bool:
        """Shrink the legs for a Close Half; whether any was shrunk or cancelled."""
        resting = self._resting(contract)
        # A partly filled Open's legs protect its filled part, but can't be
        # told apart from the unfilled part's
        if any(t.order.action != action and t.orderStatus.filled > 0 for t in resting):
            raise Refused(
                f"{name} has a partly filled Open; try again once it fills or is cancelled"
            )
        legs = _active_legs(resting, action)
        filled_before = [leg.orderStatus.filled for leg in legs]
        confirmed, touched = await self._shrink_bracket_legs(legs, remaining, name)
        if any(leg.orderStatus.filled > before for leg, before in zip(legs, filled_before)):
            raise Refused(
                f"An SL/TP on {name} filled while its Bracket shrank; Close Half was "
                "not sent: check the position and its SL/TP"
            )
        if not confirmed:
            raise Refused(
                f"IB did not confirm shrinking the SL/TP on {name}; Close Half was not "
                "sent, its SL/TP may now cover less than the position"
            )
        return touched

    async def _shrink_bracket_legs(
        self, legs: list[Trade], remaining: int, name: str
    ) -> tuple[bool, bool]:
        """Shrink the legs to cover at most `remaining`. A Bracket (grouped by
        its parent, else its OCA group) covers its largest leg; the excess
        comes off the newest first and one shrunk to nothing is cancelled.
        Returns whether IB confirmed it and whether any leg was touched."""
        brackets: dict[int | str, list[Trade]] = {}
        for leg in legs:
            order = leg.order
            key = order.parentId or order.ocaGroup or order.orderId
            brackets.setdefault(key, []).append(leg)

        def size_of(bracket: list[Trade]) -> int:
            return max(int(leg.order.totalQuantity) for leg in bracket)

        excess = sum(size_of(b) for b in brackets.values()) - remaining
        newest_first = sorted(
            brackets.values(),
            key=lambda b: max((leg.order.permId, leg.order.orderId) for leg in b),
            reverse=True,
        )
        changes: list[tuple[Trade, int]] = []
        cancels: list[Trade] = []
        for bracket in newest_first:
            if excess <= 0:
                break
            cut = min(excess, size_of(bracket))
            size = size_of(bracket) - cut
            excess -= cut
            for leg in bracket:
                if leg.order.totalQuantity <= size:
                    continue
                if size == 0:
                    self.ib.cancelOrder(leg.order)
                    cancels.append(leg)
                    log.info("Cancelling %s [%s] on %s", leg.order.orderType, leg.order.orderId, name)
                    continue
                # IB confirms a modify by updating the resting order: send a copy
                smaller = copy.copy(leg.order)
                smaller.totalQuantity = size
                smaller.transmit = True  # SL legs were placed untransmitted
                self.ib.placeOrder(routable(leg.contract), smaller)
                changes.append((leg, size))
                log.info("Shrinking %s [%s] on %s to %s", smaller.orderType, smaller.orderId, name, size)
        confirmed = await self._wait_until(
            lambda: all(leg.isDone() for leg in cancels)
            and all(leg.order.totalQuantity == size for leg, size in changes)
        )
        return confirmed, bool(cancels or changes)


class OrderFailed(Refused):
    """A new order IB did not accept: the `trade`, IB's `text` if it sent one
    and whether the error `reported` it already (`Rejections` told the pages)."""

    def __init__(self, message: str, trade: Trade, text: str, reported: bool):
        super().__init__(message)
        self.trade = trade
        self.text = text
        self.reported = reported


@dataclass(frozen=True)
class BreakEven:
    """Where a holding's stop goes: its average price per share or contract,
    on the tick of the instrument, rounded to the profit side."""

    price: float
    tick: float
    long: bool
    size: int
    option: bool = False
    index: bool = False

    @classmethod
    def of(cls, item) -> "BreakEven":
        contract = item.contract
        average = item.averageCost / multiplier(contract)
        long = item.position > 0
        tick = option_tick(average, contract.symbol in INDICES) if contract.secType == "OPT" else 0.01
        steps = round(average / tick, 6)  # floats: 100.0 / 0.01 may be 10000.000000000002
        steps = math.ceil(steps) if long else math.floor(steps)
        return cls(
            round(steps * tick, 2),
            tick,
            long,
            abs(int(item.position)),
            contract.secType == "OPT",
            contract.symbol in INDICES,
        )

    @property
    def action(self) -> str:
        """The side of the order that closes the holding."""
        return "SELL" if self.long else "BUY"

    def distance(self, last: float) -> float:
        """How far the market is from the break-even, on the tick: what a
        trailing stop trails by to start there. On the coarser tick of the
        break-even and of the last: an option's tick changes with its price
        and the trailing stop moves at the last's."""
        tick = max(self.tick, option_tick(last, self.index)) if self.option else self.tick
        return on_tick(abs(last - self.price), tick)

    def in_profit(self, last: float) -> bool:
        """Whether the market is at least a tick on the profit side."""
        if not last or last <= 0:
            return False
        gap = round((last - self.price) / self.tick, 6)
        return gap >= 1 if self.long else gap <= -1


_LABELS = {"stop": "stop", "take_profit": "take profit", "trail": "trailing stop"}


def _name(contract) -> str:
    return contract.localSymbol or contract.symbol


def _check_kind(kind: str):
    if kind not in _LABELS:
        raise Refused(f"Unknown protective order: {kind}")


def _protect_action(kind: str, stops: list, trails: list, targets: list) -> str:
    """What placing `kind` does with what the holding already has: `move` the
    orders of that kind, `replace` the other kind of stop, or `create`."""
    if kind == "take_profit":
        return "move" if targets else "create"
    if kind == "stop" and stops and not trails:
        return "move"
    return "replace" if stops or trails else "create"


def _ident(order: Order) -> int:
    """The id the orders list shows for an order: the permanent one, else the
    client's."""
    return order.permId or order.orderId


def _active_legs(resting: list[Trade], action: str) -> list[Trade]:
    """The resting orders on the closing side that protect what is held: a leg
    whose parent still rests belongs to an Open that hasn't filled."""
    resting_ids = {t.order.orderId for t in resting}
    return [
        t
        for t in resting
        if t.order.action == action and t.order.parentId not in resting_ids
    ]
