"""Opening positions from the app (spec 25, ADR 0006): every order goes through
`Orders`, which applies the rules of the spec whatever the page sends.

An Open is planned (`Plan`: what would be sent, priced and sized) and then,
if it's confirmed, placed as a Bracket. The rules that don't depend on the
instrument (the account, the Daily Loss Limit, the Budget, one order at a
time) and the Bracket itself are shared, so the options' Open (ticket 04)
only plans its own contract and price."""

import asyncio
import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from ib_async import IB, Contract, LimitOrder, MarketOrder, Order, StopOrder, Trade
from pydantic import BaseModel

from . import answers
from .account import AccountStream
from .answers import NoAnswer, answered
from .config import Config
from .contracts import INDICES, Contracts

Side = Literal["long", "short"]

# What IB's status of the parent says of the order sent: taken, or turned down
ACCEPTED = frozenset({"Submitted", "PreSubmitted", "Filled"})
REJECTED = frozenset({"Cancelled", "ApiCancelled", "Inactive"})


class Refused(Exception):
    """An order the rules refuse, in the words the page shows (a 409)."""


class OpenRequest(BaseModel):
    """An Open of shares as the page asks it: the quantity, if none, the
    Budget's."""

    symbol: str
    side: Side
    quantity: int | None = None


@dataclass(frozen=True)
class Plan:
    """What an Open would send."""

    contract: Contract
    symbol: str
    side: Side
    order_type: str
    entry: float
    quantity: int
    stop_loss: float | None
    take_profit: float | None

    @property
    def action(self) -> str:
        return "BUY" if self.side == "long" else "SELL"

    def told(self, mode: str) -> dict:
        return {
            "symbol": self.symbol,
            "side": self.side,
            "mode": mode,
            "order_type": self.order_type,
            "entry": self.entry,
            "quantity": self.quantity,
            "cost": round(self.quantity * self.entry, 2),
            "stop_loss": self.stop_loss,
            "take_profit": self.take_profit,
        }


def legs_prices(side: Side, entry: float, config: Config) -> tuple[float | None, float | None]:
    """The stop loss and the take profit prices of an Open at entry, the
    percentages of the settings away from it (stop under a long's, over a
    short's); None for each one unset."""
    sign = 1 if side == "long" else -1

    def price(percent: float | None, direction: int) -> float | None:
        if not percent:
            return None
        return round(entry * (1 + direction * sign * percent / 100), 2)

    return price(config.order_sl_percent, -1), price(config.order_tp_percent, 1)


def bracket(ib: IB, plan: Plan) -> list[Order]:
    """The Open and its stop loss and take profit (the ones the plan has) as
    orders: the legs hang from the first, and only the last transmits, so IB
    activates the Bracket at once."""
    if plan.order_type == "MKT":
        parent: Order = MarketOrder(plan.action, plan.quantity)
    else:
        parent = LimitOrder(plan.action, plan.quantity, plan.entry)
    protective = "SELL" if plan.action == "BUY" else "BUY"
    legs: list[Order] = [parent]
    if plan.stop_loss is not None:
        legs.append(StopOrder(protective, plan.quantity, plan.stop_loss))
    if plan.take_profit is not None:
        legs.append(LimitOrder(protective, plan.quantity, plan.take_profit))
    parent.orderId = ib.client.getReqId()
    for leg in legs:
        leg.tif = "GTC"
        leg.transmit = False
        if leg is not parent:
            leg.orderId = ib.client.getReqId()
            leg.parentId = parent.orderId
    legs[-1].transmit = True
    return legs


