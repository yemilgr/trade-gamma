"""The waiting entries (spec 75, ADR 0036) whose plan is spoiled, cancelled
with no page open: the price reached their stop or their target first, the
Daily Loss Limit is reached, or the Trading Brake stops the Opens (spec 80). One that has partly filled is left, as cancelling
it could take its stop with it. Nothing is kept: what waits, and at what
levels, is read from the orders at IB each time."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal

from ib_async import IB, Contract, Ticker, Trade

from .config import Config
from .level1 import line_key
from .orders import daily_loss_reached
from .protective import underlying_stop_of, waiting_entries
from .refused import Refused
from .spot import live_price
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)

# How often the orders are looked at. A value no other stream sleeps: the
# tests' clock tells a poll from a wait by it
CHECK_SECONDS = 0.22
# IB's answers to a cancel of an order that is no longer there to cancel,
# having filled first: no error. Guesses until checked with TWS (ADR 0006)
NOTHING_TO_CANCEL = frozenset({161, 10147, 10148})
# Not yet taken by IB: the Open that sends it is still answering for it
UNSENT = frozenset({"PendingSubmit", "ApiPending"})
CANCELLED_STATUSES = frozenset({"Cancelled", "ApiCancelled"})

Key = tuple[int, int]  # an order's client and id


@dataclass(frozen=True)
class Level:
    """A price of the underlying that spoils a waiting entry, reached from
    above (`under`) or from below."""

    reason: Literal["stop", "target"]
    price: float
    under: bool

    def reached(self, price: float) -> bool:
        return price <= self.price if self.under else price >= self.price


def levels_of(entry: Trade, legs: list[Trade]) -> list[Level]:
    """The stop and the target of a waiting entry, as its legs have them now:
    an option's are the two conditions of its underlying stop."""
    levels = []
    if entry.contract.secType == "OPT":
        for leg in legs:
            stop = underlying_stop_of(leg.order, entry.contract.right)
            if stop is None or stop["price"] is None:
                continue
            # The stop is reached over the price for a put, under it for a call
            levels.append(Level("stop", stop["price"], not stop["above"]))
            if "target" in stop:
                levels.append(Level("target", stop["target"], stop["above"]))
        return levels
    long = entry.order.action == "BUY"
    for leg in legs:
        if leg.order.orderType in ("STP", "STP LMT"):
            levels.append(Level("stop", leg.order.auxPrice, long))
        elif leg.order.orderType == "LMT":
            levels.append(Level("target", leg.order.lmtPrice, not long))
    return levels


def judged_price(contract: Contract, ticker: Ticker) -> float | None:
    """The price now an entry is judged by. A line's first tick can be the last
    of another session, so but for an index, which has no quote, there is none
    until it is quoted."""
    if contract.secType != "IND" and not (ticker.bid > 0 and ticker.ask > 0):
        return None
    return live_price(ticker)


