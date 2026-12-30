"""Every fill of the account, told to the page (spec 25: the popups' info notices)
and recorded for the fill marks (spec 33, ADR 0008; kept while the position is
held, ADR 0012).

IB sends this client's executions as they happen (`execDetailsEvent`). Fills of
one order that come together (a large order executes in pieces) go out as one
message.

The others (TWS by hand, another client, what happened with the backend off)
only come as answers to `reqExecutions`, for which ib_async emits no event:
`catch_up` records them for the fill marks, with no popup.

An option's Open is marked with what its underlying was worth then, which is
where the chart of the ticker draws the entry, and with the stop and the target
of the underlying it had, which are the ones drawn with it.
"""

import asyncio
import logging
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta

from ib_async import IB, Contract

from .account import _contract_fields
from .contracts import FutureInfo
from .answers import answered
from .ib_conn import ib_end_time
from .models import ET
from .orders import opens
from .protective import underlying_price_of, underlying_target_of, watches_underlying
from .store import Store

log = logging.getLogger(__name__)

# Fills of one order this close to its first are one message
COALESCE_SECONDS = 1
# A fill older than this is history (a replay), not news
MAX_AGE_SECONDS = 60
# Execution ids remembered, so a replay of one isn't told twice
REMEMBERED = 1000


def executed_at(fill) -> datetime:
    """When IB executed it. `fill.time` of a live fill is when it was received."""
    at = fill.execution.time
    return at if at.timestamp() > 0 else fill.time


async def price_at(ib: IB, contract: Contract, at: datetime) -> float | None:
    """What contract traded at in the second of `at`, or last before it; None
    if IB has no trade of it in the minute up to then."""
    end = (at + timedelta(seconds=1)).astimezone(ET)
    bars = await answered(
        ib.reqHistoricalDataAsync(
            contract,
            endDateTime=ib_end_time(end),
            durationStr="60 S",
            barSizeSetting="1 secs",
            whatToShow="TRADES",
            useRTH=False,
            formatDate=2,
        ),
        f"the price of {contract.symbol} at {end:%H:%M:%S}",
    )
    return next((bar.close for bar in reversed(bars) if bar.date <= at), None)


