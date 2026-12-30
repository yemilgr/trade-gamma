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
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from datetime import datetime
from functools import partial
from operator import attrgetter

from ib_async import IB, Contract, LimitOrder, MarketOrder, Order, Trade
from ib_async.util import UNSET_DOUBLE

from .answers import all_open_orders
from .contracts import FutureInfo
from .futures import SENT_DECIMALS, closed_until, decimals, month_name
from .managed_trail import most_protective
from .market_session import EXTENDED, SHARE_TICK, Session, limit_past, outside_rth, works_outside
from .models import ET, multiplier
from .options import on_tick
from .protective import (
    UNDERLYING_PROFIT_REF,
    UNDERLYING_STOP_REF,
    CLOSE_REF,
    Kind,
    at_entry_price,
    at_underlying_price,
    describe_underlying_stop,
    drawing_of,
    duplicate,
    identity_of,
    kind_of,
    on_loss_side,
    refuse_unconditioned,
    refuse_wrong_side_of_target,
    refuse_wrong_side_of_underlying,
    send,
    underlying_price_of,
    underlying_stop_of,
    underlying_stop_order,
    underlying_target_of,
    waits_for,
    watches_underlying,
    without_target,
)
from .refused import Refused
from .ticks import TickAt, tick_rule
from .timing import OrderTiming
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
PRICE_FIELDS = {"LMT": "lmtPrice", "STP": "auxPrice", "STP LMT": "auxPrice"}
# What IB does with the rest of a stop and take profit's OCA group as one of them
# fills: 2 takes off what filled, only one of them working at a time. With 1 the
# first contract of a take profit cancelled the stop of all the others
OCA_TYPE = 2
# The order types whose quantity can be changed (ADR 0019)
RESIZE_TYPES = ("LMT", "STP", "STP LMT", "TRAIL", "MKT")

# How long a Close outside regular hours is given to fill before it's told as
# still resting
CLOSE_FILL_SECONDS = 3.0


