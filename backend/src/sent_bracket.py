"""The Bracket of an Open from when it's sent until IB takes its entry (spec
25, ADR 0006).

Only its last order transmits, so when IB turns down one of them before that,
it keeps the others in TWS untransmitted: the entry never gets a status, the
API doesn't list them, and a click on their Transmit buttons would buy with a
leg missing. So every order is watched, not just the entry, and one turned
down withdraws the Bracket."""

import asyncio
import logging
from collections.abc import Callable

from ib_async import IB, Contract, Order, Trade

from . import answers
from .closing import CANCEL_TIMEOUT_SECONDS
from .protective import kind_of, send
from .refused import Refused, RefusedButSent, Unconfirmed
from .rejections import CANCELLED, WARNING_CODES

log = logging.getLogger(__name__)

# What IB's status of an order sent says: taken, or turned down
ACCEPTED = frozenset({"Submitted", "PreSubmitted", "Filled"})
REJECTED = frozenset({"Cancelled", "ApiCancelled", "Inactive"})

# How long IB has to answer the cancels of a Bracket whose entry it never gave
# a status: it may say nothing of orders it holds untransmitted (a guess)
UNTRANSMITTED_SECONDS = 1.0
# The errors that answer a cancel: the order is gone (cancelled, or IB has no
# such order), or isn't in a state to be cancelled, so it may have filled
GONE = frozenset({CANCELLED, 135, 10147})
NOT_CANCELLED = frozenset({161, 10148})

NAMES = {
    "stop": "stop loss",
    "trail": "trailing stop",
    "underlying_stop": "underlying stop",
    "take_profit": "take profit",
}


def _names(legs: list[Trade]) -> str:
    return " and ".join(NAMES.get(kind_of(leg.order), "protective order") for leg in legs)


