"""Ticket 01 of spec 75: ask IB what it does with an Open that waits for a
drawn entry.

PAPER ONLY: it stops unless every account it sees is a paper one (D...), and it
only runs in regular hours. It sells only what it bought itself, and before it
ends, also after Ctrl+C, it cancels its orders. It connects with its own client
id (75, not the app's 11). Run from backend/, with TWS open:

    uv run python ../.scratch/75-entrar-desde-un-dibujo/probe_ib_entry_orders.py PHASE

conditions  a conditional buy that can't fire, with a child of two conditions
            joined by "or", for a call and a put: how IB takes it and gives it
            back after reconnecting, after a change of price and quantity, and
            what becomes of the child when the buy is cancelled. About a minute
conjunction holds one call and sends sells whose two conditions differ in which
            of them says "or": the one that fires tells which one IB reads
fire        conditional buys that wait for the underlying to move 0.05, then
            their child fires at the stop and, in another run, at the target,
            for a call and a put. Up to 20 minutes a run
entries     DAY LMT and STP entries with GTC legs, shares and a future: resting,
            cancelled, and filled
partial     a limit buy bigger than the size offered, cancelled once it has
            partly filled: what becomes of its child
modify      the control of partial's last step: moves the stop of the child of a
            buy that filled whole to a price already met. About a minute
expire      run in the afternoon: leaves entries resting (and a partly filled
            one, if it gets one) and waits for IB to expire them, until 17:15 ET

"After a restart" here is this script reconnecting, as the app would after its
own restart, not a restart of TWS. `expire` can't sell after the close an option
it partly bought: it says STILL HELD, and you sell it in TWS the next session
(it expires then).

The options are of the next expiration of SPY, or --symbol. The future is the
front month of NNQ, or --root. Port 7497 (TWS), or --port N. What it prints is
also kept beside this file, in results/.
"""

import argparse
import asyncio
import sys
import uuid
from datetime import UTC, datetime, time
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from ib_async import (  # noqa: E402
    Contract,
    LimitOrder,
    MarketOrder,
    Option,
    Order,
    PriceCondition,
    StopOrder,
    Trade,
)

from src import protective, ticks  # noqa: E402
from src.contracts import Contracts  # noqa: E402
from src.ib_conn import make_ib  # noqa: E402
from src.models import ET  # noqa: E402
from src.options import on_tick  # noqa: E402

CLIENT_ID = 75
MARK = "probe75"
# How far from the underlying a level is that should be touched soon, in dollars
NEAR = 0.05
# How far one is that must not be, as a share of the price
FAR = 0.05
HERE = Path(__file__).resolve().parent
PHASES = ("conditions", "conjunction", "fire", "entries", "partial", "modify", "expire")


class Stop(Exception):
    """Why the probe doesn't go on."""


def role_of(order: Order) -> str:
    parts = order.orderRef.split(":")
    return parts[1] if len(parts) == 3 else "?"


def priced(contract: Contract, price: float, future_tick: float | None = None) -> float:
    """A price on the instrument's tick."""
    return on_tick(price, ticks.tick_rule(contract, future_tick)(price))