def modifiable(order, client_id: int) -> bool:
    """Whether this connection can change the order's price: one with a single
    price (an underlying stop's is the underlying's), with a client id (a TWS
    order has none until that client binds it), its own or, as the master
    client (ID 0), anyone's."""
    return (
        (
            order.orderType in PRICE_FIELDS
            or watches_underlying(order)
            # A waiting option's entry is a price of the underlying (spec 75)
            or waits_for(order) is not None
        )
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


def _entry_price_of(order: Order) -> float | None:
    """The price of the underlying a waiting option buys at."""
    waits = waits_for(order)
    return waits and waits["price"]


def _at(trade: Trade, field: str, price: float, tick_at: TickAt) -> Order:
    """A copy of the trade's order with its price (`field`) at `price`; a stop
    limit's limit keeps its distance to the trigger, on the tick there."""
    moved = duplicate(trade.order)
    if moved.orderType == "STP LMT" and field == "auxPrice":
        limit = price + moved.lmtPrice - moved.auxPrice
        tick = tick_at(limit)
        moved.lmtPrice = max(on_tick(limit, tick), tick)
    setattr(moved, field, price)
    return moved


def _closing_order(contract, action: str, quantity: float, limit: float | None) -> Order:
    """What closes a holding: a market, or for shares outside regular hours a
    limit that works then."""
    order = MarketOrder(action, quantity) if limit is None else LimitOrder(action, quantity, limit)
    # Said outright: with no TIF, TWS applies its order preset and cancels
    # the order with error 10349 ("TIF was set to DAY based on order preset")
    order.tif = "DAY"
    if limit is not None:
        order.outsideRth = True
    # Either can rest: a future's market waits for it to open (spec 72)
    if limit is not None or contract.secType == "FUT":
        order.orderRef = CLOSE_REF
    return order


def resizable(order, client_id: int) -> bool:
    """Whether this connection can change the order's quantity: as `modifiable`,
    for the types with a quantity to change here."""
    return (
        order.orderType in RESIZE_TYPES
        and order.orderId != 0
        and (order.clientId == client_id or client_id == 0)
    )


class _ShrinkSettle:
    """Which of the legs a Close Half shrank IB has reported as live again
    since (`Submitted` / `PreSubmitted`): the sign that its risk check counts
    the new size and the market can be sent."""

    def __init__(self, ib: IB):
        self.ib = ib
        self.expected: set[int] = set()
        self.acked: set[int] = set()
        ib.orderStatusEvent += self._on_status

    def expect(self, order_id: int):
        self.expected.add(order_id)

    def _on_status(self, trade: Trade):
        if trade.order.orderId in self.expected and trade.orderStatus.status in (
            "Submitted",
            "PreSubmitted",
        ):
            self.acked.add(trade.order.orderId)

    def done(self) -> bool:
        return self.expected <= self.acked

    def detach(self):
        self.ib.orderStatusEvent -= self._on_status


class Closer:
    def __init__(
        self,
        ib: IB,
        client_id: Callable[[], int],
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable],
        reject: Callable[[Trade, int, str], None] | None = None,
        live_unrealized: Callable[[int], float | None] | None = None,
        refuse_open: Callable[[], None] | None = None,
        session: Callable[[], Awaitable[Session]] | None = None,
        price: Callable[[object, str], Awaitable[float]] | None = None,
        offset: Callable[[], float] = lambda: 0.5,
        underlying_price: Callable[[str], Awaitable[float]] | None = None,
        underlying: Callable[[str], Awaitable[Contract]] | None = None,
        future: Callable[[Contract], Awaitable[FutureInfo]] | None = None,
    ):
        self.ib = ib
        # IB's live P&L of a holding (`AccountStream.live_unrealized`): the
        # portfolio's `marketPrice` updates slowly, so the last price is
        # worked back from it when there is one
        self.live_unrealized = live_unrealized
        # Raises when no more may be opened (the Daily Loss Limit), asked
        # before a pending entry grows
        self.refuse_open = refuse_open
        # The market's session (regular hours without it), the price a Close
        # outside regular hours starts from, by contract and action, and how
        # far past it, or past a stop's trigger, the limit goes, in % (spec 66)
        self.session = session
        self.price = price
        self.offset = offset
        # The price of a ticker now, which an underlying stop's is checked
        # against; raises with none
        self.underlying_price = underlying_price
        # The contract of a ticker (`Contracts.underlying`), which an underlying
        # stop's condition watches
        self.underlying = underlying
        # What IB lists of a future month (`Contracts.future_month`), and what
        # it has said of those acted on, by conId (spec 72)
        self.future = future
        self._futures: dict[int, FutureInfo] = {}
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
        # The Managed Trails (`TrailEngine`, spec 74), None without them
        self.trails = None
        # One change at a time per holding between the trail's moves and the
        # user's actions, which wait for a move in flight
        self._trail_locks: dict[int, asyncio.Lock] = {}
        # The stops a trail is moving whose rejection it tells by itself
        self._trail_quiet: set[int] = set()
        # The orders the user has asked to cancel, by order id: a replacement
        # of one of them sends nothing in its place
        self._user_cancels: set[int] = set()

    @asynccontextmanager
    async def working(self, con_id: int):
        """Hold the holding for one action: another meanwhile is refused."""
        self._check_free(con_id)
        self._closing.add(con_id)
        try:
            async with self._trail_locks.setdefault(con_id, asyncio.Lock()):
                yield
        finally:
            self._closing.discard(con_id)

    def busy(self, con_id: int) -> bool:
        """Whether an action is running on the holding: its orders may be
        between a cancel and a send."""
        return con_id in self._closing

    def _protection_replaced(self, con_id: int):
        """An action put other protection on the holding: its trail is over."""
        if self.trails is not None:
            self.trails.replaced(con_id)

    async def close(
        self, con_id: int, quantity: float, half: bool, percent: int | None = None
    ) -> dict:
        """Close the holding (or half of it, rounded up) at market, or shares
        outside regular hours at a limit past the quote (spec 66), which can
        rest: `filled` tells and `notice` says so, as it does of an entry that
        waits on the same contract, which a Close leaves (spec 75). `quantity`
        is the signed holding the trader confirmed. One at a time per holding: another
        meanwhile is refused."""
        if con_id in self._closing:
            raise Refused("This holding is already being closed: wait for IB to answer")
        async with self.working(con_id):
            timing = OrderTiming("Close", self.ib)
            return await self._close(con_id, quantity, half, timing, percent)

    async def _close(
        self, con_id: int, quantity: float, half: bool, timing: OrderTiming,
        percent: int | None = None,
    ) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        contract = self._routed(item.contract)
        name = self._name_of(contract)
        if quantity != int(quantity):
            raise Refused(
                f"{name}: the holding is {quantity:,} and only whole shares or contracts "
                "can be closed here; close it in TWS"
            )
        action = "SELL" if quantity > 0 else "BUY"
        size = abs(int(quantity))
        before = self._executed(contract)
        await self._refuse_if_outside_legs(contract, action, name)
        stays = self._waiting_stays(contract, name)
        # Priced before any order is cancelled: with no price nothing is touched
        extended = await self._extended(contract)
        limit = None
        if extended and self.price is not None:
            limit = limit_past(action, await self.price(contract, action), self.offset())
        await self._cancel_resting_close(contract, name)

        # Half is 50 %; a percent (10–90 from the Shift+digit shortcuts) rounds up
        if half:
            percent = 50
        amount = math.ceil(size * percent / 100) if percent else size
        shrunk = False
        if amount == size:
            # Closing everything (a single share or contract has no half)
            await self._cancel_bracket(contract, name)
        else:
            settle = _ShrinkSettle(self.ib)
            try:
                shrunk = await self._shrink_for_half(contract, action, name, size - amount, settle)
                if shrunk:
                    # IB echoes a shrunk leg before its risk check counts the new
                    # size: its own status (the replacement's Submitted) says it
                    # has, SHRINK_SETTLE_SECONDS the longest to wait for it
                    await self._wait_until(settle.done, SHRINK_SETTLE_SECONDS)
            finally:
                settle.detach()

        label = "Close"
        if amount != size and percent:
            label = "Close Half" if percent == 50 else f"Close {percent}%"
        timing.what = f"{label} {name}"
        timing.planned()
        # `amount` is sized for the holding as it was: an order that filled
        # meanwhile (a stop, before its cancel reached IB) has changed it, and
        # the market on top of that would reverse it
        if self._filled_since(contract, before):
            raise Refused(
                f"An order on {name} filled while it was being closed; the market order "
                "was not sent: check the holding and its SL/TP"
            )
        trade = send(self.ib, contract, _closing_order(contract, action, amount, limit))
        timing.placed(trade)
        log.info(
            "%s: %s %s %s @ %s (ID: %s)",
            label,
            action,
            amount,
            name,
            "MKT" if limit is None else f"LMT {limit}",
            trade.order.orderId,
        )
        if shrunk:
            self._watch_half(contract, trade, quantity, name)
        done = {"action": action, "quantity": amount, "order_id": trade.order.orderId}
        if stays:
            done["notice"] = stays
        future = self._futures.get(contract.conId)
        opens = future and closed_until(future.sessions, self.now())
        if opens:
            waits = (
                f"{label} {name}: {action.lower()} {amount:,} waits for the market to open "
                f"({opens.astimezone(ET):%a %H:%M} ET). What it closes has no stop meanwhile"
            )
            return done | {"filled": False, "notice": _joined(waits, stays)}
        if limit is None:
            return done
        await self._wait_until(
            lambda: trade.isDone() or trade.orderStatus.status == "Inactive", CLOSE_FILL_SECONDS
        )
        status = trade.orderStatus.status
        filled = status == "Filled"
        # A Close Half's has its own resends (`_watch_half`)
        if status in ("Inactive", "Cancelled", "ApiCancelled") and not shrunk:
            raise Refused(
                f"IB did not accept the {label} of {name} ({status}): check the holding, "
                "whose SL/TP may be gone"
            )
        notice = None
        if not filled:
            notice = (
                f"{label} {name}: {action.lower()} {amount:,} at a limit of {limit:,.2f} "
                f"({EXTENDED[extended]}) has not filled yet. What it closes has no stop "
                "meanwhile: close again to reprice it, or cancel it in Orders"
            )
        return done | {"limit": limit, "filled": filled, "notice": _joined(notice, stays)}

    async def _extended(self, contract) -> Session | None:
        """The pre-market or the post-market if that's where the market is and
        the contract trades then (shares); None in any other case."""
        if self.session is None or contract.secType != "STK":
            return None
        session = await self.session()
        return session if session in EXTENDED else None

    def _resting_closes(self, contract) -> list[Trade]:
        return [t for t in self._resting(contract) if t.order.orderRef == CLOSE_REF]

    async def _cancel_resting_close(self, contract, name: str):
        """Cancel the Closes still resting on the holding: the new one takes
        their place, and both together would reverse it."""
        resting = self._resting_closes(contract)
        for trade in resting:
            self.ib.cancelOrder(trade.order)
            log.info("Cancelling the resting Close [%s] on %s", trade.order.orderId, name)
        if not await self._wait_until(lambda: all(t.isDone() for t in resting)):
            raise Refused(
                f"IB did not confirm cancelling the Close that rests on {name}; nothing was sent"
            )

    def _refuse_if_closing(self, contract, name: str):
        """A protective order beside a Close that rests could fill after it
        and reverse the position."""
        if self._resting_closes(contract):
            raise Refused(f"A Close of {name} is still resting: cancel it in Orders first")

    async def _refuse_unprotectable(self, contract, action: str, name: str):
        """Refuse to place or replace a protective order on a holding whose
        other orders could close it too."""
        self._refuse_if_closing(contract, name)
        before = self._executed(contract)
        await self._refuse_if_outside_legs(contract, action, name)
        # IB has up to 30 s to answer: the holding as it was read before may be
        # gone, and a new order for it would open the other way
        if self._filled_since(contract, before):
            raise Refused(
                f"An order on {name} filled meanwhile; nothing was sent: check the holding "
                "and its orders"
            )
        self._refuse_if_open_partly_filled(contract, action, name)
        self._refuse_unreplaceable_stop(contract, action, name)

    async def _learn(self, contract) -> FutureInfo | None:
        """What an action on a future needs of IB before it does anything: its
        tick, its exchange and its sessions, known from here on; None for any
        other contract. Refused if IB doesn't say: a tick isn't guessed."""
        if contract.secType != "FUT":
            return None
        try:
            if self.future is None:
                raise LookupError("nothing to ask")
            info = await self.future(contract)
            tick_rule(contract, info.min_tick)
        except (LookupError, ValueError, ConnectionError) as error:
            if contract.conId in self._futures:
                return self._futures[contract.conId]
            raise Refused(
                f"IB did not give the tick of {_name(contract)}; nothing was sent"
            ) from error
        self._futures[contract.conId] = info
        return info

    async def _learn_order(self, target: Trade):
        """`_learn` of a live order's contract: IB can take 30 s, and the
        order be gone by then."""
        await self._learn(target.contract)
        if target.isDone():
            raise Refused("That order is no longer open")

    async def _held_known(self, con_id: int, quantity: float | None):
        """`_holding`, with what a future's needs of IB: read again after
        asking, as IB can take 30 s and the holding change meanwhile."""
        item = self._holding(con_id, quantity)
        if await self._learn(item.contract) is None:
            return item
        return self._holding(con_id, quantity)

    def _tick_at(self, contract) -> TickAt:
        """The contract's tick at each price; a future's once `_learn`ed."""
        info = self._futures.get(contract.conId)
        return tick_rule(contract, info and info.min_tick)

    def _point_value(self, contract) -> float:
        """What a point of the contract's price is worth: IB's costs over it are prices."""
        info = self._futures.get(contract.conId)
        return info.point_value if info else multiplier(contract)

    def _routed(self, contract):
        """`routable`, a future through its own exchange: SMART has none."""
        info = self._futures.get(contract.conId)
        if contract.exchange or info is None:
            return routable(contract)
        routed = copy.copy(contract)
        routed.exchange = info.contract.exchange
        return routed

    def _name_of(self, contract) -> str:
        """What a message calls the contract: a future by its month, MNQ Dec26."""
        info = self._futures.get(contract.conId)
        return month_name(contract.symbol, info.contract_month) if info else _name(contract)

    def _refuse_if_open_partly_filled(self, contract, action: str, name: str):
        """The legs of a partly filled Open protect what has filled, but also
        what is still to fill: replaced now, the rest would have none; kept,
        what has filled would have two, which could both fill and reverse it."""
        if _has_partly_filled_open(self._resting(contract), action):
            raise Refused(_partly_filled(name))

    def _refuse_unreplaceable_stop(self, contract, action: str, name: str):
        """A new stop replaces the holding's underlying stop (spec 69, ticket
        05), but for one that can't be let go of yet or put back."""
        for trade in self._underlying_stops(contract, action):
            if trade.orderStatus.filled:
                raise Refused(
                    f"The {_noun(trade)} on {name} is already selling; nothing was sent"
                )
            refuse_unconditioned(trade.order)

    def _refuse_beside_underlying_stop(self, contract, action: str, name: str):
        """No take profit goes beside an underlying stop (ADR 0028), and so no
        Bracket: IB takes it, but never works it."""
        for trade in self._underlying_stops(contract, action):
            what = "a take profit on the underlying" if _target_only(trade) else "an underlying stop"
            raise Refused(
                f"{name} has {what} "
                f"({describe_underlying_stop(contract, trade.order)}): IB would hold a take "
                "profit beside it back for margin, and it would never fill. Place a stop on "
                "the contract first, which replaces it"
            )

    def _underlying_stops(self, contract, action: str) -> list[Trade]:
        """This client's underlying stops that protect the holding."""
        return _of_kind("underlying_stop", _active_legs(self._resting(contract), action))

    def holds_rejection(self, order_id: int, code: int) -> bool:
        """Whether `Rejections` should keep quiet about this error: a Close
        Half's market, turned down as a short sale while it has resends left,
        and a trail's move that will be tried again."""
        if order_id in self._trail_quiet:
            return True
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
                    limit = order.lmtPrice if order.orderType == "LMT" else None
                    again = _closing_order(contract, order.action, order.totalQuantity, limit)
                    new = send(self.ib, contract, again)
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

    async def break_even_preview(
        self, con_id: int, label: str = "BE Stop", trailing: bool = False
    ) -> dict:
        """What BE Stop (or the stop BE Trail starts with, `label`) would do
        now, for the dialog: nothing is sent. A holding no longer held is
        refused; any other reason it can't run is returned with `eligible`
        false."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, None)
        plan = self._plan(item)
        try:
            self._check_free(con_id)
            await self._check_break_even(item, plan, label, trailing)
            reason = None
        except Refused as refused:
            reason = str(refused)
        extended = await self._extended(item.contract)
        stops = self._stop_legs(item.contract, plan.action)
        underlying = self._underlying_stops(item.contract, plan.action)
        replacing = bool(underlying) or _asleep(stops, extended)
        if replacing:
            stops = []
        covered = sum(int(t.order.totalQuantity) for t in stops)
        partners = [] if stops else self._take_profits(item.contract, plan)
        return {
            "eligible": reason is None,
            "reason": reason,
            "break_even": plan.price,
            "quantity": item.position,
            "last": self._last(item),
            "action": "move" if stops else "replace" if replacing else "create",
            "replaces_underlying": _underlying_prices(underlying),
            "drops_targets": _underlying_targets(underlying),
            "note": self._session_note("stop", extended),
            "uncovered": max(0, plan.size - (covered if stops else _paired(plan.size, partners))),
            "resends": _labels(partners),
        }

    def _check_free(self, con_id: int):
        if con_id in self._closing:
            raise Refused("This holding is already being worked on: wait for IB to answer")

    async def break_even_stop(self, con_id: int, quantity: float) -> dict:
        """Protect the holding at its break-even (spec 35, ADR 0009): the stop
        legs of this client's Brackets are moved to it, else a GTC `STP` for the
        whole holding is created, in place of its underlying stop if it has one. `quantity` is the signed holding the trader
        confirmed. Never refused for risk. One action at a time per holding."""
        async with self.working(con_id):
            done, _ = await self._break_even_stop(con_id, quantity)
            return done

    async def _break_even_stop(
        self, con_id: int, quantity: float, label: str = "BE Stop", trailing: bool = False
    ) -> tuple[dict, float]:
        """What was done, and the holding's price it was checked against."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        plan = self._plan(item)
        last = await self._check_break_even(item, plan, label, trailing)
        if trailing:
            await self._check_trail_quote(item, plan.price)
        contract = self._routed(item.contract)
        name = self._name_of(contract)
        stops = self._stop_legs(contract, plan.action)
        extended = await self._extended(contract)
        underlying = self._underlying_stops(contract, plan.action)
        # A stop that waits for the open doesn't protect now: replaced by one
        # that works. So are all of them beside an underlying stop, which has
        # no price of the contract to move
        replacing = bool(underlying) or _asleep(stops, extended)
        resent: list[Trade] = []
        if stops and not replacing:
            ids = await self._move_stops(stops, plan.price, name)
            covered = sum(int(t.order.totalQuantity) for t in stops)
            uncovered = max(0, plan.size - covered)
            done = "move"
        else:
            resent = self._take_profits(contract, plan)
            size = _paired(plan.size, resent)
            ids = [await self._create_stop(contract, plan, name, stops + underlying)]
            uncovered = plan.size - size
            done = "replace" if replacing else "create"
        self._protection_replaced(con_id)
        notice = f"Stop at {plan.text(plan.price)}" + _replaced_notice(underlying)
        notice += _uncovered_notice(uncovered, plan.size, name)
        notice += _resent_notice(resent)
        notice += _noted(self._session_note("stop", extended))
        result = {
            "resends": _labels(resent),
            "action": done,
            "break_even": plan.price,
            "quantity": item.position,
            "order_ids": ids,
            "uncovered": uncovered,
            "notice": notice,
        }
        return result, last

    async def _check_break_even(
        self, item, plan: "BreakEven", label: str = "BE Stop", trailing: bool = False
    ) -> float:
        """Refuse what can't be protected at break-even (`trailing`: and trailed
        from there); the holding's price it was checked against."""
        contract = item.contract
        name = self._name_of(contract)
        if item.position < 0 and contract.secType == "OPT":
            raise Refused(f"{name} is a short option: {label} only protects long options")
        if item.position != int(item.position):
            raise Refused(
                f"{name}: the holding is {item.position:,} and only whole shares or "
                "contracts can be protected here; use TWS"
            )
        await self._refuse_unprotectable(contract, plan.action, name)
        if any(
            kind_of(t.order) == "trail" and t.order.action == plan.action
            for t in self._resting(contract)
        ):
            raise Refused("Already trailing")
        managed = trailing and _app_trails(contract)
        if managed and self.trails is not None and self.trails.has(contract.conId):
            raise Refused("Already trailing")
        last = self._last(item)
        # A trail needs a distance too, on the coarser tick of the two prices
        if not plan.in_profit(last) or (managed and plan.distance(last) < plan.tick):
            raise Refused("Not in profit yet")
        return last

    def _stop_legs(self, contract, action: str) -> list[Trade]:
        """This client's resting stops on the closing side that protect what is
        held (a stop under an Open that hasn't filled does not)."""
        return _of_kind("stop", _active_legs(self._resting(contract), action))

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
                moved = _at(trade, field, price, self._tick_at(trade.contract))
                moved.transmit = True  # legs of a Bracket were placed untransmitted
                send(self.ib, self._routed(trade.contract), moved)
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
            restored = _at(
                trade, field, old[trade.order.orderId], self._tick_at(trade.contract)
            )
            restored.transmit = True
            send(self.ib, self._routed(trade.contract), restored)
            log.info(
                "%s: %s [%s] on %s put back to %s",
                label, restored.orderType, restored.orderId, name, getattr(restored, field),
            )
        if not back:
            return ""
        if len(sent) > 1:
            return f"; the {what}s already moved were put back"
        return "; it was put back"

    async def _create_stop(
        self, contract, plan: "BreakEven", name: str, old: list[Trade] | None = None
    ) -> int:
        # One OCA group with the take profit, or both could fill and leave an
        # option short
        targets = self._take_profits(contract, plan)
        order = Order(
            action=plan.action,
            totalQuantity=_paired(plan.size, targets),
            orderType="STP",
            auxPrice=plan.price,
            tif="GTC",
            outsideRth=False,
        )
        return await self._swap(contract, name, old or [], targets, order, "the stop")

    def _session_note(self, kind: str, extended: Session | None) -> str | None:
        """What to know of a protective order of `kind` sent outside regular
        hours; None inside them and for a take profit."""
        if extended is None or kind == "take_profit":
            return None
        if kind == "trail":
            return (
                f"{EXTENDED[extended]}: a trailing stop only works in regular hours, "
                "so nothing protects the holding until then"
            )
        return (
            f"{EXTENDED[extended]}: the stop is a stop limit, so a jump past its limit "
            "leaves it unfilled"
        )

    def _new_group(self, contract) -> str:
        return f"BE-{contract.conId}-{int(self.now().timestamp() * 1000)}"

    async def _drop_failed(self, failed: "OrderFailed", name: str) -> bool:
        """Cancel an order IB did not accept (it may still take it late) and
        tell the page when IB gave no reason. Returns whether it is gone: not
        when IB doesn't confirm the cancel, or it filled before it."""
        trade = failed.trade
        if not trade.isDone():
            self.ib.cancelOrder(trade.order)
            await self._wait_until(trade.isDone)
        if self.reject and not failed.reported:
            self.reject(trade, 0, failed.text or f"IB did not accept the {trade.order.orderType} order on {name}")
        return trade.isDone() and trade.orderStatus.status != "Filled"

    async def _send(self, contract, order: Order, name: str, what: str) -> Trade:
        """Place a new order and wait until IB accepts it. Refused (`OrderFailed`)
        with IB's reason when it turns it down, or when it doesn't answer."""
        errors: list[str] = []

        def on_error(req_id: int, code: int, text: str, _contract=None):
            if req_id == order.orderId and code not in WARNING_CODES:
                errors.append(text)

        self.ib.errorEvent += on_error
        conditions = len(order.conditions)
        timing = OrderTiming(f"{what} {name}", self.ib)
        timing.planned()
        try:
            trade = send(self.ib, contract, order)
            timing.placed(trade)
            log.info(
                "BE: %s %s %s %s @ %s (ID: %s)",
                order.orderType, order.action, order.totalQuantity, name,
                underlying_price_of(order, contract.right)
                or underlying_target_of(order, contract.right)
                or (order.lmtPrice if order.orderType == "LMT" else order.auxPrice),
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
        if len(trade.order.conditions) != conditions:
            raise OrderFailed(
                f"IB did not take every condition of {what} on {name}", trade, "", False
            )
        return trade

    async def break_even_trail_preview(self, con_id: int) -> dict:
        """What BE Trail would do now, for the dialog: nothing is sent. A holding
        no longer held is refused; any other reason it can't run is returned
        with `eligible` false."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, None)
        plan = self._plan(item)
        if _app_trails(item.contract):
            seen = await self.break_even_preview(con_id, "BE Trail", trailing=True)
            eligible = seen["eligible"]
            return seen | {
                "managed": True,
                "distance": plan.distance(seen["last"]) if eligible else None,
                "take_profit_kept": eligible and bool(self._take_profits(item.contract, plan)),
            }
        try:
            self._check_free(con_id)
            await self._check_break_even(item, plan, "BE Trail", trailing=True)
            reason = None
        except Refused as refused:
            reason = str(refused)
        underlying = self._underlying_stops(item.contract, plan.action)
        return {
            "managed": False,
            "eligible": reason is None,
            "reason": reason,
            "break_even": plan.price,
            "quantity": item.position,
            "last": self._last(item),
            "distance": None if reason else plan.distance(self._last(item)),
            "take_profit_kept": False if reason else bool(self._take_profits(item.contract, plan)),
            "replaces_underlying": _underlying_prices(underlying),
            "drops_targets": _underlying_targets(underlying),
            "resends": _labels(self._take_profits(item.contract, plan)),
            "uncovered": plan.size - _paired(plan.size, self._take_profits(item.contract, plan)),
            "note": self._session_note("trail", await self._extended(item.contract)),
        }

    async def break_even_trail(self, con_id: int, quantity: float) -> dict:
        """Trail the holding from its break-even (spec 35, ADR 0009): its stop
        goes there, as BE Stop puts it, and a `$` Managed Trail follows the
        price at the distance there is now (spec 74). `quantity` is the signed
        holding the trader confirmed. One action at a time per holding.
        What the app doesn't trail (a future) gets IB's `TRAIL` instead."""
        async with self.working(con_id):
            item = await self._held_known(con_id, quantity)
            if _app_trails(item.contract):
                return await self._break_even_trail(con_id, quantity, item)
            return await self._break_even_ib_trail(con_id, quantity)

    async def _break_even_trail(self, con_id: int, quantity: float, item) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        plan = self._plan(item)
        done, last = await self._break_even_stop(con_id, quantity, "BE Trail", trailing=True)
        distance = plan.distance(last)
        await self.trails.follow(con_id, done["break_even"], distance)
        rest = done["notice"].removeprefix(f"Stop at {plan.text(plan.price)}")
        return done | {
            "action": "trail",
            "distance": distance,
            "take_profit_kept": bool(self._take_profits(item.contract, plan)),
            "notice": f"Trailing from {plan.text(plan.price)}, {plan.text(distance)} behind{rest}",
        }

    async def _break_even_ib_trail(self, con_id: int, quantity: float) -> dict:
        """Replace the holding's stop with a GTC trailing stop that starts at
        its break-even. The take profit and the `TRAIL`
        share an OCA group so only one can close the holding (an option is
        never left short): the stop legs, and a take profit outside a group of
        ours, are cancelled and confirmed, then the `TRAIL` is sent and the take
        profit again beside it (spec 38); if one fails what was cancelled is put
        back."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        plan = self._plan(item)
        await self._check_break_even(item, plan, "BE Trail", trailing=True)
        contract = self._routed(item.contract)
        name = self._name_of(contract)
        distance = plan.distance(self._last(item))
        if distance < plan.tick:
            raise Refused("Not in profit yet")
        targets = self._take_profits(contract, plan)
        stops = self._stop_legs(contract, plan.action)
        underlying = self._underlying_stops(contract, plan.action)
        size = _paired(plan.size, targets)
        trail = Order(
            action=plan.action,
            totalQuantity=size,
            orderType="TRAIL",
            auxPrice=distance,
            trailStopPrice=plan.price,
            tif="GTC",
            outsideRth=False,
        )
        sent = await self._swap(
            contract, name, stops + underlying, targets, trail, "the trailing stop"
        )
        self._protection_replaced(con_id)
        return {
            "resends": _labels(targets),
            "action": "trail",
            "break_even": plan.price,
            "quantity": item.position,
            "order_ids": [sent],
            "distance": distance,
            "take_profit_kept": bool(targets),
            "notice": f"Trailing from {plan.text(plan.price)}, {plan.text(distance)} behind"
            + _replaced_notice(underlying)
            + _uncovered_notice(plan.size - size, plan.size, name)
            + _resent_notice(targets)
            + _noted(self._session_note("trail", await self._extended(contract))),
        }

    def _take_profits(self, contract, plan: "BreakEven") -> list[Trade]:
        return _of_kind("take_profit", _active_legs(self._resting(contract), plan.action))

    # --- Protective orders from the chart (spec 37, ADR 0010) -----------------

    async def protect_preview(self, con_id: int, kind: str, price: float) -> dict:
        """What placing a `kind` ('stop', 'take_profit', 'trail', or
        'underlying_stop' or 'underlying_target', whose price is the
        underlying's) at `price` would do
        to the holding now, for the dialog: nothing is sent. A holding
        no longer held is refused; any other reason it can't run is returned
        with `eligible` false."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        _check_kind(kind)
        if kind in _UNDERLYING_KINDS:
            return await self._protect_underlying_preview(con_id, price, kind == "underlying_target")
        item = await self._held_known(con_id, None)
        plan = self._plan_at(item, price)
        try:
            self._check_free(con_id)
            await self._check_protect(item, plan, kind)
            reason = None
        except Refused as refused:
            reason = str(refused)
        stops, trails, targets = self._protective(item.contract, plan)
        underlying = self._replaced_by(kind, item.contract, plan)
        extended = await self._extended(item.contract)
        action = _protect_action(kind, stops, trails, targets, extended, underlying)
        partners = _partners(kind, action, stops, trails, targets)
        return {
            "eligible": reason is None,
            "reason": reason,
            "price": plan.price,
            "quantity": item.position,
            "last": self._last(item),
            "action": action,
            "resends": _labels(partners),
            # How many a new order would be for; a move keeps each one's own
            "size": _paired(plan.size, partners),
            "distance": plan.distance(self._last(item)) if kind == "trail" and not reason else None,
            "replaces": _replaces(kind, action, stops, trails),
            "replaces_underlying": _underlying_prices(underlying),
            "drops_targets": _underlying_targets(underlying),
            "note": self._session_note(kind, extended),
        }

    async def protect(self, con_id: int, kind: str, price: float, quantity: float) -> dict:
        """Place a stop, a take profit or a trailing stop for the whole holding
        at `price` (spec 37, ADR 0010): the orders of that kind it already has
        are moved, else one is created; a stop and a trailing stop replace each
        other, and either an underlying stop. An `underlying_stop` is at a price
        of the option's underlying, as `underlying_target` is its take profit
        there (`_protect_underlying`). `quantity` is the
        signed holding the trader confirmed. Never refused for risk. One action
        at a time per holding."""
        _check_kind(kind)
        async with self.working(con_id):
            if kind in _UNDERLYING_KINDS:
                return await self._protect_underlying(
                    con_id, price, quantity, kind == "underlying_target"
                )
            return await self._protect(con_id, kind, price, quantity)

    # An underlying stop put on an open holding (spec 73, ADR 0033)

    async def _protect_underlying_preview(self, con_id: int, price: float, target: bool) -> dict:
        item = self._holding(con_id, None)
        plan = self._plan(item)
        price = on_tick(price, SHARE_TICK)
        try:
            self._check_free(con_id)
            await self._check_underlying_stop(item, plan, price, target)
            reason = None
        except Refused as refused:
            reason = str(refused)
        moving, replaced = self._underlying_or_replaced(item.contract, plan, target)
        covered = sum(_left(t) for t in moving) if moving else plan.size
        return {
            "eligible": reason is None,
            "reason": reason,
            "price": price,
            "quantity": item.position,
            "last": self._last(item),
            "action": _underlying_action(moving, replaced, target),
            "resends": [],
            "size": plan.size,
            "uncovered": max(0, plan.size - covered),
            "distance": None,
            "replaces": None,
            "replaces_underlying": _underlying_prices(replaced),
            # None when the orders are moved: a move keeps both prices
            "drops_targets": _underlying_targets(replaced),
            # Everything it takes the place of, a take profit too
            "cancels": _labels(replaced),
            "note": await self._regular_hours_note(target),
        }

    async def _protect_underlying(
        self, con_id: int, price: float, quantity: float, target: bool = False
    ) -> dict:
        """Put an underlying stop on a bought option, or with `target` its take
        profit at a price of the underlying (spec 76), for the whole holding. Both
        are one order: with underlying orders resting, the price is moved in
        them, or added to those that haven't got it, each with its own quantity.
        Else what the new order takes the place of is cancelled first, and put
        back if IB turns it down: for a stop every order that protects the
        holding, its take profit too (beside this stop IB would hold it back for
        margin, ADR 0028); for a target only the take profits, as a stop on the
        premium refuses it."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = self._holding(con_id, quantity)
        plan = self._plan(item)
        price = on_tick(price, SHARE_TICK)
        underlying = await self._check_underlying_stop(item, plan, price, target)
        contract = self._routed(item.contract)
        name = self._name_of(contract)
        moving, replaced = self._underlying_or_replaced(contract, plan, target)
        action = _underlying_action(moving, replaced, target)
        put = _is_put(contract)
        uncovered = 0
        if moving:
            uncovered = max(0, plan.size - sum(_left(t) for t in moving))
            ids = await self._move_underlying_stops(moving, price, name, target)
        else:
            order = underlying_stop_order(
                plan.action, plan.size, None if target else price, underlying, put,
                price if target else None,
            )
            order.tif = "GTC"
            # In no OCA group: it is the holding's only order, and IB doesn't
            # let one in a group be resized (10326)
            what = "the underlying take profit" if target else "the underlying stop"
            ids = [
                await self._swap(
                    contract, name, replaced, [], order, what, group="", last=self._last(item)
                )
            ]
        # A trail moves the stop: a target added or moved leaves it
        if not target:
            self._protection_replaced(con_id)
        over = put != target
        label = "Take profit" if target else "Underlying stop"
        notice = f"{label} at {contract.symbol} {'≥' if over else '≤'} {price:,.2f}"
        if replaced:
            notice += f"; replaces the {_kinds(replaced)}{_lost_targets(replaced)}"
        if action == "add":
            notice += "; the order was cancelled and sent again"
        notice += _uncovered_notice(uncovered, plan.size, name)
        notice += _noted(await self._regular_hours_note(target))
        return {
            "resends": [],
            "action": action,
            "kind": "underlying_target" if target else "underlying_stop",
            "price": price,
            "quantity": item.position,
            "order_ids": ids,
            "uncovered": uncovered,
            "distance": None,
            "notice": notice,
        }

    def _underlying_or_replaced(
        self, contract, plan: "BreakEven", target: bool = False
    ) -> tuple[list[Trade], list[Trade]]:
        """The underlying orders a new price goes into, else what a new order
        takes the place of. A target goes into them whatever else rests; a stop
        only when the holding has nothing else."""
        active = [t for t in _active_legs(self._resting(contract), plan.action) if kind_of(t.order)]
        underlying = _of_kind("underlying_stop", active)
        if underlying and (target or len(underlying) == len(active)):
            return underlying, []
        return [], active

    async def _check_underlying_stop(
        self, item, plan: "BreakEven", price: float, target: bool = False
    ) -> Contract:
        """Refuse an underlying stop or target the holding can't have, or one
        that would fire at once; else the underlying it watches."""
        contract = item.contract
        name = self._name_of(contract)
        what = "take profit" if target else "stop"
        if contract.secType != "OPT":
            raise Refused(f"An underlying {what} is for options only: {name} isn't one")
        self._check_whole(item, name)
        if price <= 0:
            raise Refused("The price must be above zero")
        if self.underlying is None or self.underlying_price is None:
            raise Refused(f"There is no price of the underlying to check the {what} against")
        before = self._executed(contract)
        underlying = await self.underlying(contract.symbol)
        await self._refuse_unprotectable(contract, plan.action, name)
        if target:
            self._refuse_target_over_premium_stop(contract, plan, name)
        # The price is asked last, so it is of now, and can take 11 s: an order
        # may have closed the holding meanwhile
        spot = await self.underlying_price(contract.symbol)
        refuse = refuse_wrong_side_of_target if target else refuse_wrong_side_of_underlying
        refuse(contract.symbol, _is_put(contract), spot, price)
        self._holding(item.contract.conId, item.position)
        if self._filled_since(contract, before):
            raise Refused(
                f"An order on {name} filled meanwhile; nothing was sent: check the holding "
                "and its orders"
            )
        return underlying

    def _refuse_target_over_premium_stop(self, contract, plan: "BreakEven", name: str):
        """A target of the underlying never takes a stop's place: it would
        leave the holding with none."""
        if self._underlying_stops(contract, plan.action):
            return
        stops, trails, _ = self._protective(contract, plan)
        if stops or trails:
            had = "stop" if stops else "trailing stop"
            raise Refused(
                f"{name} has a {had} on its premium, and a take profit on the underlying can't "
                f"go beside it: place a stop on the underlying first (Alt+S on {contract.symbol}'s "
                "chart), which replaces it"
            )

    async def _move_underlying_stops(
        self, stops: list[Trade], price: float, name: str, target: bool = False
    ) -> list[int]:
        """Put the stop's price, or the `target`'s, at `price` in each, adding
        it where there is none; if IB turns one down, those already changed go
        back. The ids of the orders as they are left."""
        changed: list[tuple[Trade, Order]] = []
        ids = []
        what = "take profit" if target else "price"
        for trade in stops:
            right = trade.contract.right
            read = partial(underlying_stop_of, right=right)
            told = read(trade.order)
            # One that fired while another was being changed is left alone
            if trade.isDone() or told is None:
                continue
            before = duplicate(trade.order)
            new = at_underlying_price(trade.order, right, price, target)
            if read(new) == told:
                ids.append(_ident(trade.order))
                continue
            try:
                now = await self._change_underlying(trade, new, what, name)
            except Refused as refused:
                lost = False
                for other, old in changed:
                    back = duplicate(other.order)
                    back.conditions, back.orderRef = old.conditions, old.orderRef
                    try:
                        await self._change_underlying(other, back, what, name)
                    except Refused:
                        lost = True
                if lost:
                    raise Refused(
                        f"{refused}; the other underlying stops could not be put back: check "
                        "them in TWS"
                    ) from refused
                if changed:
                    raise Refused(
                        f"{refused}; the underlying stops already moved were put back"
                    ) from refused
                raise
            changed.append((now, before))
            ids.append(_ident(now.order))
        return ids

    async def _change_underlying(self, trade: Trade, new: Order, what: str, name: str) -> Trade:
        """Make a live underlying order as `new`, a changed copy of it. IB takes
        a new price in a live order, but not one condition more (spec 76), so
        with another number of them it is cancelled and sent again, put back if
        IB turns the new one down. The order as it is left."""
        if len(new.conditions) == len(trade.order.conditions):
            read = partial(underlying_stop_of, right=trade.contract.right)
            await self._resend(trade, new, read, what, name)
            return trade
        contract = self._routed(trade.contract)
        order = _copy_order(trade, "", None, self._tick_at(contract))
        order.conditions, order.orderRef = new.conditions, new.orderRef
        label = "the underlying take profit" if what == "take profit" else "the underlying stop"
        sent = await self._swap(contract, name, [trade], [], order, label, group="")
        return next(t for t in self.ib.trades() if _ident(t.order) == sent)

    async def _regular_hours_note(self, target: bool = False) -> str | None:
        """What to know of an underlying stop sent with the options' market closed."""
        if self.session is None or await self.session() == "open":
            return None
        what = "take profit" if target else "stop"
        return (
            f"The {what} only works in regular hours: if the underlying opens past it, the "
            "option is sold at market at the open"
        )

    async def _protect(self, con_id: int, kind: str, price: float, quantity: float) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        plan = self._plan_at(item, price)
        await self._check_protect(item, plan, kind)
        contract = self._routed(item.contract)
        name = self._name_of(contract)
        stops, trails, targets = self._protective(contract, plan)
        underlying = self._replaced_by(kind, contract, plan)
        extended = await self._extended(contract)
        action = _protect_action(kind, stops, trails, targets, extended, underlying)
        resent = _partners(kind, action, stops, trails, targets)
        # A new order takes what the one beside it covers
        size = _paired(plan.size, resent)
        uncovered = plan.size - size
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
                    totalQuantity=size,
                    orderType="LMT",
                    lmtPrice=plan.price,
                    tif="GTC",
                    outsideRth=False,
                )
                ids = [
                    await self._swap(
                        contract, name, [], stops + trails, order, "the take profit",
                        last=self._last(item),
                    )
                ]
            notice = f"Take profit at {plan.text(plan.price)}"
        elif kind == "stop":
            if action == "move":
                ids = await self._move_orders(stops, plan.price, name, label="Stop")
                uncovered = max(0, plan.size - sum(int(t.order.totalQuantity) for t in stops))
            else:
                order = Order(
                    action=plan.action,
                    totalQuantity=size,
                    orderType="STP",
                    auxPrice=plan.price,
                    tif="GTC",
                    outsideRth=False,
                )
                ids = [
                    await self._swap(
                        contract, name, stops + trails + underlying, targets, order, "the stop",
                        last=self._last(item),
                    )
                ]
            notice = f"Stop at {plan.text(plan.price)}"
        else:
            distance = plan.distance(self._last(item))
            order = Order(
                action=plan.action,
                totalQuantity=size,
                orderType="TRAIL",
                auxPrice=distance,
                trailStopPrice=plan.price,
                tif="GTC",
                outsideRth=False,
            )
            ids = [
                await self._swap(
                    contract, name, stops + trails + underlying, targets, order,
                    "the trailing stop",
                    last=self._last(item),
                )
            ]
            notice = f"Trailing from {plan.text(plan.price)}, {plan.text(distance)} behind"
        if kind != "take_profit":
            self._protection_replaced(con_id)
        notice += _replaced_notice(underlying)
        notice += _uncovered_notice(uncovered, plan.size, name)
        notice += _resent_notice(resent)
        notice += _noted(self._session_note(kind, extended))
        if kind == "take_profit" and _asleep(targets, extended):
            notice += "; it only works in regular hours, as it was placed"
        return {
            "resends": _labels(resent),
            "action": action,
            "kind": kind,
            "price": plan.price,
            "quantity": item.position,
            "order_ids": ids,
            "uncovered": uncovered,
            "distance": distance,
            "notice": notice,
        }

    # --- Managed Trails (spec 74, ADR 0034) -----------------------------------

    def trail_stops(self, con_id: int, underlying: bool = False) -> list[Trade]:
        """The stops a Managed Trail moves: this client's that protect the
        holding, found anew each time, as a resend gives one another id. With
        `underlying`, its Underlying stops, but one that has started to sell or
        lost its condition."""
        item = self._holding(con_id, None)
        action = self._plan(item).action
        if not underlying:
            return self._stop_legs(item.contract, action)
        return [
            t
            for t in self._underlying_stops(item.contract, action)
            if watches_underlying(t.order) and not t.orderStatus.filled and not _target_only(t)
        ]

    def check_held(self, con_id: int, quantity: float):
        """Refuse unless the holding is still the one the trader saw."""
        self._holding(con_id, quantity)

    def last_price(self, item) -> float:
        """The holding's last price, which a protective order is checked against."""
        return self._last(item)

    async def place_trail_stop(
        self, con_id: int, price: float, quantity: float, underlying: bool = False
    ) -> dict:
        """The stop a trail starts with, placed as `protect` places a stop, or
        an underlying stop. Within `working`."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        await self._check_trail_quote(item, price, underlying)
        if underlying:
            return await self._protect_underlying(con_id, price, quantity)
        return await self._protect(con_id, "stop", price, quantity)

    async def _check_trail_quote(self, item, price: float, underlying: bool = False):
        """Refuse a trail's stop at or past the side of the quote it would fill
        at: a sell stop at the bid, a buy stop at the ask. With no quote to be
        had, the market-side check of the price is left to stand."""
        if self.price is None or (underlying and self.underlying is None):
            return
        if underlying:
            contract = await self.underlying(item.contract.symbol)
            below, tick = item.contract.right[:1] != "P", SHARE_TICK
        else:
            contract, plan = self._routed(item.contract), self._plan_at(item, price)
            below, price, tick = plan.long, plan.price, plan.tick
        try:
            quote = await self.price(contract, "SELL" if below else "BUY")
        except (Refused, ConnectionError):
            return
        if round((quote - on_tick(price, tick)) * (1 if below else -1) / tick, 6) < 1:
            where = "below the bid" if below else "above the ask"
            raise Refused(f"The stop must be {where} ({quote:,.2f})")

    async def move_trail_stop(
        self, con_id: int, price: float, quiet: bool, underlying: bool = False
    ) -> bool:
        """The trail's own move of its stops to `price`; False, and nothing
        sent, while an action runs on the holding. With `quiet` IB's rejection
        is not told to the pages."""
        if con_id in self._closing:
            return False
        async with self._trail_locks.setdefault(con_id, asyncio.Lock()):
            if con_id in self._closing:
                return False
            stops = self.trail_stops(con_id, underlying)
            if not stops:
                return False
            ids = {t.order.orderId for t in stops}
            if quiet:
                self._trail_quiet |= ids
            try:
                await self._move_trail_stops(con_id, stops, price, underlying)
            finally:
                self._trail_quiet -= ids
            return True

    async def drag_trail_stop(
        self, con_id: int, price: float, quantity: float | None, underlying: bool = False
    ) -> float:
        """Move a trail's stops where the user puts them, further from the
        market too, only short of it; the price on the tick. Within
        `working`."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        if underlying:
            price = on_tick(price, SHARE_TICK)
            await self._check_underlying_stop(item, self._plan(item), price)
        else:
            plan = self._plan_at(item, price)
            await self._check_protect(item, plan, "stop")
            price = plan.price
        await self._check_trail_quote(item, price, underlying)
        stops = self.trail_stops(con_id, underlying)
        if not stops:
            raise Refused(f"{self._name_of(item.contract)} has no stop to move")
        await self._move_trail_stops(con_id, stops, price, underlying)
        return price

    async def hand_trail_to_ib(
        self, con_id: int, quantity: float, by: Callable[[float, float, float], tuple]
    ) -> dict:
        """Put IB's `TRAIL` in the place of a Managed Trail's stops, from the
        level they are at now; `by(stop, price, tick)` says the amount or the
        percent it trails by. If IB turns it down the stops are put back.
        Within `working`."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        if item.contract.secType == "STK" and await self._extended(item.contract):
            raise Refused(
                "IB only works a trailing stop in regular hours: hand it over then. "
                "The stop stays as it is"
            )
        prices = [t.order.auxPrice for t in self.trail_stops(con_id)]
        if not prices:
            raise Refused(f"{self._name_of(item.contract)} has no stop to hand to IB")
        plan = self._plan_at(item, most_protective(prices, item.position > 0))
        await self._check_protect(item, plan, "trail")
        await self._check_trail_quote(item, plan.price)
        contract = self._routed(item.contract)
        name = self._name_of(contract)
        stops, trails, targets = self._protective(contract, plan)
        underlying = self._underlying_stops(contract, plan.action)
        last = self._last(item)
        tick = max(plan.tick, plan.tick_at(last))
        amount, percent = by(plan.price, last, tick)
        size = _paired(plan.size, targets)
        order = Order(
            action=plan.action,
            totalQuantity=size,
            orderType="TRAIL",
            trailStopPrice=plan.price,
            tif="GTC",
            outsideRth=False,
        )
        if percent is None:
            order.auxPrice = amount
        else:
            order.trailingPercent = percent
        sent = await self._swap(
            contract, name, stops + trails + underlying, targets, order,
            "the trailing stop", last=last,
        )
        self._protection_replaced(con_id)
        behind = plan.text(amount) if percent is None else f"{percent:g}%"
        notice = f"IB trails it from {plan.text(plan.price)}, {behind} behind"
        notice += _replaced_notice(underlying)
        notice += _uncovered_notice(plan.size - size, plan.size, name)
        notice += _resent_notice(targets)
        notice += _noted(self._session_note("trail", await self._extended(contract)))
        return {
            "resends": _labels(targets),
            "action": "hand_to_ib",
            "price": plan.price,
            "quantity": item.position,
            "order_ids": [sent],
            "distance": amount,
            "uncovered": plan.size - size,
            "notice": notice,
        }

    async def _move_trail_stops(
        self, con_id: int, stops: list[Trade], price: float, underlying: bool
    ):
        if underlying:
            await self._move_underlying_stops(stops, price, self._name_of(stops[0].contract))
        else:
            await self._put_trail_stops(con_id, stops, price)

    async def _put_trail_stops(self, con_id: int, stops: list[Trade], price: float):
        """A trail's stops at `price`. Shares' stops that don't work outside
        regular hours are, at their first change there, replaced by one that
        does (ADR 0026), the take profit sent again beside it; a stop limit's
        limit keeps its distance from then on."""
        contract = self._routed(stops[0].contract)
        name = self._name_of(contract)
        if not _asleep(stops, await self._extended(contract)):
            await self._move_orders(stops, price, name, label="Trail")
            return
        item = self._holding(con_id, None)
        plan = self._plan_at(item, price)
        targets = self._take_profits(contract, plan)
        # Never for more than the stops it replaces
        size = min(sum(_left(t) for t in stops), _paired(plan.size, targets))
        order = Order(
            action=plan.action,
            totalQuantity=size,
            orderType="STP",
            auxPrice=plan.price,
            tif="GTC",
            outsideRth=False,
        )
        try:
            await self._swap(
                contract, name, stops, targets, order, "the stop", last=self._last(item)
            )
        except Refused as refused:
            # The engine only logs a refusal: with no stop left, the pages
            # have to hear of it
            if self.reject and not self.trail_stops(con_id):
                self.reject(stops[0], 0, str(refused))
            raise

    # --- A Bracket put on a holding (spec 45, ADR 0015) -----------------------

    async def bracket_preview(self, con_id: int) -> dict:
        """What a holding's pending Bracket needs of it now: its average price,
        last price and tick, the prices of the stop and take profit it already
        has (legs the pending Bracket leaves out), and whether it is
        `eligible`, else the `reason`. `stop_eligible`: whether a stop alone can
        go on it, which an underlying stop doesn't keep it from. Sends nothing."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, None)
        plan = self._plan(item)
        last = self._last(item)
        stop_eligible = False
        try:
            self._check_free(con_id)
            name = self._name_of(item.contract)
            await self._refuse_unprotectable(item.contract, plan.action, name)
            stop_eligible = True
            self._refuse_beside_underlying_stop(item.contract, plan.action, name)
            reason = None
        except Refused as refused:
            reason = str(refused)
        stops, trails, targets = self._protective(item.contract, plan)
        stop = next(iter(stops), None)
        target = next(iter(targets), None)
        return {
            "eligible": reason is None,
            "reason": reason,
            "stop_eligible": stop_eligible,
            "quantity": item.position,
            "average": item.averageCost / self._point_value(item.contract),
            "last": last,
            "tick": plan.tick_at(last) if last else plan.tick,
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
        async with self.working(con_id):
            return await self._bracket(con_id, stop, take_profit, quantity)

    async def _bracket(
        self, con_id: int, stop: float | None, take_profit: float | None, quantity: float
    ) -> dict:
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        item = await self._held_known(con_id, quantity)
        for kind, price in (("stop", stop), ("take_profit", take_profit)):
            if price is not None:
                await self._check_protect(item, self._plan_at(item, price), kind)
        contract = self._routed(item.contract)
        plan = self._plan(item)
        self._refuse_beside_underlying_stop(contract, plan.action, self._name_of(contract))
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
                f"{self._name_of(contract)} has orders outside an OCA group: set both legs of the "
                "Bracket so they can be sent again together"
            )
        name = self._name_of(contract)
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
                        contract, name, old, [], order, f"the {_LABELS[kind]}", group=group,
                        last=self._last(item),
                    )
                )
            except Refused as refused:
                if not notices:
                    raise
                raise Refused(f"{notices[-1]}; the {_LABELS[kind]} was not placed: {refused}") from refused
            if kind == "stop":
                self._protection_replaced(item.contract.conId)
            old = []
            notices.append(f"{_LABELS[kind].capitalize()} at {plan.text(plan.price)}")
        if stop is not None and (note := self._session_note("stop", await self._extended(contract))):
            notices.append(note)
        return {"quantity": item.position, "order_ids": ids, "notice": "; ".join(notices)}

    def _plan(self, item) -> "BreakEven":
        """The holding's side, size and tick, at its break-even."""
        average = item.averageCost / self._point_value(item.contract)
        return BreakEven.of(item, average, self._tick_at(item.contract))

    def _plan_at(self, item, price: float) -> "BreakEven":
        """The holding's side, size and tick, with `price` snapped to the tick
        of that price (an option's tick changes with its price)."""
        plan = self._plan(item)
        tick = plan.tick_at(price)
        return replace(plan, price=on_tick(price, tick), tick=tick)

    def _protective(self, contract, plan: "BreakEven") -> tuple[list[Trade], list[Trade], list[Trade]]:
        """This client's resting stops, trailing stops and take profits that
        protect the holding."""
        active = _active_legs(self._resting(contract), plan.action)
        return (
            _of_kind("stop", active), _of_kind("trail", active), _of_kind("take_profit", active)
        )  # fmt: skip

    def _replaced_by(self, kind: str, contract, plan: "BreakEven") -> list[Trade]:
        """The underlying stops a new protective order of `kind` replaces."""
        return [] if kind == "take_profit" else self._underlying_stops(contract, plan.action)

    @staticmethod
    def _check_whole(item, name: str):
        """Refuse a holding no protective order goes on: a sold option, or a fraction."""
        if item.position < 0 and item.contract.secType == "OPT":
            raise Refused(f"{name} is a short option: only long options are protected")
        if item.position != int(item.position):
            raise Refused(
                f"{name}: the holding is {item.position:,} and only whole shares or "
                "contracts can be protected here; use TWS"
            )

    async def _check_protect(self, item, plan: "BreakEven", kind: str):
        contract = item.contract
        name = self._name_of(contract)
        self._check_whole(item, name)
        await self._refuse_unprotectable(contract, plan.action, name)
        if kind == "take_profit":
            self._refuse_beside_underlying_stop(contract, plan.action, name)
        last = self._last(item)
        if not last or last <= 0:
            raise Refused(f"No market price for {name} yet")
        # A stop (and the start of a trail) is on the loss side of the market
        # and a take profit on the profit side, at least a tick away
        below = plan.long == (kind != "take_profit")
        gap = round((plan.price - last) / plan.tick, 6)
        if below and gap > -1:
            raise Refused(f"A {_LABELS[kind]} must be below the market ({plan.text(last)})")
        if not below and gap < 1:
            raise Refused(f"A {_LABELS[kind]} must be above the market ({plan.text(last)})")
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
        group: str | None = None,
        last: float | None = None,
    ) -> int:
        """Send `order`, replacing the `old` orders, in one OCA group with the
        `partners` (the other side of the holding's protection: only one of
        them may close it, or an option is left short). The pair is always born
        together in a new group (ADR 0020; IB never revises the group of a live
        order, 10327): every partner is adopted, cancelled with `old` and sent
        again beside it. Cancel and wait for IB; send the stop side first, then the
        take profit; if a stop side fails, cancel what was sent and put back
        what was cancelled; if a take profit fails, keep the stop side sent (a
        take profit put back outside the group could fill beside it). An
        explicit `group` is the one a Bracket's legs share, or none (""). `last`, the holding's
        price, restarts a trailing stop sent again where it has trailed to.
        Outside regular hours shares' orders are sent, and sent again, in the
        form that works then (`outside_rth`)."""
        if group is None:
            group = self._new_group(contract)
        extended = await self._extended(contract)
        adopted = partners
        replaced = old + adopted
        if replaced:
            await self._cancel_replaced(replaced, contract, name, last)
        order.ocaGroup, order.ocaType = group, OCA_TYPE if group else 0
        sends = [(order, what)] + [
            (_copy_order(t, group, last, self._tick_at(contract)), f"the {_noun(t)}")
            for t in adopted
        ]
        if extended:
            for new, _ in sends:
                outside_rth(new, self.offset())
        # The stop side first: it shortens the time the holding has no stop
        sends.sort(key=lambda s: not on_loss_side(s[0]))
        sent: list[Trade] = []
        for new, label in sends:
            try:
                sent.append(await self._send(contract, new, name, label))
            except OrderFailed as failed:
                gone = await self._drop_failed(failed, name)
                if not on_loss_side(new) and sent:
                    # The stop side is all sent and works: kept, the take
                    # profit is lost rather than put back beside it
                    raise Refused(f"{failed}{_kept(sent, adopted)}") from failed
                cancelled = await self._cancel_sent(sent, name)
                if replaced and not (gone and cancelled):
                    unsure = ([] if cancelled else sent) + ([] if gone else [failed.trade])
                    raise Refused(
                        f"{failed}; IB did not confirm cancelling the new {_kinds(unsure)}, which "
                        "may still be live, so nothing was put back: check the orders in TWS"
                    ) from failed
                if not replaced:
                    raise
                lost = await self._restore(replaced, contract, name, last)
                raise Refused(f"{failed}{_put_back(replaced, lost)}") from failed
            if adopted and new is not order:
                log.info(
                    "Protect: %s on %s resent in OCA group %s (ID: %s)",
                    new.orderType, name, group, new.orderId,
                )
        return _ident(order)

    async def _cancel_replaced(
        self, replaced: list[Trade], contract, name: str, last: float | None = None
    ):
        """Cancel the orders the new one replaces and the adopted partners at
        once, and wait for IB. If it doesn't confirm, the ones it did cancel are
        put back as they were and nothing is sent. If one filled meanwhile the
        holding changed: nothing is sent or put back (sized for the holding
        that was, either could sell more than is held)."""
        filled = {id(t): t.orderStatus.filled or 0 for t in replaced}
        for trade in replaced:
            self.ib.cancelOrder(trade.order)
            log.info(
                "Protect: cancelling %s [%s] on %s", trade.order.orderType, trade.order.orderId, name
            )
        confirmed = await self._wait_until(lambda: all(t.isDone() for t in replaced))
        fills = [
            t for t in replaced
            if t.orderStatus.status == "Filled" or (t.orderStatus.filled or 0) > filled[id(t)]
        ]
        if fills:
            raise Refused(
                f"The {_kinds(fills)} on {name} filled while it was being cancelled; nothing "
                "was sent and nothing was put back: check the holding and its orders"
            )
        theirs = [t for t in replaced if t.order.orderId in self._user_cancels]
        if theirs:
            done = [t for t in replaced if t.isDone() and t not in theirs]
            lost = await self._restore(done, contract, name, last)
            raise Refused(
                f"The {_kinds(theirs)} on {name} was cancelled meanwhile; nothing else was sent"
                f"{_put_back(done, lost) if done else ''}"
            )
        if confirmed:
            return
        done = [t for t in replaced if t.isDone()]
        lost = await self._restore(done, contract, name, last)
        raise Refused(
            f"IB did not confirm cancelling the {_kinds([t for t in replaced if not t.isDone()])} "
            f"on {name}; "
            "nothing else was sent"
            f"{_put_back(done, lost) if done else ''}"
        )

    async def _cancel_sent(self, sent: list[Trade], name: str) -> bool:
        """Cancel the new orders IB accepted before another failed; whether IB
        confirmed it (True with none)."""
        for trade in sent:
            if not trade.isDone():
                self.ib.cancelOrder(trade.order)
                log.info(
                    "Protect: cancelling the new %s [%s] on %s",
                    trade.order.orderType, trade.order.orderId, name,
                )
        return not sent or await self._wait_until(lambda: all(t.isDone() for t in sent))

    async def _restore(
        self, cancelled: list[Trade], contract, name: str, last: float | None = None
    ) -> list[tuple[Trade, str]]:
        """Send again each cancelled order as it was, in the OCA group it had
        (a Bracket leg, its parent long filled, without `parentId`). Returns
        what went wrong, one line per order not put back."""
        problems = []
        # Orders with no group of their own (a Bracket's legs, tied by their
        # parent) come back without it: put back together, they share a new
        # group, else a stop and a take profit could both fill
        loose = [t for t in cancelled if not t.order.ocaGroup]
        sides = {on_loss_side(t.order) for t in loose}
        together = self._new_group(contract) if len(sides) == 2 else None
        for old in cancelled:
            what = _noun(old)
            group = together if together and not old.order.ocaGroup else None
            try:
                await self._send(contract, _copy_order(old, group, last, self._tick_at(contract)), name, f"the restored {what}")
            except OrderFailed as failed:
                if self.reject and not failed.reported:
                    self.reject(
                        failed.trade,
                        0,
                        failed.text or f"IB did not accept the {old.order.orderType} order on {name}",
                    )
                problems.append((old, str(failed)))
                log.error("Protect: could not restore the %s on %s: %s", what, name, failed)
        return problems

    def _last(self, item) -> float:
        """The holding's last price per share or contract. From IB's live P&L
        (what the page shows) when known: (cost + P&L) / (size x multiplier);
        else the portfolio's `marketPrice`, which IB refreshes slowly."""
        live = self.live_unrealized(item.contract.conId) if self.live_unrealized else None
        size = item.position * self._point_value(item.contract)
        future = item.contract.secType == "FUT"
        # A future's tick can be finer than four decimals (6E's is 0.00005)
        places = SENT_DECIMALS if future else 4
        if live is not None and size:
            last = round((item.averageCost * item.position + live) / size, places)
            if last > 0:
                return last
        if future and size and math.isfinite(item.marketValue):
            # In dollars, where the price of one quoted in cents might not be
            return round(item.marketValue / size, places)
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
        """Wait until condition() holds, False after `seconds`. It is looked at
        again as soon as IB reports an order (status, open order or error: spec
        52, ticket 06), and every POLL_SECONDS besides, for what no event tells."""
        deadline = self.now().timestamp() + (seconds or CANCEL_TIMEOUT_SECONDS)
        if condition():
            return True
        changed = asyncio.Event()

        def on_event(*_):
            changed.set()

        events = [self.ib.orderStatusEvent, self.ib.openOrderEvent, self.ib.errorEvent]
        for event in events:
            event += on_event
        try:
            while not condition():
                if self.now().timestamp() >= deadline:
                    return False
                changed.clear()
                waiting = {
                    asyncio.ensure_future(self.sleep(POLL_SECONDS)),
                    asyncio.ensure_future(changed.wait()),
                }
                try:
                    await asyncio.wait(waiting, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    for task in waiting:
                        task.cancel()
            return True
        finally:
            for event in events:
                event -= on_event

    async def cancel(self, order_id: int, target_only: bool = False) -> dict:
        """Cancel a live order of the account, whichever application placed it,
        with its Bracket: a leg takes its sibling and a parent still resting
        with it, a parent its legs. `order_id` is the one the orders list
        shows (the permanent id, else the client's). Refused when IB doesn't
        confirm every cancel. With `target_only`, only the target of a held
        option's underlying stop goes (spec 75)."""
        if target_only:
            found, _ = await self._find_order(order_id)
            # With no stop beside it, the target is the whole order
            if not _target_only(found):
                return await self._remove_target(order_id)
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
        asked = {t.order.orderId for t in group if self._manageable(t)}
        self._user_cancels |= asked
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
            # Still live: a later replacement is not the one it cancelled
            self._user_cancels -= {t.order.orderId for t in group if not t.isDone()}
            raise Refused(f"IB did not confirm cancelling the order on {name}{hint}")
        return {"cancelled": [_ident(t.order) for t in group]}

    async def _remove_target(self, order_id: int) -> dict:
        """Cancel a held option's underlying stop and send it again without its
        target: IB doesn't change the number of conditions of a live order."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        found, _ = await self._find_order(order_id)
        # Not while its stop is being moved, by hand or by a trail: each resends the whole order
        async with self._change_of(order_id), self.working(found.contract.conId):
            trade, trades = await self._find_order(order_id)
            order, contract = trade.order, trade.contract
            await self._learn_order(trade)
            name = self._name_of(contract)
            if not watches_underlying(order) or underlying_target_of(order, contract.right) is None:
                raise Refused(f"The order on {name} has no target")
            self._refuse_unchangeable(order, name)
            # Sent again it hangs from no entry: with nothing bought it would sell what isn't held
            if any(
                order.parentId
                and t.order.orderId == order.parentId
                and t.order.clientId == order.clientId
                and not t.orderStatus.filled
                for t in trades
            ):
                raise Refused(f"The entry of {name} is still waiting: cancel the whole Open")
            if trade.orderStatus.filled:
                raise Refused(f"The order on {name} is already selling; nothing was sent")
            new = without_target(order, contract.right)
            now = await self._change_underlying(trade, new, "price", name)
        return {"order_id": now.order.orderId}

    def _refuse_unchangeable(self, order: Order, name: str):
        """Refuse an order this connection can't send again."""
        if order.orderId == 0:
            raise Refused(
                f"The order on {name} was placed in TWS and has no API id: change it in TWS"
            )
        if order.clientId != self.client_id() and self.client_id() != 0:
            raise Refused(
                f"The order on {name} belongs to another application: IB only lets the "
                "master API client (client ID 0) change it; set IB_CLIENT_ID=0 or change it in TWS"
            )

    async def change_price(self, order_id: int, price: float, target: bool = False) -> dict:
        """Resend a live order with only its price changed (spec 32, ADR 0007):
        a limit's price or a stop's trigger, snapped to the tick, or the price
        of the underlying an underlying stop waits for, to the cent (spec 69),
        its `target`'s alone with that (spec 75).
        Quantity, side, type and the rest of its Bracket are untouched.
        `order_id` is the one the orders list shows. Refused when this
        connection can't modify it, the price is on the wrong side for a take
        profit or a stop loss, or IB doesn't take the change."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        # A trail moves only the stop: its target is changed as any order's price
        trailed = None if target else self._trailed(order_id)
        if trailed is not None:
            moved = await self.trails.drag(trailed.contract.conId, price)
            return {"order_id": trailed.order.orderId, "price": moved}
        async with self._change_of(order_id):
            if not target:
                return await self._change_price(order_id, price)
            # Not while a trail resends the same order with another stop
            found, _ = await self._find_order(order_id)
            async with self.working(found.contract.conId):
                return await self._change_price(order_id, price, target=True)

    @asynccontextmanager
    async def _change_of(self, order_id: int):
        """One change of a live order at a time: each resends all of it."""
        lock = self._changing.setdefault(order_id, asyncio.Lock())
        try:
            async with lock:
                yield
        finally:
            if not lock.locked() and self._changing.get(order_id) is lock:
                del self._changing[order_id]

    def _trailed(self, order_id: int) -> Trade | None:
        """The order the list shows as `order_id` if it is a trail's stop: it
        may go past what the holding cost, which a plain stop may not."""
        if self.trails is None:
            return None
        for trade in self.ib.openTrades():
            order = trade.order
            if (order.permId or order.orderId) == order_id and self._manageable(trade):
                con_id = trade.contract.conId
                if self.trails.has(con_id) and trade in self.trail_stops(
                    con_id, self.trails.follows_underlying(con_id)
                ):
                    return trade
        return None

    async def _change_price(self, order_id: int, price: float, target: bool = False) -> dict:
        trades = await self._live_orders()
        target_trade = next(
            (t for t in trades if (t.order.permId or t.order.orderId) == order_id), None
        )
        if target_trade is None:
            raise Refused("That order is no longer open")
        order, contract = target_trade.order, target_trade.contract
        await self._learn_order(target_trade)
        name = self._name_of(contract)
        watching = watches_underlying(order)
        field = PRICE_FIELDS.get(order.orderType)
        if target and (not watching or underlying_target_of(order, contract.right) is None):
            raise Refused(f"The order on {name} has no target")
        if watching and not target and _target_only(target_trade):
            raise Refused(f"The order on {name} has no stop")
        waits = waits_for(order)
        if field is None and not watching and waits is None:
            raise Refused(f"A {order.orderType} order has no single price to change here")
        self._refuse_unchangeable(order, name)
        # A new condition would hold back what is still to be bought
        if waits and target_trade.orderStatus.filled:
            raise Refused(f"The entry of {name} has partly filled: its price can't be changed")
        # The price of the underlying, a stock or an index, goes to the cent
        tick = SHARE_TICK if watching or waits else self._tick_at(contract)(price)
        snapped = on_tick(price, tick)
        if snapped <= 0:
            raise Refused("The price must be above zero")
        if waits:
            price_of = _entry_price_of
        elif target:
            price_of = partial(underlying_target_of, right=contract.right)
        elif watching:
            price_of = partial(underlying_price_of, right=contract.right)
        else:
            price_of = attrgetter(field)
        if snapped == price_of(order):
            return {"order_id": order.orderId, "price": snapped}
        if drawing_of(order) is not None and not target_trade.orderStatus.filled:
            await self._refuse_crossing_entry(target_trade, trades, snapped, name)
        if waits:
            moved = at_entry_price(order, snapped)
        elif watching:
            await self._refuse_wrong_side_of_underlying(target_trade, trades, snapped, target)
            moved = at_underlying_price(target_trade.order, contract.right, snapped, target)
        else:
            self._refuse_wrong_side(target_trade, trades, snapped, name)
            moved = _at(target_trade, field, snapped, self._tick_at(contract))
        await self._resend(target_trade, moved, price_of, "price", name)
        return {"order_id": order.orderId, "price": snapped}

    async def _refuse_crossing_entry(
        self, trade: Trade, trades: list[Trade], price: float, name: str
    ):
        """A waiting entry stays on its side of the price now, over it or under
        it as it was sent; an option's, between its stop and its target too.
        Those of shares and futures are orders of their own (`_refuse_past_legs`)."""
        order, contract = trade.order, trade.contract
        waits = waits_for(order)
        if waits:
            if self.underlying_price is None:
                raise Refused("There is no price of the underlying to check the entry against")
            above = waits["above"]
            market = await self.underlying_price(contract.symbol)
        else:
            if self.price is None:
                raise Refused(f"There is no price of {name} to check the entry against")
            # A stop waits to be broken through, a limit to be come back to
            above = (order.orderType != "LMT") == (order.action == "BUY")
            market = await self.price(contract, order.action)
        # A snapshot takes up to 11 s: it may have filled, or been cancelled
        if trade.isDone():
            raise Refused("That order is no longer open")
        if price <= market if above else price >= market:
            raise Refused(
                f"The entry of {name} must stay {'above' if above else 'below'} "
                f"the market (${market:,.2f})"
            )
        if not waits:
            return
        # A call's stop is under its entry and its target over it, a put's the other way
        way = 1 if contract.right[:1] == "C" else -1
        for leg in trades:
            if leg.order.parentId != order.orderId or leg.order.clientId != order.clientId:
                continue
            stop = underlying_stop_of(leg.order, contract.right)
            if stop is None:
                continue
            levels = [("stop", stop["price"], -way)]
            if "target" in stop:
                levels.append(("target", stop["target"], way))
            for what, level, beyond in levels:
                if (price - level) * beyond >= 0:
                    raise Refused(
                        f"The entry of {name} can't be moved past its {what} at ${level:,.2f}"
                    )

    async def _refuse_wrong_side_of_underlying(
        self, trade: Trade, trades: list[Trade], price: float, target: bool
    ):
        """An underlying stop stays short of the underlying's price now, not of
        what the holding cost: it may go past where the underlying was at the
        entry, to keep a profit. Its target stays beyond it. While its entry
        still waits for a price of the underlying, both stay on their sides of
        that too."""
        if self.underlying_price is None:
            raise Refused("There is no price of the underlying to check the stop against")
        symbol, right = trade.contract.symbol, trade.contract.right
        spot = await self.underlying_price(symbol)
        # A snapshot takes up to 11 s: it may have fired, or been cancelled
        stop = underlying_stop_of(trade.order, right)
        if trade.isDone() or stop is None:
            raise Refused("That order is no longer open")
        order = trade.order
        entry = next(
            (
                waiting["price"]
                for t in trades
                if order.parentId
                and t.order.orderId == order.parentId
                and t.order.clientId == order.clientId
                and (waiting := waits_for(t.order))
            ),
            None,
        )
        # A put's is over the price
        put = right[:1] == "P"
        for level in (entry, spot):
            if level is None:
                continue
            refuse = refuse_wrong_side_of_target if target else refuse_wrong_side_of_underlying
            refuse(symbol, put, level, price)

    async def _resend(
        self,
        trade: Trade,
        new: Order,
        read: Callable[[Order], float | None],
        what: str,
        name: str,
    ):
        """Send a live order again as `new`, a copy of it with something
        changed, and wait for IB to take it: to show what `read` finds in
        `new`. Refused when it turns it down or says nothing. `what` names what
        changed in the refusal."""
        order = trade.order
        value = read(new)

        def same_order(t: Trade) -> bool:
            return t.order.orderId == order.orderId and t.order.clientId == order.clientId

        # IB confirms by sending the order back with the new value (an
        # openOrder, which replaces `trade.order`: placeOrder's Trade may not be
        # the one kept), or turns it down: a status that ends it, or an error
        # for the order's id
        seen = {"value": False, "done": False, "error": None}
        placed: list[Trade] = []

        def on_open(t: Trade):
            if same_order(t) and read(t.order) == value:
                seen["value"] = True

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
                or seen["value"]
                or any(t.isDone() or read(t.order) == value for t in known())
            )

        self.ib.openOrderEvent += on_open
        self.ib.orderStatusEvent += on_status
        self.ib.errorEvent += on_error
        try:
            new.transmit = True  # legs of a Bracket were placed untransmitted
            log.info(
                "Changing %s [%s] on %s: %s %s -> %s",
                order.orderType, order.orderId, name, what, read(order), value,
            )
            placed.append(send(self.ib, self._routed(trade.contract), new))
            confirmed = await self._wait_until(settled, CANCEL_ORDER_TIMEOUT_SECONDS)
        finally:
            self.ib.openOrderEvent -= on_open
            self.ib.orderStatusEvent -= on_status
            self.ib.errorEvent -= on_error
        if seen["error"] is not None:
            raise Refused(f"IB rejected the new {what} of the order on {name}: {seen['error']}")
        if seen["done"] or any(t.isDone() for t in known()):
            raise Refused(f"IB rejected the new {what} of the order on {name}")
        if not confirmed:
            raise Refused(f"IB did not confirm the new {what} of the order on {name}")

    async def change_quantity(self, order_id: int, quantity: int) -> dict:
        """Leave `quantity` still to fill on a live order and on the rest of its
        Bracket or OCA group (ADR 0019); `order_id` is the one the orders list
        shows. An exit never grows past the holding, an entry only while the
        Daily Loss Limit allows opening. Nothing is sent unless this connection
        can change every one of them; if IB turns one down, those already
        changed are put back."""
        if not self.ib.isConnected():
            raise ConnectionError("IB is disconnected")
        target, trades = await self._find_order(order_id)
        con_id = target.contract.conId
        async with self.working(con_id):
            return await self._change_quantity_locked(order_id, quantity, target, trades)

    async def _change_quantity_locked(
        self, order_id: int, quantity: int, target: Trade, trades: list[Trade]
    ) -> dict:
        # No price change meanwhile: resent from a stale copy it would undo this
        keys = sorted(t.order.permId or t.order.orderId for t in self._bracket_of(target, trades))
        locks = [(key, self._changing.setdefault(key, asyncio.Lock())) for key in keys]
        held_locks: list[asyncio.Lock] = []
        try:
            for _, lock in locks:
                await lock.acquire()
                held_locks.append(lock)
            return await self._change_quantity(order_id, quantity)
        finally:
            for lock in held_locks:
                lock.release()
            for key, lock in locks:
                if not lock.locked() and self._changing.get(key) is lock:
                    del self._changing[key]

    async def _find_order(self, order_id: int) -> tuple[Trade, list[Trade]]:
        """The live order the orders list shows as `order_id`, and all of them."""
        trades = await self._live_orders()
        target = next(
            (t for t in trades if (t.order.permId or t.order.orderId) == order_id), None
        )
        if target is None:
            raise Refused("That order is no longer open")
        return target, trades

    async def _change_quantity(self, order_id: int, quantity: int) -> dict:
        target, trades = await self._find_order(order_id)
        group = self._bracket_of(target, trades)
        contract = target.contract
        await self._learn_order(target)
        name = self._name_of(contract)
        client_id = self.client_id()
        if not all(resizable(t.order, client_id) for t in group):
            if any(t.order.orderType not in RESIZE_TYPES for t in group):
                kinds = ", ".join(sorted({t.order.orderType for t in group}))
                raise Refused(f"The quantity of these orders on {name} can't be changed here: {kinds}")
            if any(t.order.orderId == 0 for t in group):
                raise Refused(
                    f"The order on {name} was placed in TWS and has no API id: change it in TWS"
                )
            raise Refused(
                f"The order on {name} belongs to another application: IB only lets the "
                "master API client (client ID 0) change it; set IB_CLIENT_ID=0 or change it in TWS"
            )
        parents = {t.order.parentId for t in group if t.order.parentId}
        entry = next((t for t in group if t.order.orderId in parents), None)
        if entry is not None and any(t.orderStatus.filled for t in group):
            raise Refused(_partly_filled(name))

        def left(t: Trade) -> float:
            return t.order.totalQuantity - (t.orderStatus.filled or 0)

        pending = [t for t in group if left(t) != quantity]
        if not pending:
            return {"order_id": order_id, "quantity": quantity, "changed": []}
        increasing = any(left(t) < quantity for t in pending)
        item = self._held(contract.conId)
        action = (entry or target).order.action
        exits = (
            entry is None
            and item is not None
            and (item.position > 0) == (action == "SELL")
        )
        if increasing:
            if exits:
                self._refuse_past_holding(item, action, quantity, group, trades, name)
            else:
                if contract.secType == "OPT" and action == "SELL":
                    raise Refused(f"Options are never sold to open: {name} can't be increased")
                if self.refuse_open is not None:
                    self.refuse_open()

        # The entry grows before its legs and shrinks after them; the stop side
        # goes before the take profit
        def turn(t: Trade) -> int:
            if t is entry:
                return 0 if increasing else 3
            return 1 if on_loss_side(t.order) else 2

        last = self._last(item) if item is not None else None

        async def resize(t: Trade, total: float):
            resized = duplicate(t.order)
            resized.totalQuantity = total
            if t.order.orderType == "TRAIL":
                resized.trailStopPrice = _trailed_to(t, last, self._tick_at(contract))
            await self._resend(t, resized, attrgetter("totalQuantity"), "quantity", name)

        done: list[tuple[Trade, float]] = []
        for t in sorted(pending, key=turn):
            before = t.order.totalQuantity
            try:
                await resize(t, (t.orderStatus.filled or 0) + quantity)
            except Refused as refused:
                lost = False
                for changed, total in reversed(done):
                    try:
                        await resize(changed, total)
                    except Refused:
                        lost = True
                if lost:
                    raise Refused(
                        f"{refused}; the other orders on {name} could not be put back: "
                        "check them in TWS"
                    ) from refused
                if done:
                    raise Refused(
                        f"{refused}; the other orders on {name} were put back as they were"
                    ) from refused
                raise
            done.append((t, before))
        return {"order_id": order_id, "quantity": quantity, "changed": [_ident(t.order) for t, _ in done]}

    def _held(self, con_id: int):
        """The account's holding of the contract, None if it has none."""
        accounts = self.ib.managedAccounts()
        items = self.ib.portfolio(accounts[0] if accounts else "")
        return next((i for i in items if i.contract.conId == con_id and i.position), None)

    @staticmethod
    def _refuse_past_holding(
        item, action: str, quantity: int, group: list[Trade], trades: list[Trade], name: str
    ):
        """An exit never grows past what is held less what the other exits
        already cover (each Bracket or OCA group, its largest order), whichever
        application placed them: filled together they would reverse it. Nor at
        all beside a partly filled Open's legs, which cover what has filled."""
        same = [t for t in trades if t.contract.conId == item.contract.conId]
        if _has_partly_filled_open(same, action):
            raise Refused(_partly_filled(name))
        others: dict[tuple, float] = {}
        for t in _active_legs(same, action):
            if t in group:
                continue
            order = t.order
            key = (order.clientId, order.parentId or order.ocaGroup or order.orderId or order.permId)
            size = order.totalQuantity - (t.orderStatus.filled or 0)
            others[key] = max(others.get(key, 0), size)
        covered = sum(others.values())
        most = max(abs(item.position) - covered, 0)
        if quantity > most:
            why = f", and {covered:,.0f} are covered by other orders" if covered else ""
            raise Refused(
                f"At most {most:,.0f} on {name}: {abs(item.position):,.0f} are held{why}"
            )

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
                reference = held.averageCost / self._point_value(held.contract)
        if reference is None:
            return
        tick = self._tick_at(target.contract)(price)
        # Selling closes a long, whose profit lies above what it cost
        up = order.action == "SELL"
        if order.orderType == "LMT":
            if price <= reference if up else price >= reference:
                raise Refused(
                    f"A take profit on {name} must be {'above' if up else 'below'} "
                    f"{_price_text(reference, tick)}, where it was entered"
                )
        elif price >= reference if up else price <= reference:
            raise Refused(
                f"A stop loss on {name} must be {'below' if up else 'above'} "
                f"{_price_text(reference, tick)}, where it was entered"
            )

    def _refuse_past_legs(self, target: Trade, trades: list[Trade], price: float, name: str):
        """The entry of a Bracket still resting stays short of its take profit
        and beyond its stop loss (a long entry, whose legs sell; the other way
        round for a short), as its legs are judged against it."""
        order = target.order
        tick = self._tick_at(target.contract)(price)
        for leg in trades:
            if leg.order.parentId != order.orderId or leg.order.clientId != order.clientId:
                continue
            up = leg.order.action == "SELL"
            kind = kind_of(leg.order)
            if kind == "take_profit":
                other = leg.order.lmtPrice
                bad = price >= other if up else price <= other
            elif kind == "stop":
                other = leg.order.auxPrice
                bad = price <= other if up else price >= other
            else:
                continue
            if bad:
                what = "take profit" if kind == "take_profit" else "stop loss"
                raise Refused(
                    f"The entry of {name} can't be moved to {_price_text(price, tick)}: its {what} "
                    f"at {_price_text(other, tick)} would be on the wrong side of it"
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

    def _executed(self, contract) -> dict[int, float]:
        """What each order of this client on the contract has filled, the
        finished ones included."""
        return {
            id(t): t.orderStatus.filled or 0
            for t in self.ib.trades()
            if t.contract.conId == contract.conId and self._manageable(t)
        }

    def _filled_since(self, contract, before: dict[int, float]) -> bool:
        """Whether any order of this client on the contract has filled
        anything since `before`, what `_executed` said then."""
        return any(filled > before.get(key, 0) for key, filled in self._executed(contract).items())

    def _kept_entries(self, contract) -> list[Trade]:
        """The entries waiting on the contract with nothing filled, and their
        legs, which a Close leaves: a plan of its own, protecting nothing held
        (spec 75). One partly filled goes, as its legs protect what is sold."""
        resting = self._resting(contract)
        entries = {
            (t.order.clientId, t.order.orderId): t
            for t in resting
            if drawing_of(t.order) is not None and not t.orderStatus.filled
        }
        return [
            t
            for t in resting
            if (t.order.clientId, t.order.orderId) in entries
            or (t.order.clientId, t.order.parentId) in entries
        ]

    def _waiting_stays(self, contract, name: str) -> str | None:
        """What a Close says of the entries it leaves waiting, None with none."""
        entries = [t.order for t in self._kept_entries(contract) if drawing_of(t.order) is not None]
        if not entries:
            return None
        return ". ".join(
            f"The waiting entry to {order.action.lower()} {order.totalQuantity:,.0f} {name} stays"
            for order in entries
        )

    async def _cancel_bracket(self, contract, name: str):
        """Cancel the holding's resting legs first: a stop left behind would
        open the position again, reversed, when triggered. A waiting entry
        with nothing filled stays."""
        kept = self._kept_entries(contract)
        bracket = [t for t in self._resting(contract) if t not in kept]
        for trade in bracket:
            self.ib.cancelOrder(trade.order)
            log.info("Cancelling %s [%s] on %s", trade.order.orderType, trade.order.orderId, name)
        if not await self._wait_until(lambda: all(t.isDone() for t in bracket)):
            raise Refused(
                f"IB did not confirm cancelling the SL/TP on {name}; the close was "
                "not sent and the stop still protects it"
            )

    async def _shrink_for_half(
        self, contract, action: str, name: str, remaining: int, settle: "_ShrinkSettle"
    ) -> bool:
        """Shrink the legs for a Close Half; whether any was shrunk or cancelled."""
        resting = self._resting(contract)
        # A partly filled Open's legs protect its filled part, but can't be
        # told apart from the unfilled part's
        if any(t.order.action != action and t.orderStatus.filled > 0 for t in resting):
            raise Refused(_partly_filled(name))
        legs = _active_legs(resting, action)
        # Before any of them is touched
        for leg in legs:
            refuse_unconditioned(leg.order)
        filled_before = [leg.orderStatus.filled for leg in legs]
        confirmed, touched = await self._shrink_bracket_legs(legs, remaining, name, settle)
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
        self, legs: list[Trade], remaining: int, name: str, settle: "_ShrinkSettle"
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
                smaller = duplicate(leg.order)
                smaller.totalQuantity = size
                smaller.transmit = True  # SL legs were placed untransmitted
                settle.expect(smaller.orderId)
                send(self.ib, self._routed(leg.contract), smaller)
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
    tick_at: TickAt
    option: bool = False

    @classmethod
    def of(cls, item, average: float, tick_at: TickAt) -> "BreakEven":
        contract = item.contract
        long = item.position > 0
        tick = tick_at(average)
        steps = round(average / tick, 6)  # floats: 100.0 / 0.01 may be 10000.000000000002
        steps = math.ceil(steps) if long else math.floor(steps)
        return cls(
            on_tick(steps * tick, tick),
            tick,
            long,
            abs(int(item.position)),
            tick_at,
            contract.secType == "OPT",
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
        tick = max(self.tick, self.tick_at(last))
        return on_tick(abs(last - self.price), tick)

    def text(self, price: float) -> str:
        """A price of the holding as a message writes it, with its tick's decimals."""
        return _price_text(price, self.tick)

    def in_profit(self, last: float) -> bool:
        """Whether the market is at least a tick on the profit side."""
        if not last or last <= 0:
            return False
        gap = round((last - self.price) / self.tick, 6)
        return gap >= 1 if self.long else gap <= -1


# The protective orders that can be asked for, as a message calls them
_LABELS = {"stop": "stop", "take_profit": "take profit", "trail": "trailing stop"}
# And the one at a price of the underlying, which has its own path
_NOUNS = _LABELS | {
    "underlying_stop": "underlying stop",
    "underlying_target": "underlying take profit",
}
# The protective orders whose price is the underlying's
_UNDERLYING_KINDS = ("underlying_stop", "underlying_target")


def _price_text(price: float, tick: float) -> str:
    """A price as a message writes it: to the cent, or the decimals of a finer tick."""
    return f"{price:,.{max(2, decimals(tick, SENT_DECIMALS))}f}"


def _joined(*notices: str | None) -> str | None:
    """The notices there are as one, None with none."""
    return ". ".join(n for n in notices if n) or None


def _name(contract) -> str:
    return contract.localSymbol or contract.symbol


def _app_trails(contract) -> bool:
    """Whether the app trails a holding of this contract itself (spec 74):
    shares and options. A future's trail is still IB's."""
    return contract.secType in ("STK", "OPT")


def _is_put(contract) -> bool:
    return contract.right[:1] == "P"


def _left(trade: Trade) -> int:
    """How many an order still has to fill."""
    return int(trade.order.totalQuantity - (trade.orderStatus.filled or 0))


def _partly_filled(name: str) -> str:
    """Why nothing is done to a holding some of whose Open is still to fill."""
    return f"{name} has a partly filled Open; try again once it fills or is cancelled"


def _check_kind(kind: str):
    if kind not in _NOUNS:
        raise Refused(f"Unknown protective order: {kind}")


def _of_kind(kind: Kind, legs: list[Trade]) -> list[Trade]:
    """The legs that are the holding's stops, trailing stops or take profits."""
    return [t for t in legs if kind_of(t.order) == kind]


def _noun(trade: Trade) -> str:
    """What an order is called in a message."""
    if _target_only(trade):
        return _NOUNS["underlying_target"]
    kind = kind_of(trade.order)
    return _NOUNS[kind] if kind else "order"


def _target_only(trade: Trade) -> bool:
    """Whether it is an underlying order with a target and no stop."""
    return trade.order.orderRef == UNDERLYING_PROFIT_REF


def _underlying_action(moving: list[Trade], replaced: list[Trade], target: bool) -> str:
    """What placing a price of the underlying does: `move` it where it is, `add`
    it to the order that has only the other, `replace` or `create`."""
    if not moving:
        return "replace" if replaced else "create"
    ref = UNDERLYING_PROFIT_REF if not target else UNDERLYING_STOP_REF
    return "add" if any(t.order.orderRef == ref for t in moving) else "move"


def _asleep(orders: list[Trade], extended: Session | None) -> bool:
    """Whether any of the orders does nothing now: the market is outside
    regular hours and it only works in them."""
    return extended is not None and any(not works_outside(t.order) for t in orders)


def _noted(note: str | None) -> str:
    """What a success notice adds about the session."""
    return f". {note}" if note else ""


def _protect_action(
    kind: str, stops: list, trails: list, targets: list, extended: Session | None, underlying: list
) -> str:
    """What placing `kind` does with what the holding already has: `move` the
    orders of that kind, `replace` the other kinds of stop (or, outside regular
    hours, stops that don't work then), or `create`."""
    if kind == "take_profit":
        return "move" if targets else "create"
    others = trails or underlying
    if kind == "stop" and stops and not others and not _asleep(stops, extended):
        return "move"
    return "replace" if stops or others else "create"


def _replaces(kind: str, action: str, stops: list, trails: list) -> str | None:
    """Which stop on the contract's price a new one takes the place of, the
    other kind before its own; None when it replaces only an underlying stop,
    or nothing."""
    if action != "replace":
        return None
    had = {"stop": stops, "trail": trails}
    other = "trail" if kind == "stop" else "stop"
    return next((one for one in (other, kind) if had[one]), None)


def _ident(order: Order) -> int:
    """The id the orders list shows for an order: the permanent one, else the
    client's."""
    return order.permId or order.orderId


def _has_partly_filled_open(resting: list[Trade], action: str) -> bool:
    """Whether any of a contract's resting orders on the closing side is a leg
    of an Open only partly filled. With nothing filled yet its legs protect
    nothing, and don't count."""
    entries = {(t.order.clientId, t.order.orderId): t for t in resting}
    for leg in resting:
        order = leg.order
        entry = entries.get((order.clientId, order.parentId)) if order.parentId else None
        if order.action == action and entry is not None and entry.orderStatus.filled:
            return True
    return False


def _active_legs(resting: list[Trade], action: str) -> list[Trade]:
    """The resting orders on the closing side that protect what is held: a leg
    whose parent still rests belongs to an Open that hasn't filled (one that
    has in part is refused first, `_has_partly_filled_open`)."""
    resting_ids = {t.order.orderId for t in resting}
    return [
        t
        for t in resting
        if t.order.action == action
        and t.order.parentId not in resting_ids
        # A waiting entry the other way protects nothing
        and drawing_of(t.order) is None
    ]


def _copy_order(trade: Trade, group: str | None, last: float | None, tick_at: TickAt) -> Order:
    """A new order like the trade's (type, prices, TIF, outside RTH, conditions
    and reference) for what is left of it, with no `parentId`, in `group` (None:
    the OCA group it had).
    A trailing stop starts where it has trailed to, as far as `last` tells:
    the more protective of its stop price and `last` less its distance."""
    old = trade.order
    order = Order(
        action=old.action,
        totalQuantity=old.totalQuantity - (trade.orderStatus.filled or 0),
        orderType=old.orderType,
        auxPrice=old.auxPrice,
        lmtPrice=old.lmtPrice,
        tif=old.tif or "GTC",
        outsideRth=old.outsideRth,
        ocaGroup=old.ocaGroup if group is None else group,
        ocaType=old.ocaType if group is None else OCA_TYPE,
        **identity_of(old),
    )
    if old.orderType == "TRAIL":
        order.trailStopPrice = _trailed_to(trade, last, tick_at)
        if 0 < old.trailingPercent < UNSET_DOUBLE:
            order.trailingPercent = old.trailingPercent
    return order


def _trailed_to(trade: Trade, last: float | None, tick_at: TickAt) -> float:
    old = trade.order
    stop = old.trailStopPrice
    known = 0 < stop < UNSET_DOUBLE
    if not last or last <= 0 or not old.auxPrice or old.auxPrice >= UNSET_DOUBLE:
        return stop
    sell = old.action == "SELL"
    now = last - old.auxPrice if sell else last + old.auxPrice
    tick = tick_at(now)
    # On the tick, away from the market: never closer than the distance
    steps = round(now / tick, 6)
    now = on_tick((math.floor(steps) if sell else math.ceil(steps)) * tick, tick)
    if now <= 0:
        return stop  # the distance is wider than the price: nothing better known
    if not known:
        return now
    return max(stop, now) if sell else min(stop, now)


def _kinds(trades: list[Trade]) -> str:
    """`stop`, `stops and the take profit`…: what the orders are, for a message."""
    counts: dict[str, int] = {}
    for t in trades:
        counts[_noun(t)] = counts.get(_noun(t), 0) + 1
    return " and the ".join(k if n == 1 else f"{k}s" for k, n in counts.items())


def _partners(kind: str, action: str, stops: list, trails: list, targets: list) -> list:
    """The orders a new protective order of `kind` shares its OCA group with:
    none for a move, the stops and trails for a take profit, else the take
    profits."""
    if action == "move":
        return []
    return stops + trails if kind == "take_profit" else targets


def _paired(size: int, partners: list[Trade]) -> int:
    """How many a new protective order is for: what is left to fill of the
    orders beside it, never past the holding; the whole holding with none."""
    left = sum(int(t.order.totalQuantity - (t.orderStatus.filled or 0)) for t in partners)
    return min(size, left) if left > 0 else size


def _uncovered_notice(uncovered: int, size: int, name: str) -> str:
    if not uncovered:
        return ""
    return f"; {uncovered:,} of {size:,} {name} are not covered by it"


def _underlying_prices(stops: list[Trade]) -> list[float]:
    """The prices of the underlying that underlying stops wait for."""
    prices = [underlying_price_of(t.order, t.contract.right) for t in stops]
    return [price for price in prices if price is not None]


def _underlying_targets(stops: list[Trade]) -> list[float]:
    """The prices of the underlying that underlying stops take their profit at."""
    prices = [underlying_target_of(t.order, t.contract.right) for t in stops]
    return [price for price in prices if price is not None]


def _replaced_notice(underlying: list[Trade]) -> str:
    """What a success notice adds about the underlying stops the new stop
    took the place of."""
    if not underlying:
        return ""
    stops = _underlying_prices(underlying)
    if not stops:
        written = " and ".join(f"{price:,.2f}" for price in _underlying_targets(underlying))
        return f"; replaces the underlying take profit at {written}"
    prices = " and ".join(f"{price:,.2f}" for price in stops)
    notice = f"; replaces the underlying stop{'s' if len(stops) > 1 else ''} at {prices}"
    return notice + _lost_targets(underlying)


def _lost_targets(replaced: list[Trade]) -> str:
    """What a success notice adds about the targets that go with the orders
    replaced."""
    # One with only a target is named for what it is
    targets = _underlying_targets([t for t in replaced if not _target_only(t)])
    if not targets:
        return ""
    written = " and ".join(f"{price:,.2f}" for price in targets)
    return f" and {'their targets' if len(targets) > 1 else 'its target'} at {written}"


def _labels(trades: list[Trade]) -> list[str]:
    """What each order is, for a preview's `resends`."""
    return [_noun(t) for t in trades]


def _resent_notice(resent: list[Trade]) -> str:
    """What a success notice adds about the orders sent again in the group."""
    if not resent:
        return ""
    verb = "was" if len(resent) == 1 else "were"
    return f"; the {_kinds(resent)} {verb} resent in the same OCA group"


def _kept(sent: list[Trade], adopted: list[Trade]) -> str:
    """What a refusal adds when a take profit failed after the stop side
    was sent: what stays, and whether the holding is left with no take profit
    or which of its take profits were not resent."""
    text = f"; the new {_kinds(sent)} {'stays' if len(sent) == 1 else 'stay'} in place"
    targets = _of_kind("take_profit", sent)
    if not targets:
        return text + "; the holding has no take profit now"
    lost = len(_of_kind("take_profit", adopted)) - len(targets)
    if lost > 0:
        text += f"; {lost} take profit{'s' if lost > 1 else ''} {'were' if lost > 1 else 'was'} not resent"
    return text


def _put_back(cancelled: list[Trade], lost: list[tuple[Trade, str]]) -> str:
    """What a refusal adds about the orders cancelled and sent again: all put
    back, or which were not."""
    if not lost:
        verb = "was" if len(cancelled) == 1 else "were"
        return f"; the {_kinds(cancelled)} {verb} put back"
    problems = "; ".join(text for _, text in lost)
    if any(on_loss_side(t.order) for t, _ in lost):
        return f"; the holding has NO stop now; {problems}"
    return f"; the take profit was not put back; {problems}"