class SentBracket:
    """Sends the orders of an Open, the entry first, and follows them. A
    context: it listens to IB until it's left."""

    def __init__(self, ib: IB, contract: Contract, orders: list[Order]):
        self.ib = ib
        self.contract = contract
        self.orders = orders
        self.trades: list[Trade] = []
        self._legs = {order.orderId for order in orders[1:]}
        # IB's text for each order it turned down, by id, the first one first
        self._reasons: dict[int, str] = {}
        # The status each had when the Bracket was withdrawn: cancelling
        # writes over them. Empty until then
        self._statuses: dict[int, str] = {}
        # The orders IB has said are gone since the Bracket was withdrawn
        self._gone: set[int] = set()
        self._changed = asyncio.Event()

    def __enter__(self) -> "SentBracket":
        self.ib.errorEvent += self._on_error
        return self

    def __exit__(self, *_):
        self.ib.errorEvent -= self._on_error
        for trade in self.trades:
            trade.statusEvent -= self._on_status

    def send(self) -> Trade:
        """Send every order; the entry's trade."""
        for order in self.orders:
            trade = send(self.ib, self.contract, order)
            trade.statusEvent += self._on_status
            self.trades.append(trade)
        return self.trades[0]

    def rejects(self, order_id: int, code: int) -> bool:
        """Whether an error turns down an order of this Bracket, which is then
        told by the Open's refusal. The entry's only does with its status: IB
        can hold an entry with an error and still work it (404, shares to
        borrow being located)."""
        if code in WARNING_CODES:
            return False
        if order_id in self._legs:
            return True
        entry = self.trades[0] if self.trades else None
        return (
            entry is not None
            and entry.order.orderId == order_id
            and entry.orderStatus.status in REJECTED
        )

    async def accepted(self):
        """Wait for IB to take the entry. If it turns down any order first, a
        Refused with its reason, the Bracket withdrawn; a RefusedButSent if the
        entry filled or may still. With no answer the order may be live, so
        the error says to look."""
        entry = self.trades[0]
        if not await self._until(
            lambda: bool(self._down()) or entry.orderStatus.status in ACCEPTED,
            answers.ANSWER_SECONDS,
        ):
            raise Unconfirmed(
                f"IB didn't confirm the order in {answers.ANSWER_SECONDS:g} s: "
                "check Orders before sending it again"
            )
        if not (down := self._down()):
            return
        first = next(
            (t for i in self._reasons for t in down if t.order.orderId == i), down[0]
        )
        outcome, sent = await self._withdraw(down)
        message = self._reason(first) + (outcome or self._nothing_opened(first))
        log.warning("%s", message)
        raise (RefusedButSent if sent else Refused)(message)

    def _down(self) -> list[Trade]:
        """The orders IB has turned down."""
        return [
            t
            for t in self.trades
            if t.order.orderId in self._reasons or t.orderStatus.status in REJECTED
        ]

    def _reason(self, first: Trade) -> str:
        """The order IB turned down first, and why: read once the Bracket is
        withdrawn, since the text can come after the status."""
        order_id = first.order.orderId
        what = (
            "IB did not accept the order"
            if first is self.trades[0]
            else f"IB rejected the {_names([first])} of {self.contract.symbol}"
        )
        text = self._reasons.get(order_id, "").strip().rstrip(".")
        return f"{what}: {text}" if text else f"{what} ({self._statuses[order_id]})"

    def _nothing_opened(self, first: Trade) -> str:
        if first is self.trades[0]:
            return ""  # goes without saying
        return ". Nothing was opened: the rest of the order was cancelled"

    async def _withdraw(self, down: list[Trade]) -> tuple[str, bool]:
        """Cancel every order of the Bracket, those turned down too (TWS keeps
        their rows). The entry goes first: the legs are only cancelled once it
        can't fill, and stay if it has. Returns what went otherwise, to add to
        the reason ('' with nothing opened and IB's confirmation), and whether
        the entry filled or may still."""
        entry, *legs = self.trades
        self._statuses = {t.order.orderId: t.orderStatus.status for t in self.trades}
        self._gone.clear()
        if self._filled():
            return self._open(down), True
        live = entry.orderStatus.status in ACCEPTED
        seconds = CANCEL_TIMEOUT_SECONDS if live else UNTRANSMITTED_SECONDS
        gone = await self._cancel([entry], seconds)
        if self._filled():
            return self._open(down), True
        if live and not gone:
            return (
                ". IB did not confirm cancelling the entry, which may still fill without "
                f"its {_names(down)}: cancel it in Orders",
                True,
            )
        gone = await self._cancel(legs, seconds) and gone
        if self._filled():
            return self._open(down), True
        if not gone:
            return (
                ". Nothing was opened, but IB did not confirm cancelling the orders: if TWS "
                "still shows them with a Transmit button, discard them there",
                False,
            )
        return "", False

    def _filled(self) -> float:
        status = self.trades[0].orderStatus
        return status.filled or (
            self.trades[0].order.totalQuantity if status.status == "Filled" else 0
        )

    def _open(self, down: list[Trade]) -> str:
        """The entry filled, all or part of it: what the position is left with."""
        entry, *legs = self.trades
        missing = [leg for leg in legs if leg in down or leg.isDone()]
        left = [leg for leg in legs if leg not in missing]
        rest = "" if entry.isDone() else ", the rest still working"
        text = (
            f". The entry filled meanwhile ({self._filled():g} of "
            f"{entry.order.totalQuantity:g}{rest}): the position is OPEN"
        )
        if missing:
            text += f" without its {_names(missing)}"
        if left:
            text += f"; its {_names(left)} {'stay' if len(left) > 1 else 'stays'}"
        return text

    async def _cancel(self, trades: list[Trade], seconds: float) -> bool:
        """Cancel the orders (IB may have cancelled the legs with the entry);
        whether IB said in time that they're gone. It, not the trade's status:
        ib_async marks an untransmitted order as cancelled by itself."""
        ids = {t.order.orderId for t in trades} - self._gone
        for trade in trades:
            if trade.order.orderId in ids:
                self.ib.cancelOrder(trade.order)
        self._gone -= ids
        await self._until(lambda: ids <= self._gone or bool(self._filled()), seconds)
        return ids <= self._gone

    def _on_error(self, req_id: int, code: int, text: str, _contract=None):
        if not self.rejects(req_id, code):
            return
        if code in GONE:
            self._gone.add(req_id)
        elif code in NOT_CANCELLED:
            self._gone.discard(req_id)
        if not (self._statuses and code in GONE | NOT_CANCELLED):
            self._reasons.setdefault(req_id, text)
        self._changed.set()

    def _on_status(self, trade: Trade):
        if trade.isDone():
            self._gone.add(trade.order.orderId)
        self._changed.set()

    async def _until(self, condition: Callable[[], bool], seconds: float) -> bool:
        """Wait until condition() holds, looking each time IB says something
        of the orders; False after `seconds`."""
        try:
            async with asyncio.timeout(seconds):
                while not condition():
                    self._changed.clear()
                    await self._changed.wait()
        except TimeoutError:
            return False
        return True