class Probe:
    def __init__(
        self,
        ib,
        port: int,
        symbol="SPY",
        root="NNQ",
        out=print,
        sleep=asyncio.sleep,
        now=lambda: datetime.now(UTC),
    ):
        self.ib = ib
        self.port = port
        self.symbol = symbol
        self.root = root
        self.out = out
        self.sleep = sleep
        self.now = now
        self.contracts = Contracts(ib, 3.0, 2.0, now=now)
        # In every orderRef: what this run sent and filled is told by it
        self.run_id = str(uuid.uuid4())
        self.traded: dict[int, Contract] = {}
        self.tickers: dict[int, Contract] = {}
        # The orders this run placed, to know its fills by if IB cut their ref
        self.order_ids: set[int] = set()
        ib.errorEvent += self._on_error
        self._hear_warnings()

    def _hear_warnings(self):
        """IB can say a margin warning only in an open order's state, which
        ib_async keeps from nobody but a what-if."""
        heard = self.ib.wrapper.openOrder
        said: set[tuple[int, str]] = set()

        def open_order(order_id, contract, order, state):
            if state.warningText and (order_id, state.warningText) not in said:
                said.add((order_id, state.warningText))
                self.out(f"    [IB {self._clock()}] id {order_id}, warning: {state.warningText}")
            heard(order_id, contract, order, state)

        self.ib.wrapper.openOrder = open_order

    # --- Telling --------------------------------------------------------------

    def _on_error(self, req_id, code, text, contract=None):
        # Its connectivity messages say nothing here
        if not 2100 <= code < 2109 and code != 2158:
            self.out(f"    [IB {self._clock()}] id {req_id}, {code}: {text}")

    def _clock(self) -> str:
        return f"{self.now().astimezone(ET):%H:%M:%S}"

    def heading(self, text: str):
        self.out(f"\n=== {self._clock()} ET · {text} ===")

    def ref(self, role: str) -> str:
        return f"{MARK}:{role}:{self.run_id}"

    def told(self, what: str, trade: Trade):
        status = trade.orderStatus
        self.out(
            f"- {what}: {status.status}, filled {status.filled:g} of {trade.order.totalQuantity:g}"
            f" at {status.avgFillPrice}, why held: {status.whyHeld!r}"
        )
        for entry in trade.log:
            if entry.message or entry.errorCode:
                self.out(f"    log: {entry.status} {entry.errorCode or ''} {entry.message}")
        for fill in trade.fills:
            self.out(f"    fill of {fill.execution.shares:g}, ref {fill.execution.orderRef!r}")

    def shown(self, trade: Trade):
        """An order as IB gives it back."""
        order = trade.order
        role = role_of(order)
        same = "whole" if order.orderRef == self.ref(role) else f"CHANGED: {order.orderRef!r}"
        self.out(
            f"- {role} {order.orderId} (parent {order.parentId}): {order.action} {order.totalQuantity:g}"
            f" {order.orderType} {order.tif}, lmt {order.lmtPrice}, aux {order.auxPrice},"
            f" outsideRth={order.outsideRth}, ignoreRth={order.conditionsIgnoreRth},"
            f" cancelsOrder={order.conditionsCancelOrder}; {trade.orderStatus.status}; ref {same}"
        )
        for i, c in enumerate(order.conditions, 1):
            self.out(
                f"    condition {i}: {'>=' if c.isMore else '<='} {c.price} of conId {c.conId}"
                f" on {c.exch}, conjunction {c.conjunction!r}"
            )

    # --- IB -------------------------------------------------------------------

    async def check_paper(self):
        accounts = self.ib.managedAccounts()
        if not accounts or not all(a.startswith("D") for a in accounts):
            raise Stop("This isn't a paper account: nothing was sent")
        self.out(f"Paper account, {self.now().astimezone(ET):%a %Y-%m-%d %H:%M ET}, run {self.run_id}")

    async def underlying(self) -> Contract:
        stock = await self.contracts.underlying(self.symbol)
        if not await self.contracts.in_regular_hours(stock, self.now()):
            raise Stop("The market is closed: run it in regular hours. Nothing was sent")
        return stock

    def watch(self, contract: Contract):
        ticker = self.ib.reqMktData(contract, "", False, False)
        self.tickers[contract.conId] = contract
        return ticker

    async def price(self, contract: Contract) -> float:
        ticker = self.watch(contract) if contract.conId not in self.tickers else self.ib.ticker(contract)
        for _ in range(50):
            for value in (ticker.last, ticker.bid, ticker.close):
                if value is not None and value == value and value > 0:
                    return value
            await self.sleep(0.2)
        raise Stop(f"No price of {contract.localSymbol}: is its market data on?")

    async def option(self, right: str, strike_over: float = 0.0) -> Contract:
        """The call or put of the next expiration after today's, at the strike
        nearest to the underlying, or to `strike_over` above it."""
        stock = await self.underlying()
        spot = await self.price(stock)
        chains = await self.ib.reqSecDefOptParamsAsync(stock.symbol, "", stock.secType, stock.conId)
        # IB also lists Flex options under SMART (2SPY), and rejects their orders
        chain = next((c for c in chains if (c.exchange, c.tradingClass) == ("SMART", stock.symbol)), None)
        if chain is None:
            raise Stop(f"IB lists no options of {stock.symbol}")
        today = f"{self.now().astimezone(ET):%Y%m%d}"
        expiration = min(e for e in chain.expirations if e > today)
        for strike in sorted(chain.strikes, key=lambda k: abs(k - spot - strike_over)):
            wanted = Option(
                stock.symbol, expiration, strike, right, "SMART", currency="USD", tradingClass=stock.symbol
            )
            [found] = await self.ib.qualifyContractsAsync(wanted)
            if found is not None and found.conId:
                return found
        raise Stop(f"IB knows no {right} of {stock.symbol} {expiration}")

    def open_trades(self) -> list[Trade]:
        """This client's live orders, those of earlier runs too."""
        return [
            t
            for t in self.ib.openTrades()
            if t.order.clientId == CLIENT_ID and t.order.orderRef.startswith(MARK)
        ]

    def resting(self, parent_id: int) -> list[Trade]:
        return [t for t in self.open_trades() if parent_id in (t.order.orderId, t.order.parentId)]

    def net(self) -> dict[int, float]:
        """By conId, what this run has bought less what it has sold."""
        net: dict[int, float] = {}
        for fill in self.ib.fills():
            execution = fill.execution
            ours = self.run_id in execution.orderRef or execution.orderId in self.order_ids
            if execution.clientId == CLIENT_ID and ours:
                signed = execution.shares if execution.side == "BOT" else -execution.shares
                net[fill.contract.conId] = net.get(fill.contract.conId, 0) + signed
        return {con_id: held for con_id, held in net.items() if held}

    def place(self, contract: Contract, order: Order) -> Trade:
        self.traded[contract.conId] = contract
        trade = protective.send(self.ib, contract, order)
        self.order_ids.add(trade.order.orderId)
        return trade

    async def settle(self, trade: Trade, seconds: float) -> bool:
        """Wait until the order is over; whether it filled."""
        for _ in range(int(seconds * 5)):
            if trade.isDone():
                break
            await self.sleep(0.2)
        return trade.orderStatus.status == "Filled"

    async def cancel(self, trade: Trade):
        if trade.isDone():
            return
        self.ib.cancelOrder(trade.order)
        await self.settle(trade, 15)
        if not trade.isDone():
            self.out(f"    cancel of {trade.order.orderId} NOT CONFIRMED in 15 s")

    async def reconnect(self):
        """As the app does after a restart: what it knows of the orders is
        what IB says of them."""
        self.out("- reconnecting")
        self.ib.disconnect()
        await self.sleep(2)
        await self.ib.connectAsync("127.0.0.1", self.port, clientId=CLIENT_ID, timeout=10)
        self.tickers.clear()
        await self.ib.reqAllOpenOrdersAsync()
        await self.sleep(2)

    def refuse_rejected(self, trades: list[Trade]):
        """A rejected order answers nothing: stop instead of asking about it."""
        if any(t.orderStatus.status in ("Inactive", "Cancelled", "ApiCancelled") for t in trades):
            raise Stop("IB rejected what was sent (see above): this phase gave no answer")

    async def still_live(self, parent_id: int) -> list[str]:
        """What IB still has of an entry and its children, asked again."""
        await self.reconnect()
        return [f"{role_of(t.order)} {t.order.orderId}" for t in self.resting(parent_id)]

    # --- Orders ---------------------------------------------------------------

    def bracket(self, contract: Contract, parent: Order, children: list[tuple[str, Order]]) -> list[Trade]:
        """The entry, DAY, and what protects it, GTC, sent as the app sends a
        Bracket: only the last one transmits."""
        parent.orderRef, parent.tif = self.ref("entry"), "DAY"
        parent.orderId = self.ib.client.getReqId()
        for role, child in children:
            child.orderRef, child.tif = self.ref(role), "GTC"
            child.orderId = self.ib.client.getReqId()
            child.parentId = parent.orderId
        orders = [parent, *(child for _, child in children)]
        for order in orders:
            order.transmit = order is orders[-1]
        return [self.place(contract, order) for order in orders]

    def exit_order(
        self, contract: Contract, stock: Contract, stop: float, target: float, quantity: int
    ) -> Order:
        """The one sell of an option for its stop or its target."""
        call = contract.right == "C"
        child = protective.underlying_stop_order("SELL", quantity, stop, stock, not call)
        child.conditions[0].conjunction = "o"
        child.conditions.append(
            PriceCondition(isMore=call, price=target, conId=stock.conId, exch=stock.exchange)
        )
        return child

    def conditional(
        self, contract: Contract, stock: Contract, above: bool, entry: float, stop: float, target: float,
        quantity: int = 1, limit: float | None = None,
    ) -> list[Trade]:  # fmt: skip
        """A buy of an option once its underlying is over `entry` (with
        `above`, else under it), and one sell for its stop or its target."""
        call = contract.right == "C"
        parent: Order = MarketOrder("BUY", quantity)
        if limit is None:
            parent.conditions = [
                PriceCondition(isMore=above, price=entry, conId=stock.conId, exch=stock.exchange)
            ]
            parent.conditionsIgnoreRth = False
        else:
            parent = LimitOrder("BUY", quantity, limit)
        child = self.exit_order(contract, stock, stop, target, quantity)
        return self.bracket(contract, parent, [("exit", child)])

    async def far_levels(self, contract: Contract, stock: Contract) -> tuple[float, float, float]:
        """An entry, a stop and a target the underlying won't reach."""
        spot = await self.price(stock)
        over, under = priced(stock, spot * (1 + FAR)), priced(stock, spot * (1 - FAR))
        entry = over if contract.right == "C" else under
        stop = under if contract.right == "C" else over
        target = priced(stock, spot * (1 + 2 * FAR if contract.right == "C" else 1 - 2 * FAR))
        return entry, stop, target

    # --- Phases ---------------------------------------------------------------

    async def conditions(self):
        stock = await self.underlying()
        for right in "CP":
            contract = await self.option(right)
            self.heading(f"{contract.localSymbol}: a buy that can't fire, its child of two conditions")
            entry, stop, target = await self.far_levels(contract, stock)
            parent, child = self.conditional(contract, stock, right == "C", entry, stop, target)
            parent_id, child_id = parent.order.orderId, child.order.orderId
            await self.sleep(5)
            self.told("the buy", parent)
            self.told("the child", child)
            self.refuse_rejected([parent, child])

            self.heading("Given back after reconnecting")
            await self.reconnect()
            for trade in self.resting(parent_id):
                self.shown(trade)

            self.heading("Quantity 2, the entry and the stop 1.00 further")
            further = 1.0 if right == "C" else -1.0
            for trade in sorted(self.resting(parent_id), key=lambda t: t.order.parentId):
                order = protective.duplicate(trade.order)
                order.totalQuantity, order.transmit = 2, True
                # By its side, not its place: the order IB gives them back in is asked
                stop_side = order.orderId == parent_id or (right == "P")
                if order.orderId == parent_id:
                    moved, by = order.conditions[0], further
                else:
                    moved = next(c for c in order.conditions if c.isMore == stop_side)
                    by = -further
                moved.price = priced(stock, moved.price + by)
                self.place(contract, order)
                await self.sleep(3)
            await self.reconnect()
            for trade in self.resting(parent_id):
                self.shown(trade)

            self.heading("Cancelling the buy only")
            for trade in self.resting(parent_id):
                if trade.order.orderId == parent_id:
                    await self.cancel(trade)
            await self.sleep(5)
            self.out(f"- child {child_id}; still live at IB: {await self.still_live(parent_id) or 'none'}")

    async def buy_one(self, contract: Contract) -> bool:
        if self.net().get(contract.conId):
            return True
        order = MarketOrder("BUY", 1, tif="DAY")
        order.orderRef = self.ref("buy")
        trade = self.place(contract, order)
        filled = await self.settle(trade, 30)
        self.told(f"MKT BUY 1 {contract.localSymbol}", trade)
        await self.sleep(1)
        return filled

    async def conjunction(self):
        stock = await self.underlying()
        contract = await self.option("C")
        spot = await self.price(stock)
        # One true at once and one that isn't
        true = PriceCondition(isMore=True, price=priced(stock, spot * (1 - FAR)))
        false = PriceCondition(isMore=True, price=priced(stock, spot * (1 + FAR)))
        for name, pair in (("true, false", (true, false)), ("false, true", (false, true))):
            for first, second in (("o", "a"), ("a", "o")):
                self.heading(f"Conditions {name}; conjunction {first!r} on the 1st, {second!r} on the 2nd")
                if not await self.buy_one(contract):
                    raise Stop("The buy didn't fill: the rest needs a contract held")
                order = MarketOrder("SELL", 1, tif="DAY")
                order.orderRef = self.ref("exit")
                order.conditionsIgnoreRth = False
                order.conditions = [
                    PriceCondition(
                        conjunction=joined, isMore=c.isMore, price=c.price,
                        conId=stock.conId, exch=stock.exchange,
                    )
                    for c, joined in zip(pair, (first, second), strict=True)
                ]  # fmt: skip
                trade = self.place(contract, order)
                fired = await self.settle(trade, 20)
                if fired:
                    verdict = "fired (read as 'or')"
                elif trade.isDone():
                    verdict = "NO VERDICT, the sell ended without filling"
                else:
                    verdict = "did NOT fire (read as 'and')"
                self.told(verdict, trade)
                await self.cancel(trade)
                if not trade.isDone():
                    raise Stop("The sell is still live: another beside it could sell short")
                await self.sleep(1)

    async def fire(self):
        stock = await self.underlying()
        for right in "CP":
            for exit_at in ("stop", "target"):
                contract = await self.option(right)
                spot = await self.price(stock)
                call = right == "C"
                # A break: a call waits for the underlying to rise, a put to fall
                sign = 1 if call else -1
                entry = priced(stock, spot + sign * NEAR)
                stop = priced(stock, entry - sign * (NEAR if exit_at == "stop" else spot * FAR))
                target = priced(stock, entry + sign * (NEAR if exit_at == "target" else spot * FAR))
                self.heading(
                    f"{contract.localSymbol}: buy at {entry} ({stock.symbol} at {spot}), "
                    f"fire at the {exit_at} ({stop if exit_at == 'stop' else target})"
                )
                parent, child = self.conditional(contract, stock, call, entry, stop, target)
                await self.sleep(2)
                self.told("the buy, waiting", parent)
                self.told("the child, waiting", child)
                self.refuse_rejected([parent, child])
                if not await self.settle(parent, 600):
                    self.told("the buy did NOT fill in 10 minutes", parent)
                    await self.cancel(parent)
                    continue
                await self.sleep(1)
                self.told(f"the buy, {stock.symbol} now {await self.price(stock)}", parent)
                self.told("the child, once bought", child)
                fired = await self.settle(child, 600)
                self.told(
                    f"the child {'fired' if fired else 'did NOT fire'}, {stock.symbol} at {await self.price(stock)}",
                    child,
                )
                if not fired:
                    await self.cancel(child)
                    await self.flatten()

    def share_legs(self, quantity: int, stop: float, target: float) -> list[tuple[str, Order]]:
        return [("stop", StopOrder("SELL", quantity, stop)), ("target", LimitOrder("SELL", quantity, target))]

    async def entries(self):
        stock = await self.underlying()
        future = await self.contracts.future(f"{self.root}1!")
        for contract, tick in ((stock, None), (future.contract, future.min_tick)):
            price = await self.price(contract)
            stop = priced(contract, price * (1 - 2 * FAR), tick)
            target = priced(contract, price * (1 + 2 * FAR), tick)
            for kind, order in (
                ("LMT", LimitOrder("BUY", 1, priced(contract, price * (1 - FAR), tick))),
                ("STP", StopOrder("BUY", 1, priced(contract, price * (1 + FAR), tick))),
            ):
                self.heading(f"{contract.localSymbol}: a DAY {kind} entry far from {price}, GTC legs")
                trades = self.bracket(contract, order, self.share_legs(1, stop, target))
                parent_id = trades[0].order.orderId
                await self.sleep(5)
                for name, trade in zip(("entry", "stop", "target"), trades, strict=True):
                    self.told(name, trade)
                self.refuse_rejected(trades)
                await self.reconnect()
                for trade in self.resting(parent_id):
                    self.shown(trade)
                for trade in self.resting(parent_id):
                    if trade.order.orderId == parent_id:
                        await self.cancel(trade)
                await self.sleep(5)
                left = await self.still_live(parent_id)
                self.out(f"- after cancelling the entry, still live at IB: {left or 'none'}")

            for kind in ("LMT", "STP"):
                price = await self.price(contract)
                level = priced(contract, price * 1.0002, tick)
                order = LimitOrder("BUY", 1, level) if kind == "LMT" else StopOrder("BUY", 1, level)
                self.heading(f"{contract.localSymbol}: a DAY {kind} entry near {price}, to fill")
                trades = self.bracket(contract, order, self.share_legs(1, stop, target))
                if await self.settle(trades[0], 300):
                    await self.sleep(2)
                    for name, trade in zip(("entry", "stop", "target"), trades, strict=True):
                        self.told(name, trade)
                else:
                    self.told("did NOT fill in 5 minutes", trades[0])
                await self.flatten()

    async def partly_filled(self) -> list[Trade] | None:
        """A limit buy at the ask for more than is offered, of a cheap option;
        its trades if it filled only in part."""
        stock = await self.underlying()
        spot = await self.price(stock)
        # The thinnest offer is the likeliest to fill only in part
        offers: list[tuple[float, float, int, Contract]] = []
        for over in (-0.01, 0.0, 0.01, 0.02, 0.04):
            tried = await self.option("C", spot * over)
            ticker = self.watch(tried)
            await self.sleep(3)
            if ticker.ask > 0 and ticker.askSize > 0:
                # Far more than offered, so what is offered next doesn't fill it
                quantity = int(min(max(ticker.askSize * 10, 100), 2000 / (ticker.ask * 100)))
                if quantity > ticker.askSize:
                    offers.append((ticker.askSize, ticker.ask, quantity, tried))
        if not offers:
            self.out("- no call offers less than $2,000 buys: nothing was sent")
            return None
        offered, ask, quantity, contract = min(offers, key=lambda offer: offer[0])
        self.heading(f"{contract.localSymbol}: BUY {quantity} at {ask}, {offered:g} offered")
        entry, stop, target = await self.far_levels(contract, stock)
        trades = self.conditional(contract, stock, True, entry, stop, target, quantity, limit=ask)
        for _ in range(150):
            if trades[0].isDone() or trades[0].orderStatus.filled:
                break
            await self.sleep(0.2)
        filled = trades[0].orderStatus.filled
        self.told("the buy", trades[0])
        self.told("the child", trades[1])
        self.refuse_rejected(trades)
        if not 0 < filled < quantity:
            self.out("- it did NOT fill in part: try again, or another --symbol")
            await self.cancel(trades[0])
            return None
        return trades

    async def partial(self):
        found = await self.partly_filled()
        if found is None:
            return
        parent, child = found
        stock = await self.underlying()
        self.heading("Cancelling the rest of a partly filled entry")
        await self.cancel(parent)
        await self.sleep(5)
        self.told("the buy", parent)
        self.told("the child", child)
        left = await self.still_live(parent.order.orderId)
        self.out(f"- still live at IB: {left or 'none'}")
        for trade in self.resting(parent.order.orderId):
            self.shown(trade)
            await self.check_it_fires(trade, stock)

    async def check_it_fires(self, child: Trade, stock: Contract):
        """Whether a child left by its entry still works, or is only shown as
        live: its stop is moved to where the underlying already is."""
        self.heading("Moving the child's stop to a price already met")
        self.told("the child, before", child)
        spot = await self.price(stock)
        order = protective.duplicate(child.order)
        order.transmit = True
        # A call's: the stop is the condition under
        stop = next(c for c in order.conditions if not c.isMore)
        stop.price = priced(stock, spot * (1 + FAR))
        parent_id = child.order.parentId
        trade = self.place(child.contract, order)
        fired = await self.settle(trade, 60)
        self.told("it FIRED: the child works" if fired else "it did NOT fire in 60 s", trade)
        if not fired:
            await self.reconnect()
            for left in self.resting(parent_id):
                self.shown(left)
                await self.send_in_its_place(left)

    async def send_in_its_place(self, child: Trade):
        """The remedy for a child that doesn't fire: cancel it, and send the
        same sell with no parent."""
        self.heading("Cancelling it and sending the same sell on its own")
        old = child.order
        await self.cancel(child)
        if not child.isDone():
            return
        order = MarketOrder(old.action, old.totalQuantity, tif="GTC", **protective.identity_of(old))
        trade = self.place(child.contract, order)
        fired = await self.settle(trade, 60)
        self.told("the new sell FIRED" if fired else "the new sell did NOT fire in 60 s", trade)
        await self.cancel(trade)

    async def modify(self):
        stock = await self.underlying()
        contract = await self.option("C")
        _, stop, target = await self.far_levels(contract, stock)
        self.heading(f"{contract.localSymbol}: a buy that fills whole, its child far from the price")
        child = self.exit_order(contract, stock, stop, target, 1)
        parent, child_trade = self.bracket(contract, MarketOrder("BUY", 1), [("exit", child)])
        if not await self.settle(parent, 30):
            raise Stop("The buy didn't fill")
        await self.sleep(5)
        self.refuse_rejected([child_trade])
        await self.check_it_fires(child_trade, stock)

    async def expire(self):
        stock = await self.underlying()
        future = await self.contracts.future(f"{self.root}1!")
        option = await self.option("C")
        self.heading("Leaving entries to expire")
        entry, stop, target = await self.far_levels(option, stock)
        sent = {"conditional option": self.conditional(option, stock, True, entry, stop, target)}
        for name, contract, tick in (("shares", stock, None), ("future", future.contract, future.min_tick)):
            price = await self.price(contract)
            order = LimitOrder("BUY", 1, priced(contract, price * (1 - FAR), tick))
            legs = self.share_legs(
                1, priced(contract, price * (1 - 2 * FAR), tick), priced(contract, price * (1 + FAR), tick)
            )
            sent[name] = self.bracket(contract, order, legs)
        found = await self.partly_filled()
        if found is not None:
            sent["partly filled option"] = found
        await self.sleep(5)
        for trades in sent.values():
            self.refuse_rejected(trades)
        seen: dict[int, str] = {}
        last = self.now().astimezone(ET).replace(hour=17, minute=15, second=0)
        self.out(f"- watching until {last:%H:%M} ET; Ctrl+C cancels them")
        while self.now() < last and not all(trades[0].isDone() for trades in sent.values()):
            for name, trades in sent.items():
                for trade in trades:
                    if seen.get(trade.order.orderId) != trade.orderStatus.status:
                        seen[trade.order.orderId] = trade.orderStatus.status
                        self.out(f"- {self._clock()} {name}, {role_of(trade.order)}:"
                                 f" {trade.orderStatus.status}")  # fmt: skip
            await self.sleep(1)
        await self.sleep(30)
        for name, trades in sent.items():
            self.heading(f"{name}, at the end")
            for trade in trades:
                self.told(role_of(trade.order), trade)
        self.heading("What IB still has of each, after the close")
        parents = {name: trades[0].order.orderId for name, trades in sent.items()}
        for name, parent_id in parents.items():
            self.out(f"- {name}: {await self.still_live(parent_id) or 'nothing'}")
            for trade in self.resting(parent_id):
                self.shown(trade)

    # --- The end --------------------------------------------------------------

    async def flatten(self):
        """Cancel this probe's orders and sell what this run still holds."""
        for trade in self.open_trades():
            await self.cancel(trade)
        if self.open_trades():
            return  # one still live could fill beside the sale
        await self.sleep(1)  # executions can arrive after the status
        stock = await self.contracts.underlying(self.symbol)
        options_open = await self.contracts.in_regular_hours(stock, self.now())
        for con_id, held in self.net().items():
            contract = self.traded[con_id]
            if held < 0:
                self.out(f"!!! {contract.localSymbol}: {held:g}, not buying it back by itself")
                continue
            if contract.secType != "FUT" and not options_open:
                continue  # a market order would rest until the next session
            order = MarketOrder("SELL", held, tif="DAY")
            order.orderRef = self.ref("close")
            trade = self.place(contract, order)
            await self.settle(trade, 30)
            self.told(f"selling what is left, {held:g} {contract.localSymbol}", trade)
            await self.cancel(trade)

    async def end(self):
        """Clean up on what IB says, not on what was last heard of it."""
        self.heading("Cleaning up")
        try:
            # The connection may be down, and an error leaves a live order
            # marked Cancelled here
            await self.reconnect()
            await self.flatten()
            await self.sleep(2)
            await self.reconnect()
        except (OSError, TimeoutError) as error:
            self.out(f"!!! COULD NOT CHECK ({error!r}): look in TWS for probe75 orders and holdings")
            return
        live, held = self.open_trades(), self.net()
        for con_id in list(self.tickers):
            self.ib.cancelMktData(self.tickers.pop(con_id))
        if not live and not held:
            self.out("- nothing left: no order resting and nothing held")
        for trade in live:
            self.out(f"!!! STILL LIVE: cancel order {trade.order.orderId} of {trade.contract.localSymbol} in TWS")
        for con_id, quantity in held.items():
            self.out(f"!!! STILL HELD: {quantity:+g} {self.traded[con_id].localSymbol}: sell it in TWS")

    async def run(self, phase: str):
        try:
            await self.check_paper()
        except Stop as stop:
            self.out(f"\nStopped: {stop}")
            return
        try:
            await getattr(self, phase)()
        except Stop as stop:
            self.out(f"\nStopped: {stop}")
        finally:
            await self.end()


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=PHASES)
    parser.add_argument("--symbol", default="SPY")
    parser.add_argument("--root", default="NNQ")
    parser.add_argument("--port", type=int, default=7497)
    args = parser.parse_args()
    if args.phase == "expire" and datetime.now(ET).time() < time(12):
        parser.error("expire waits for the close: run it in the afternoon (ET)")

    results = HERE / "results"
    results.mkdir(exist_ok=True)
    kept = results / f"{datetime.now(ET):%Y%m%d-%H%M%S}-{args.phase}.txt"
    with kept.open("w") as file:

        def out(text: str):
            print(text, flush=True)
            print(text, file=file, flush=True)

        ib = make_ib()
        await ib.connectAsync("127.0.0.1", args.port, clientId=CLIENT_ID, timeout=10)
        try:
            await Probe(ib, args.port, args.symbol, args.root, out).run(args.phase)
        finally:
            ib.disconnect()
    print(f"\nKept in {kept}")


if __name__ == "__main__":
    asyncio.run(main())