class EntryWatch:
    def __init__(
        self,
        ib: IB,
        client_id: Callable[[], int],
        subscriptions: Subscriptions,
        underlying: Callable[[str], Awaitable[Contract]],
        account,
        config: Callable[[], Config],
        notify: Callable[[dict], None],
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        brake: Callable[[], tuple[str, str] | None] = lambda: None,
    ):
        self.ib = ib
        self.client_id = client_id
        self.subscriptions = subscriptions
        self.underlying = underlying
        self.account = account
        self.config = config
        self.notify = notify
        self.sleep = sleep
        # Why the Trading Brake cancels what waits, None while it doesn't
        self.brake = brake
        # The line of each underlying with an entry waiting, by its key, and
        # the key each entry's price is on
        self._lines: dict[str, tuple[Contract, Ticker]] = {}
        self._keys: dict[Key, str] = {}
        # The cancels asked for and not yet answered, with why
        self._cancelling: dict[Key, tuple[Trade, str, str]] = {}
        # Every order this has asked IB to cancel, whose answer is no error
        self._asked: set[int] = set()
        self._loop: asyncio.Task | None = None

    def start(self):
        self.account.listeners.add(self._on_account)
        self._loop = asyncio.create_task(self._run())

    async def stop(self):
        self.account.listeners.discard(self._on_account)
        if self._loop:
            self._loop.cancel()
            await asyncio.gather(self._loop, return_exceptions=True)
        for key in list(self._lines):
            self._release(key)

    def holds_rejection(self, order_id: int, code: int) -> bool:
        """Whether IB's error is its answer to a cancel of an entry that had
        filled by then. That cancel was none, though ib_async marks the order
        Cancelled by it: it isn't told, and one still waiting is asked again."""
        if code not in NOTHING_TO_CANCEL or order_id not in self._asked:
            return False
        for key in [k for k in self._cancelling if k[1] == order_id]:
            log.warning("IB refused to cancel entry %s (%s)", order_id, code)
            del self._cancelling[key]
        return True

    async def _run(self):
        while True:
            await self.sleep(CHECK_SECONDS)
            try:
                await self._check()
            except Exception:
                log.exception("The waiting entries were not checked")

    # --- What waits -------------------------------------------------------------

    def _connected(self) -> bool:
        return self.ib.isConnected() and getattr(self.ib, "upstream_available", True)

    def _waiting(self) -> list[Trade]:
        """The app's entries waiting at IB with nothing filled, of the
        connected account."""
        return [
            trade
            for trade in waiting_entries(self.ib)
            if trade.order.clientId == self.client_id()
            and trade.orderStatus.status not in UNSENT
            and not trade.orderStatus.filled
            and not trade.fills
        ]

    def _legs(self, entry: Trade) -> list[Trade]:
        return [
            t
            for t in self.ib.openTrades()
            if t.order.parentId == entry.order.orderId
            and t.order.clientId == entry.order.clientId
        ]

    async def _check(self):
        self._answer_cancels()
        if not self._connected():
            # A cancel IB never answered is asked for again once it's back
            self._cancelling.clear()
            return
        await self._follow()
        self._on_account(self.account.last())
        self._heed_brake()
        self._judge_prices()

    async def _follow(self):
        """Hold the line of each underlying with an entry waiting, and no
        other."""
        keys: dict[Key, str] = {}
        for entry in self._waiting():
            contract = entry.contract
            if contract.secType == "OPT":
                try:
                    contract = await self.underlying(contract.symbol)
                except (LookupError, ConnectionError, Refused) as error:
                    log.warning("No underlying of %s to watch: %s", contract.symbol, error)
                    continue
            key = line_key(contract)
            keys[entry.order.clientId, entry.order.orderId] = key
            if key not in self._lines:
                ticker = self.subscriptions.hold_level_1(contract)
                ticker.updateEvent += self._on_price
                self._lines[key] = (contract, ticker)
        self._keys = keys
        for key in set(self._lines) - set(keys.values()):
            self._release(key)
        # After a reconnection the lines have new tickers
        for key, (contract, ticker) in list(self._lines.items()):
            current = self.subscriptions.lines.ticker(key)
            if current is not None and current is not ticker:
                ticker.updateEvent -= self._on_price
                current.updateEvent += self._on_price
                self._lines[key] = (contract, current)

    def _release(self, key: str):
        contract, ticker = self._lines.pop(key)
        ticker.updateEvent -= self._on_price
        self.subscriptions.release_level_1(contract)

    # --- What spoils them -------------------------------------------------------

    def _on_price(self, _ticker: Ticker):
        if self._connected():
            self._judge_prices()

    def _judge_prices(self):
        for entry in self._waiting():
            key = self._keys.get((entry.order.clientId, entry.order.orderId))
            line = self._lines.get(key) if key else None
            price = line and judged_price(*line)
            if price is None:
                continue
            for level in levels_of(entry, self._legs(entry)):
                if level.reached(price):
                    self._cancel(
                        entry,
                        level.reason,
                        f"reached its {level.reason} at {level.price:,.2f} before the entry",
                    )
                    break

    def _on_account(self, message: dict | None):
        if not message or not message.get("available") or message.get("stale"):
            return
        if not self._connected() or daily_loss_reached(self.config(), message) is None:
            return
        for entry in self._waiting():
            self._cancel(entry, "daily_loss", "the Daily Loss Limit is reached")

    def _heed_brake(self):
        if (stopped := self.brake()) is None:
            return
        for entry in self._waiting():
            self._cancel(entry, *stopped)

    # --- Cancelling -------------------------------------------------------------

    def _cancel(self, entry: Trade, reason: str, why: str):
        key = (entry.order.clientId, entry.order.orderId)
        if key in self._cancelling:
            return
        contract = entry.contract
        name = contract.symbol
        if contract.secType == "OPT":
            name += f" {contract.strike:g} {contract.right[:1]}"
        elif contract.secType == "FUT":
            name = contract.localSymbol or name
        side = "buy" if entry.order.action == "BUY" else "sell"
        text = (
            f"Cancelled the waiting entry to {side} {entry.order.totalQuantity:,.0f} {name}: {why}"
        )
        self._cancelling[key] = (entry, reason, text)
        self._asked.add(entry.order.orderId)
        log.info(text)
        self.ib.cancelOrder(entry.order)

    def _answer_cancels(self):
        """Tell the pages of each cancel IB has made; one that filled first was
        no cancel."""
        for key, (entry, reason, text) in list(self._cancelling.items()):
            status = entry.orderStatus.status
            if status in CANCELLED_STATUSES:
                self.notify(
                    {
                        "type": "entry_cancelled",
                        "order_id": entry.order.orderId,
                        "symbol": entry.contract.symbol,
                        "reason": reason,
                        "text": text,
                    }
                )
            elif not entry.isDone():
                continue
            del self._cancelling[key]