class Fills:
    def __init__(
        self,
        ib: IB,
        account: Callable[[], str],
        notify: Callable[[dict], None],
        now: Callable[[], datetime],
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        store: Store | None = None,
        held: Callable[[], set[int] | None] = lambda: None,
        underlying_price: Callable[[str, datetime], Awaitable[float | None]] | None = None,
        future_info: Callable[[Contract], FutureInfo | None] = lambda contract: None,
        trailed: Callable[[int], bool] = lambda order_id: False,
    ):
        self.ib = ib
        self.account = account
        self.notify = notify
        self.now = now
        self.sleep = sleep
        self.store = store
        # The conIds the account holds now; None while that isn't known
        self.held = held
        # What a ticker was worth at an instant, for an option's Open
        self.underlying_price = underlying_price
        # What IB has said of a future month, None if it hasn't
        self.future_info = future_info
        # Whether an order is a Managed Trail's stop (spec 74)
        self.trailed = trailed
        # That price for each order and contract, asked once for all its pieces
        self._prices: dict[tuple, asyncio.Task] = {}
        # One execution is recorded and told at a time, so an order's marks go out in order
        self._recording = asyncio.Lock()
        self._heard: OrderedDict[str, None] = OrderedDict()
        # The executions already in the store, so catch_up doesn't write them again
        self._kept: set[str] = set()
        self._catching_up: asyncio.Task | None = None
        # The fills of each order waiting to go out, and the tasks that send them
        self._waiting: dict[object, list] = {}
        self._tasks: set[asyncio.Task] = set()

    def start(self):
        self.ib.execDetailsEvent += self._on_fill

    def stop(self):
        self.ib.execDetailsEvent -= self._on_fill
        for task in self._tasks:
            task.cancel()
        self._tasks.clear()
        self._waiting.clear()
        self._prices.clear()

    def catch_up(self):
        """Record what ib_async keeps of the account's executions that isn't in
        the store yet; called each time IB has answered `reqExecutions`."""
        if self.store is None or (self._catching_up and not self._catching_up.done()):
            return
        missing = [
            fill
            for fill in self.ib.fills()
            if self._is_ours(fill.execution) and fill.execution.execId not in self._kept
        ]
        if missing:
            self._catching_up = self._spawn(self._record_all(sorted(missing, key=executed_at)))

    async def _record_all(self, fills):
        for fill in fills:
            await self._record(None, fill)

    def _is_ours(self, execution) -> bool:
        return not execution.acctNumber or execution.acctNumber == self.account()

    def _spawn(self, coroutine) -> asyncio.Task:
        task = asyncio.create_task(coroutine)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    def _on_fill(self, trade, fill):
        execution = fill.execution
        if not self._is_ours(execution):
            return
        if self.store is not None:
            self._spawn(self._record(trade, fill))
        if execution.execId in self._heard:
            return
        if (self.now() - fill.time).total_seconds() > MAX_AGE_SECONDS:
            return
        self._heard[execution.execId] = None
        while len(self._heard) > REMEMBERED:
            self._heard.popitem(last=False)
        order = trade.order if trade is not None else None
        key = (order.permId or order.orderId) if order and (order.permId or order.orderId) else execution.execId
        first = key not in self._waiting
        self._waiting.setdefault(key, []).append((trade, fill))
        if first:
            self._spawn(self._send_later(key))

    async def _record(self, trade, fill):
        """Keep an execution of today for the fill marks, and tell the page the
        mark of its order as it now is. A replay (an execution already kept)
        tells nothing. `trade` is None for one ib_async emitted no event for."""
        execution = fill.execution
        at = executed_at(fill)
        session = at.astimezone(ET).date()
        today = self.now().astimezone(ET).date()
        # An earlier session's execution is kept only for a contract still held (ADR 0012)
        if session > today or (session < today and fill.contract.conId not in (self.held() or ())):
            return
        order = trade.order if trade is not None else None
        key = execution.permId or (order.permId or order.orderId if order else 0) or execution.orderId
        ref = (order.orderRef if order else execution.orderRef) or None
        opened = fill.contract.secType == "OPT" and opens(ref)
        # Now, before anything is waited for: the stop can be moved meanwhile
        stop, target = self._levels_of(order or execution, fill.contract) if opened else (None, None)
        try:
            # Before the lock, which others wait for. The pieces of one order
            # wait on the same request, and so go on in the order they came
            underlying = None
            if (
                self.underlying_price is not None
                and opened
                and not await self.store.has_fill(execution.execId)
            ):
                underlying = await self._underlying_at((key, fill.contract.conId), fill.contract.symbol, at)
            async with self._recording:
                added = await self.store.save_fill(
                    session,
                    {
                        "exec_id": execution.execId,
                        "order_key": str(key or execution.execId),
                        "time": int(at.timestamp()),
                        "con_id": fill.contract.conId,
                        **_contract_fields(fill.contract),
                        "action": "BUY" if execution.side == "BOT" else "SELL",
                        "shares": execution.shares,
                        "price": execution.price,
                        "order_ref": ref,
                        "underlying_price": underlying,
                        "underlying_stop": stop,
                        "underlying_target": target,
                    },
                )
                self._kept.add(execution.execId)
                if not added:
                    return
                marks = await self.store.fill_marks(today, str(key or execution.execId))
        except Exception:
            log.exception("The fill %s could not be kept for the chart", execution.execId)
            return
        for mark in marks:
            # The mark's time is its order's first execution: this one's apart
            self.notify({"type": "fill_mark", "mark": mark, "executed": int(at.timestamp())})

    def _levels_of(self, entry, contract: Contract) -> tuple[float | None, float | None]:
        """The prices of the underlying that the order hung from `entry` (an
        order, or an execution of it) stops and takes its profit at now; None
        for one it hasn't, as with a stop on the premium."""
        # Ids are each client's own, and TWS's orders have none
        order = next(
            (
                t.order
                for t in self.ib.openTrades()
                if entry.orderId
                and (t.order.parentId, t.order.clientId) == (entry.orderId, entry.clientId)
                and watches_underlying(t.order)
            ),
            None,
        )
        if order is None:
            return None, None
        return underlying_price_of(order, contract.right), underlying_target_of(order, contract.right)

    async def _underlying_at(self, order: tuple, symbol: str, at: datetime) -> float | None:
        """The underlying's price when the order was first filled; None, with a
        WARNING, if IB doesn't give it (the mark goes without)."""
        asked = self._prices.get(order)
        if asked is None:
            asked = self._prices[order] = self._spawn(self.underlying_price(symbol, at))
        try:
            price = await asked
        except Exception as error:  # noqa: BLE001 - the fill is kept all the same
            log.warning("No price of %s at the fill: %s", symbol, error)
            price = None
        if price is None:
            self._prices.pop(order, None)
        return price

    async def prune(self):
        """Drop the earlier sessions' executions of what is no longer held
        (ADR 0012); nothing while what is held isn't known."""
        if self.store is None:
            return
        try:
            # Under the lock, so what is held is read as the executions are recorded
            async with self._recording:
                held = self.held()
                if held is not None:
                    await self.store.prune_fills(self.now().astimezone(ET).date(), held)
        except Exception:
            log.exception("The old fills could not be pruned")

    async def _send_later(self, key):
        await self.sleep(COALESCE_SECONDS)
        fills = self._waiting.pop(key, [])
        if not fills:
            return
        trade, first = fills[0]
        shares = sum(f.execution.shares for _, f in fills)
        if not shares:
            return
        price = sum(f.execution.shares * f.execution.price for _, f in fills) / shares
        action = "BUY" if first.execution.side == "BOT" else "SELL"
        order_id = trade.order.orderId if trade is not None else first.execution.orderId
        future = first.contract.secType == "FUT"
        month = self.future_info(first.contract) if future else None
        log.info("Filled %s %s %s @ %s", action, shares, first.contract.symbol, price)
        self.notify(
            {
                "type": "order_filled",
                "order_id": order_id,
                **_contract_fields(first.contract),
                # Two months of a future are told apart by it
                **({"contract_month": month and month.contract_month} if future else {}),
                "action": action,
                "shares": shares,
                "price": price,
                # The popup says it was the trail that sold (or bought back)
                **({"trailing": True} if self.trailed(order_id) else {}),
            }
        )
