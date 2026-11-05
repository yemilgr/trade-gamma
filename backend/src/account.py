"""The brokerage account: its number, balances and P&L of the day, read from
IB and kept in memory only (docs/adr/0003)."""

import asyncio
import logging
import math
from collections.abc import Callable
from datetime import datetime

from ib_async import IB, PnL

from .answers import answered
from .streams import Listener

log = logging.getLogger(__name__)

# The most often a client is sent the account: IB streams a value at a time
SEND_EVERY_SECONDS = 1.0

# IB's ledger tags for the balances: TWS's, and Gateway's, which prefixes them
# with $LEDGER-. The ledger's are in the account's base currency (BASE); buying
# power isn't a ledger value, and comes in dollars
NET_LIQUIDATION_TAGS = ("NetLiquidationByCurrency", "$LEDGER-NetLiquidationByCurrency")
CASH_BALANCE_TAGS = ("CashBalance", "$LEDGER-CashBalance")
BUYING_POWER_TAGS = ("BuyingPower",)


def _number(value: str | float | None) -> float | None:
    """value as a number; None if there's none, or IB's NaN for one it hasn't sent."""
    if value is None:
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if math.isfinite(number) else None


class AccountStream:
    """The account's header, sent to every listener as an account message on
    each change."""

    def __init__(self, ib: IB, now: Callable, sleep: Callable):
        self.ib = ib
        self.now = now
        self.sleep = sleep
        self.listeners: set[Listener] = set()
        self._account: str | None = None
        self._accounts = 0
        self._daily_pnl: float | None = None
        self._message: dict | None = None
        self._stale = False
        self._listening = False
        self._last_sent: datetime | None = None
        self._pending: asyncio.Task | None = None

    def last(self) -> dict | None:
        """The last account message; None while nothing is known."""
        return self._message

    def catch_up(self) -> list[dict]:
        """The messages that bring a new listener up to date."""
        return [self._message] if self._message else []

    def add(self, listener: Listener):
        self.listeners.add(listener)
        for message in self.catch_up():
            listener(message)

    def remove(self, listener: Listener):
        self.listeners.discard(listener)

    async def start(self):
        """Ask IB for the account, the first of those it manages. Also once
        IB is back: the connection that held the subscriptions ended, and
        the new one knows nothing of them."""
        if not self._listening:
            self._listening = True
            self.ib.accountValueEvent += self._on_value
            self.ib.pnlEvent += self._on_pnl
        self._stale = False
        await self._request()

    def stop(self):
        """Stop listening to IB and cancel the P&L."""
        self._listening = False
        self.ib.accountValueEvent -= self._on_value
        self.ib.pnlEvent -= self._on_pnl
        if self._pending:
            self._pending.cancel()
            self._pending = None
        if self._account and self.ib.isConnected():
            self.ib.cancelPnL(self._account)

    def interrupt(self):
        """IB dropped: what's known stays, marked stale. Nothing is
        cancelled: the connection that held the subscriptions is gone."""
        self._stale = True
        if self._message and self._message["available"]:
            self._send_state()

    async def _request(self):
        accounts = self.ib.managedAccounts()
        self._accounts = len(accounts)
        self._account = accounts[0] if accounts else None
        if self._account is None:
            self._give_up("IB has no account to read")
            return
        try:
            # IB can leave this unanswered, or refuse it (no permission)
            await answered(self.ib.reqAccountUpdatesAsync(self._account), "the account")
        except ConnectionError as error:
            self._give_up(str(error))
            return
        self.ib.reqPnL(self._account)
        self._warn_of_missing()
        self._send_state()

    def _give_up(self, reason: str):
        """The account can't be read: say so, to the page too."""
        log.warning("Account data unavailable: %s", reason)
        self._message = {"type": "account", "available": False, "stale": False, "account": None}
        self._send()

    def _warn_of_missing(self):
        """Say once what IB hasn't sent of the balances: it has sent all it
        will by the time it answers the request."""
        missing = [
            name
            for name, tags, currency in (
                ("NetLiquidation", NET_LIQUIDATION_TAGS, "BASE"),
                ("CashBalance", CASH_BALANCE_TAGS, "BASE"),
                ("BuyingPower", BUYING_POWER_TAGS, "USD"),
            )
            if self._balance(tags, currency) is None
        ]
        if missing:
            log.warning("IB didn't send %s of the account; shown as --", ", ".join(missing))

    def _send(self):
        self._last_sent = self.now()
        for listener in list(self.listeners):
            listener(self._message)

    def _balance(self, tags: tuple[str, ...], currency: str) -> float | None:
        """The account's value under the first of tags IB sent, in currency; None if it sent none."""
        values = [v for v in self.ib.accountValues(self._account) if v.value]
        for tag in tags:
            for value in values:
                if value.tag == tag and value.currency == currency:
                    return _number(value.value)
        return None

    def _on_value(self, _):
        self._changed()

    def _on_pnl(self, pnl: PnL):
        if pnl.account == self._account:
            self._daily_pnl = _number(pnl.dailyPnL)
            self._changed()

    def _changed(self):
        """Something of the account changed: send it, but not more often
        than every SEND_EVERY_SECONDS, the changes in between as one."""
        if self._pending:
            return
        wait = SEND_EVERY_SECONDS
        if self._last_sent is not None:
            wait -= (self.now() - self._last_sent).total_seconds()
        if wait <= 0:
            self._send_state()
        else:
            self._pending = asyncio.create_task(self._send_later(wait))

    async def _send_later(self, wait: float):
        await self.sleep(wait)
        self._pending = None
        self._send_state()

    def _send_state(self):
        net_liquidation = self._balance(NET_LIQUIDATION_TAGS, "BASE")
        daily_pnl = self._daily_pnl
        started = None if net_liquidation is None or daily_pnl is None else net_liquidation - daily_pnl
        self._message = {
            "type": "account",
            "available": True,
            "stale": self._stale,
            "account": self._account,
            "mode": "paper" if self._account and self._account.startswith("D") else "live",
            "accounts": self._accounts,
            "currency": "USD",
            "net_liquidation": net_liquidation,
            "cash": self._balance(CASH_BALANCE_TAGS, "BASE"),
            "buying_power": self._balance(BUYING_POWER_TAGS, "USD"),
            "daily_pnl": daily_pnl,
            "daily_pnl_pct": daily_pnl / started * 100 if started else None,
        }
        self._send()