class Orders:
    """The Opens: previewed (nothing sent) or placed. `config` is the
    effective settings, read at each order."""

    def __init__(
        self,
        ib: IB,
        contracts: Contracts,
        account: AccountStream,
        config: Callable[[], Config],
    ):
        self.ib = ib
        self.contracts = contracts
        self.account = account
        self.config = config
        self._sending = False

    async def preview(self, request: OpenRequest) -> dict:
        """What the Open would send, or why it's refused; sends nothing."""
        message = self._account()
        return (await self._plan(request, message)).told(message["mode"])

    async def place(self, request: OpenRequest) -> dict:
        """Place the Open with its Bracket and return once IB has taken the
        parent. One at a time: another meanwhile is refused."""
        if self._sending:
            raise Refused("Another order is being sent: wait for IB to answer")
        self._sending = True
        try:
            message = self._account()
            plan = await self._plan(request, message)
            trades = [
                self.ib.placeOrder(plan.contract, order) for order in bracket(self.ib, plan)
            ]
            await self._accepted(trades[0])
            return plan.told(message["mode"]) | {"order_id": trades[0].order.orderId}
        finally:
            self._sending = False

    def _account(self) -> dict:
        """The account as last heard; a ConnectionError (a 503) with none, or
        with IB down: what it says then is stale."""
        message = self.account.last()
        if message is None or not message.get("available"):
            raise ConnectionError("no account data yet")
        if message["stale"]:
            raise ConnectionError("IB is disconnected")
        return message

    async def _plan(self, request: OpenRequest, message: dict) -> Plan:
        """The rules of an Open of shares, in order, and the plan they leave."""
        config = self.config()
        symbol = request.symbol.strip().upper()
        if symbol in INDICES:
            raise Refused(f"{symbol} is an index: it has no shares to open")
        contract = await self.contracts.underlying(symbol)
        self._daily_loss(config, message)
        self._opposite(symbol, request.side, message)
        if request.quantity is not None and request.quantity <= 0:
            raise Refused(f"Quantity must be positive (got {request.quantity})")
        budget = None if request.quantity is not None else self._budget(config, message)
        entry = await self._entry(contract, request.side)
        quantity = request.quantity
        if quantity is None:
            quantity = math.floor(budget / entry)
            if quantity <= 0:
                raise Refused(
                    f"Budget ${budget:,.2f} can't afford one share of {symbol} at ${entry:,.2f}"
                )
        stop_loss, take_profit = legs_prices(request.side, entry, config)
        return Plan(
            contract, symbol, request.side, config.order_type, entry, quantity,
            stop_loss, take_profit,
        )  # fmt: skip

    @staticmethod
    def _daily_loss(config: Config, message: dict):
        """Refuse while the Daily Loss Limit isn't set, can't be checked
        (net liquidation unknown or not positive) or is reached by the day's
        P&L, which IB gives for the whole account, other applications'
        orders included. IB sends none with the market closed and no holding:
        that's no loss."""
        if not config.daily_loss_percent:
            raise Refused("Daily Loss Limit is not set: set it in Settings, Trading")
        net_liquidation = message["net_liquidation"]
        if net_liquidation is None or net_liquidation <= 0:
            why = "unknown" if net_liquidation is None else f"{net_liquidation:,.2f}"
            raise Refused(f"Daily Loss Limit can't be checked: net liquidation is {why}")
        limit = round(net_liquidation * config.daily_loss_percent / 100, 2)
        pnl = message["daily_pnl"] or 0.0
        if pnl <= -limit:
            raise Refused(f"Daily Loss Limit reached (day P&L {pnl:.2f} of {-limit:.2f})")

    @staticmethod
    def _opposite(symbol: str, side: Side, message: dict):
        """Refuse an Open against a holding of the other way: it would reduce
        or flip it, which is a Close."""
        held = sum(
            row["qty"]
            for row in message["positions"]
            if row["sec_type"] == "STK" and row["symbol"] == symbol
        )
        if held and (held > 0) != (side == "long"):
            raise Refused(
                f"{symbol}: already {'long' if held > 0 else 'short'} {abs(held):,.0f}; "
                f"close it before opening {side}"
            )

    @staticmethod
    def _budget(config: Config, message: dict) -> float:
        """What an Open sized by the Budget may spend: its percent of the cash."""
        if not config.order_budget_percent:
            raise Refused("Budget is not set: type a quantity or set it in Settings, Trading")
        cash = message["cash"]
        if cash is None:
            raise Refused("Account cash is unknown: no Budget to size the order")
        if cash <= 0:
            raise Refused(f"Account cash is {cash:,.2f}: no Budget to size the order")
        return round(cash * config.order_budget_percent / 100, 2)

    async def _entry(self, contract: Contract, side: Side) -> float:
        """The price of the entry: the ask for a long, the bid for a short, the
        last if the side has none."""
        [ticker] = await answered(
            self.ib.reqTickersAsync(contract), f"the price of {contract.symbol}"
        )
        side_price = ticker.ask if side == "long" else ticker.bid
        for price in (side_price, ticker.last):
            if price is not None and not math.isnan(price) and price > 0:
                return price
        raise Refused(f"No price available for {contract.symbol}; order not sent")

    @staticmethod
    async def _accepted(parent: Trade):
        """Wait for IB to take or turn down the parent: a Refused with its
        status if it turns it down. With no answer the order may be live, so
        the error says to look."""
        def settled() -> bool:
            return parent.orderStatus.status in ACCEPTED | REJECTED

        if not settled():
            heard = asyncio.get_running_loop().create_future()

            def on_status(_):
                if settled() and not heard.done():
                    heard.set_result(None)

            parent.statusEvent += on_status
            try:
                await answered(heard, "the order")
            except NoAnswer:
                raise ConnectionError(
                    f"IB didn't confirm the order in {answers.ANSWER_SECONDS:g} s: "
                    "check Orders before sending it again"
                ) from None
            finally:
                parent.statusEvent -= on_status
        status = parent.orderStatus.status
        if status in REJECTED:
            raise Refused(f"IB did not accept the order ({status})")
