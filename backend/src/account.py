"""The brokerage account: its number, balances and P&L of the day, read from
IB and kept in memory only (docs/adr/0003)."""

import asyncio
import logging
import math
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

from ib_async import IB, Contract, Fill, PnL, PnLSingle, PortfolioItem, Trade

from .answers import _each_once, all_open_orders, answered
from .closing import modifiable, resizable
from .contracts import FutureInfo
from .futures import EXCHANGES, SUFFIX
from .models import ET, multiplier
from .protective import drawing_of, underlying_stop_of, waits_for
from .streams import Listener

log = logging.getLogger(__name__)

# The most often a client is sent the account: IB streams a value at a time
SEND_EVERY_SECONDS = 1.0
# The most often it is sent for what this client's own orders change (spec 52,
# ticket 05): IB reports them as they happen, a burst of statuses is one message
ORDER_SEND_EVERY_SECONDS = 0.2

# How often the open orders are asked for again: IB keeps the orders of other
# applications out of the events, so this is how they appear and go
ORDERS_POLL_SECONDS = 5.0

# How long before IB is asked again what a future is, when it didn't say
MONTH_RETRY_SECONDS = 60.0

# The statuses of an order still alive; any other (Cancelled, Filled…) is gone
LIVE_STATUSES = ("Submitted", "PreSubmitted", "PendingSubmit")

# What IB sends in a field it hasn't filled (ib_async's UNSET_DOUBLE)
UNSET = 1e307

# The order types that carry a limit price, and those with a stop (trigger) one
LIMIT_TYPES = ("LMT", "STP LMT", "LIT")
STOP_TYPES = ("STP", "STP LMT", "LIT", "MIT")
# A trailing stop's trigger is the one IB works out (trailStopPrice, which follows
# the market); its auxPrice is the distance it trails by, or trailingPercent is
TRAIL_TYPES = ("TRAIL", "TRAIL LIMIT")

# The security types whose symbol is a ticker the page can load
TICKER_TYPES = ("STK", "OPT")

# IB's ledger tags for the balances: TWS's, and Gateway's, which prefixes them
# with $LEDGER-. The ledger's are in the account's base currency (BASE); buying
# power isn't a ledger value, and comes in dollars
NET_LIQUIDATION_TAGS = ("NetLiquidationByCurrency", "$LEDGER-NetLiquidationByCurrency")
CASH_BALANCE_TAGS = ("CashBalance", "$LEDGER-CashBalance")
BUYING_POWER_TAGS = ("BuyingPower",)


def _stop_price(order) -> float | None:
    """The price an order triggers at: its stop's, or a trailing stop's current one."""
    if order.orderType in TRAIL_TYPES:
        return _number(order.trailStopPrice)
    return _number(order.auxPrice) if order.orderType in STOP_TYPES else None


def _number(value: str | float | None) -> float | None:
    """value as a number; None if there's none, or IB's NaN for one it hasn't sent."""
    if value is None:
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if math.isfinite(number) and abs(number) < UNSET else None


def _underlying_of(contract) -> str | None:
    """The ticker a click on a holding or an order loads: a stock's or an
    option's underlying; a future of CME Group in USD, its continuous future
    (ES1!, spec 71); None for any other."""
    if contract.secType in TICKER_TYPES:
        return contract.symbol
    exchange = contract.exchange or contract.primaryExchange
    if contract.secType == "FUT" and exchange in EXCHANGES and contract.currency == "USD":
        return f"{contract.symbol}{SUFFIX}"
    return None


def _contract_fields(contract) -> dict:
    """What names a holding or an order's instrument, for the page to show and
    to load: the underlying's ticker is None for what isn't one."""
    option = contract.secType == "OPT"
    return {
        "symbol": contract.symbol,
        "sec_type": contract.secType,
        "underlying": _underlying_of(contract),
        "expiry": contract.lastTradeDateOrContractMonth if option else None,
        "strike": _number(contract.strike) if option else None,
        "right": contract.right[:1] if option and contract.right else None,
    }


def _percent(amount: float | None, cost: float) -> float | None:
    """amount as a % of what the holding cost (its size, whichever side)."""
    return None if amount is None or not cost else amount / abs(cost) * 100


def _trade_summary(fills: list[Fill]) -> list[dict]:
    """Today's fills as a row per instrument: what was bought and sold, at
    what average price per share, the net and the P&L IB realized on them."""
    rows: dict[int, dict] = {}
    for fill in fills:
        contract, execution = fill.contract, fill.execution
        row = rows.setdefault(
            contract.conId,
            {
                **_contract_fields(contract),
                "id": contract.conId,
                "buys": 0.0,
                "sells": 0.0,
                "bought": 0.0,
                "sold": 0.0,
                "realized": None,
            },
        )
        side = "buys" if execution.side == "BOT" else "sells"
        value = "bought" if side == "buys" else "sold"
        row[side] += execution.shares
        row[value] += execution.shares * execution.price
        # A report with no execution id hasn't come yet
        report = fill.commissionReport
        realized = _number(report.realizedPNL) if report and report.execId else None
        if realized is not None:
            row["realized"] = (row["realized"] or 0.0) + realized
    summary = []
    for row in rows.values():
        bought, sold = row.pop("bought"), row.pop("sold")
        summary.append(
            {
                **row,
                "net": row["buys"] - row["sells"],
                "avg_buy": bought / row["buys"] if row["buys"] else None,
                "avg_sell": sold / row["sells"] if row["sells"] else None,
            }
        )
    return sorted(summary, key=lambda r: (r["symbol"], r["expiry"] or "", r["strike"] or 0, r["right"] or ""))


class AccountStream:
    """The account's header, sent to every listener as an account message on
    each change."""

    def __init__(
        self,
        ib: IB,
        now: Callable,
        sleep: Callable,
        client_id: Callable[[], int],
        future: Callable[[Contract], Awaitable[FutureInfo]] | None = None,
        front: Callable[[str], Awaitable[FutureInfo]] | None = None,
        known_front: Callable[[str], FutureInfo | None] = lambda ticker: None,
    ):
        self.ib = ib
        # The effective client ID, which a settings change may move
        self.client_id = client_id
        self.now = now
        self.sleep = sleep
        # What IB lists of a future month (`Contracts.future_month`), what it has
        # said, by conId, and what it is being asked (spec 72)
        self._future = future
        # The front month of a continuous future's ticker (`Contracts.future`,
        # `known_future`): a chart of it draws that month's holding alone
        self._front = front
        self._known_front = known_front
        self._futures: dict[int, FutureInfo] = {}
        self._asking: dict[int, asyncio.Task] = {}
        # The products whose front month IB didn't say, and when, and the
        # asking of them again for a roll
        self._front_failed: dict[str, datetime] = {}
        self._rolling: asyncio.Task | None = None
        self.listeners: set[Listener] = set()
        # Called each time IB has answered with the day's executions
        self.on_executions: Callable[[], None] = lambda: None
        self._account: str | None = None
        self._accounts = 0
        self._daily_pnl: float | None = None
        # The P&L of each holding by conId, as last sent (a field IB leaves
        # unset keeps what it was), and those asked for
        self._single_pnl: dict[int, dict[str, float | None]] = {}
        self._singles: set[int] = set()
        # The orders alive at the last time IB was asked, as rows
        self._orders: list[dict] = []
        # Today's trades, a row per instrument
        self._trades: list[dict] = []
        self._polling: asyncio.Task | None = None
        self._message: dict | None = None
        self._stale = False
        # Whether IB has sent every holding since the connection began: until
        # then one not listed may only be late
        self.downloaded = False
        # Whether IB has listed the open orders on this connection: until then
        # an order not there may only be late
        self.orders_downloaded = False
        self._listening = False
        self._last_sent: datetime | None = None
        self._pending: asyncio.Task | None = None
        # When the send waiting is due
        self._pending_due = datetime.min.replace(tzinfo=UTC)
        # The refresh of the orders in the background, and whether another
        # was asked for while it ran (spec 52, ticket 04)
        # The rows of the other applications' orders, as the last poll found them
        self._others: list[dict] = []
        self._refreshing: asyncio.Task | None = None
        self._refresh_again = False

    def last(self) -> dict | None:
        """The last account message; None while nothing is known."""
        return self._message

    def held(self) -> set[int] | None:
        """The conIds of what the account holds; None while that isn't known
        (nothing heard yet, or IB dropped), so nothing is judged closed."""
        if self._message is None or not self._message["available"] or self._stale:
            return None
        return {row["id"] for row in self._message["positions"] if row["qty"]}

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
            self.ib.updatePortfolioEvent += self._on_portfolio
            self.ib.pnlSingleEvent += self._on_single
            self.ib.openOrderEvent += self._on_order
            self.ib.orderStatusEvent += self._on_order
            self.ib.execDetailsEvent += self._on_order
        self._stale = False
        self.downloaded = self.orders_downloaded = False
        # The new connection knows nothing of the old one's subscriptions
        self._single_pnl.clear()
        self._singles.clear()
        self._orders = []
        self._others = []
        self._trades = []
        await self._request()

    def stop(self):
        """Stop listening to IB and cancel the P&L."""
        self._listening = False
        self.ib.accountValueEvent -= self._on_value
        self.ib.pnlEvent -= self._on_pnl
        self.ib.updatePortfolioEvent -= self._on_portfolio
        self.ib.pnlSingleEvent -= self._on_single
        self.ib.openOrderEvent -= self._on_order
        self.ib.orderStatusEvent -= self._on_order
        self.ib.execDetailsEvent -= self._on_order
        self._stop_polling()
        if self._pending:
            self._pending.cancel()
            self._pending = None
        if self._refreshing:
            self._refreshing.cancel()
            self._refreshing = None
        for asked in self._asking.values():
            asked.cancel()
        if self._rolling:
            self._rolling.cancel()
            self._rolling = None
        if self._account and self.ib.isConnected():
            self.ib.cancelPnL(self._account)
            for con_id in self._singles:
                self.ib.cancelPnLSingle(self._account, "", con_id)
        self._singles.clear()

    def interrupt(self):
        """IB dropped: what's known stays, marked stale. Nothing is
        cancelled: the connection that held the subscriptions is gone."""
        self._stale = True
        self.orders_downloaded = False
        self._stop_polling()
        if self._refreshing:
            self._refreshing.cancel()
            self._refreshing = None
        if self._message and self._message["available"]:
            self._send_state()

    def resume(self):
        """The broker restored the existing subscriptions."""
        self._stop_polling()
        self._polling = asyncio.create_task(self._poll_orders())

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
        self.downloaded = True
        self.ib.reqPnL(self._account)
        self._sync_singles()
        self._warn_of_missing()
        await self._poll_orders_once()
        self._send_state()
        self._stop_polling()
        self._polling = asyncio.create_task(self._poll_orders())

    def _stop_polling(self):
        if self._polling:
            self._polling.cancel()
            self._polling = None

    async def _poll_orders(self):
        """Ask for the orders of every application, again and again: IB keeps
        those of the others out of the events."""
        while True:
            await self.sleep(ORDERS_POLL_SECONDS)
            before = (self._orders, self._trades)
            await self._poll_orders_once()
            if (self._orders, self._trades) != before:
                self._changed()
            self._watch_rolls()

    def _watch_rolls(self):
        """See in the background whether a future held or ordered has rolled,
        which its old month is marked by, shown on a chart or not: the front
        month is worked out again each session, asked of IB once."""
        if self._front is None or (self._rolling and not self._rolling.done()):
            return
        held = [item.contract.conId for item in self.ib.portfolio(self._account)]
        ordered = [row["con_id"] for row in self._orders]
        # Those IB has said are CME Group's: the ones with a front month
        symbols = {
            info.contract.symbol
            for info in map(self._futures.get, held + ordered)
            if info and info.contract.exchange in EXCHANGES
        }
        if symbols:
            self._rolling = asyncio.create_task(self._ask_fronts(symbols))

    async def _ask_fronts(self, symbols: set[str]):
        for symbol in sorted(symbols):
            failed = self._front_failed.get(symbol)
            if failed and (self.now() - failed).total_seconds() < MONTH_RETRY_SECONDS:
                continue
            await self._ask_front(symbol)
        # Against what was last sent: a chart or a margin may have worked the new front out first
        sent = self._message or {}
        if any(self._with_months(rows) != rows for rows in (sent.get("positions", []), sent.get("orders", []))):
            self._changed()

    async def _poll_orders_once(self):
        if not getattr(self.ib, "upstream_available", True):
            return
        try:
            trades = await all_open_orders(self.ib)
        except ConnectionError as error:
            log.warning("IB didn't give the open orders: %s", error)
            return
        self.orders_downloaded = True
        live = [trade for trade in trades if self._is_live(trade)]
        self._orders = [self._order_row(trade) for trade in live]
        # What other applications have open, for the events to keep as they are
        self._others = [self._order_row(trade) for trade in live if not self._is_own(trade)]
        await self._poll_trades_once()
        if self._stale:
            self._stale = False
            self._send_state()

    async def refresh_orders(self):
        """Ask IB for the orders now (after one was cancelled) and send them."""
        before = (self._orders, self._trades)
        await self._poll_orders_once()
        if (self._orders, self._trades) != before:
            self._changed()

    def refresh_orders_soon(self):
        """`refresh_orders` in the background, for an endpoint that has its
        answer already: one at a time, a request meanwhile making it run once
        more (it may have asked IB before the order that prompted this). An
        error is logged, never raised; `stop()` cancels it."""
        if self._refreshing is not None:
            self._refresh_again = True
            return
        self._refreshing = asyncio.create_task(self._refresh_in_background())

    async def _refresh_in_background(self):
        try:
            while True:
                self._refresh_again = False
                try:
                    await self.refresh_orders()
                except asyncio.CancelledError:
                    raise
                except Exception:  # noqa: BLE001 - the 5 s poll tries again
                    log.exception("Refreshing the orders failed")
                if not self._refresh_again:
                    return
        finally:
            self._refreshing = None
            self._refresh_again = False

    async def _poll_trades_once(self):
        try:
            await answered(self.ib.reqExecutionsAsync(), "the executions")
        except ConnectionError as error:
            log.warning("IB didn't give the executions: %s", error)
            return
        # Not the request's answer: each one has fresh fills with empty
        # commission reports, and IB's reports (with the realized P&L) are
        # applied to the fills ib_async keeps, which this lists
        self._summarize_fills()
        self.on_executions()

    def _summarize_fills(self):
        """The day's fills the library keeps, as the trades the account lists."""
        today = self.now().astimezone(ET).date()
        mine = [
            fill
            for fill in self.ib.fills()
            if fill.execution.acctNumber in ("", self._account)
            and fill.time.astimezone(ET).date() == today
        ]
        self._trades = _trade_summary(mine)

    def _is_own(self, trade: Trade) -> bool:
        return trade.order.clientId == self.client_id()

    def _on_order(self, *_):
        """This client's order changed (placed, filled, cancelled…): its rows
        and the day's trades are rebuilt from what ib_async keeps, with no
        request to IB. The orders of other applications stay as the last poll
        found them: IB keeps them out of the events."""
        own = _each_once([t for t in self.ib.openTrades() if self._is_own(t)])
        rows = [self._order_row(trade) for trade in own if self._is_live(trade)]
        self._orders = rows + self._others
        self._summarize_fills()
        self._changed(ORDER_SEND_EVERY_SECONDS)

    def _is_live(self, trade: Trade) -> bool:
        mine = trade.order.account in ("", self._account)
        return mine and trade.orderStatus.status in LIVE_STATUSES

    def _order_row(self, trade: Trade) -> dict:
        order = trade.order
        return {
            **_contract_fields(trade.contract),
            "con_id": trade.contract.conId,
            "id": order.permId or order.orderId,
            "order_id": order.orderId,
            # The legs of a Bracket share their parent's id
            "parent_id": order.parentId or None,
            # The OCA group it is in: the app's stop and take profit of a holding share one
            "oca_group": order.ocaGroup or None,
            "side": order.action,
            "qty": order.totalQuantity,
            # What of it is still to fill: a partly filled order's label (spec 32)
            "remaining": max(order.totalQuantity - (trade.orderStatus.filled or 0), 0),
            "type": order.orderType,
            "limit": _number(order.lmtPrice) if order.orderType in LIMIT_TYPES else None,
            "stop": _stop_price(order),
            "trail_amount": _number(order.auxPrice) if order.orderType in TRAIL_TYPES else None,
            "trail_percent": (
                _number(order.trailingPercent) if order.orderType in TRAIL_TYPES else None
            ),
            "tif": order.tif,
            "status": trade.orderStatus.status,
            # Whether its price can be changed from the chart (spec 32)
            "modifiable": modifiable(order, self.client_id()),
            # Whether its quantity can be changed (ADR 0019)
            "resizable": resizable(order, self.client_id()),
            # The price of the underlying it stops at (spec 69), {price, above}
            "underlying_stop": underlying_stop_of(order, trade.contract.right),
            # The drawing whose price a waiting entry waits for (spec 75)
            "drawing_id": drawing_of(order),
            # The price of the underlying a waiting option buys at, {price, above}
            "waits_for": waits_for(order),
        }

    def _sync_singles(self):
        """Ask for the P&L of each holding that has none asked, and cancel
        that of one that's gone."""
        held = {item.contract.conId for item in self.ib.portfolio(self._account)}
        for con_id in held - self._singles:
            self.ib.reqPnLSingle(self._account, "", con_id)
        for con_id in self._singles - held:
            self.ib.cancelPnLSingle(self._account, "", con_id)
            self._single_pnl.pop(con_id, None)
        self._singles = held

    def live_unrealized(self, con_id: int) -> float | None:
        """IB's live unrealized P&L of a holding, None until it has sent one."""
        return self._single_pnl.get(con_id, {}).get("unrealized")

    def _on_portfolio(self, item: PortfolioItem):
        if item.account == self._account:
            self._sync_singles()
            self._changed()

    def _on_single(self, single: PnLSingle):
        if single.account != self._account:
            return
        kept = self._single_pnl.setdefault(single.conId, {})
        for name, value in (("unrealized", single.unrealizedPnL), ("realized", single.realizedPnL)):
            number = _number(value)
            if number is not None:
                kept[name] = number
        self._changed()

    def _position_row(self, item: PortfolioItem) -> dict:
        """A holding, its P&L IB's live one if it has sent it, else the portfolio's."""
        live = self._single_pnl.get(item.contract.conId, {})
        unrealized = live.get("unrealized", _number(item.unrealizedPNL))
        realized = live.get("realized", _number(item.realizedPNL))
        cost = item.averageCost * item.position
        return {
            **_contract_fields(item.contract),
            "id": item.contract.conId,
            "qty": item.position,
            "avg_price": item.averageCost / self._point_value(item.contract),
            "cost": cost,
            "market_value": _number(item.marketValue),
            "unrealized": unrealized,
            "unrealized_pct": _percent(unrealized, cost),
            "realized": realized,
            "realized_pct": _percent(realized, self._closed_cost(item)),
        }

    def _closed_cost(self, item: PortfolioItem) -> float:
        """What the shares closed today cost, which the realized P&L is a % of
        (not the cost of those still held: a holding of 1 share that follows
        a profitable close of 100 would read thousands of %). Worked out from
        today's closing fills, proceeds less P&L; 0 (no %) with none."""
        row = next((r for r in self._trades if r["id"] == item.contract.conId), None)
        if row is None or row["realized"] is None:
            return 0.0
        size = self._point_value(item.contract)
        if item.position >= 0:
            closed = row["sells"] * (row["avg_sell"] or 0.0) * size - row["realized"]
        else:
            closed = row["buys"] * (row["avg_buy"] or 0.0) * size + row["realized"]
        return max(closed, 0.0)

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

    def _changed(self, every: float = SEND_EVERY_SECONDS):
        """Something of the account changed: send it, but not more often than
        every `every` seconds, the changes in between as one. A change that
        wants it sooner brings a send already waiting forward."""
        wait = every
        if self._last_sent is not None:
            wait -= (self.now() - self._last_sent).total_seconds()
        due = self.now() + timedelta(seconds=wait)
        if self._pending:
            if due >= self._pending_due:
                return
            self._pending.cancel()
            self._pending = None
        if wait <= 0:
            self._send_state()
        else:
            self._pending_due = due
            self._pending = asyncio.create_task(self._send_later(wait))

    async def _send_later(self, wait: float):
        await self.sleep(wait)
        self._pending = None
        self._send_state()

    def _positions(self) -> list[dict]:
        rows = [self._position_row(item) for item in self.ib.portfolio(self._account)]
        # The largest first; one with no market value last
        return sorted(rows, key=lambda row: -(row["market_value"] or 0))

    def _point_value(self, contract) -> float:
        """What a point of the contract's price is worth: IB's costs over it are prices."""
        info = self._futures.get(contract.conId)
        return info.point_value if info else multiplier(contract)

    def _with_months(self, rows: list[dict]) -> list[dict]:
        """The rows, those of a future with its month (202612), its multiplier
        and its tick, None until IB has said what it is."""
        return [
            row | self._month_fields(row) if row["sec_type"] == "FUT" else row for row in rows
        ]

    def _ask_unknown_months(self, rows: list[dict]):
        """Ask IB, in the background, what the futures of the rows it hasn't said are."""
        if self._future is None:
            return
        for row in rows:
            con_id = row.get("con_id", row["id"])
            if row["sec_type"] == "FUT" and con_id not in (self._futures.keys() | self._asking.keys()):
                self._asking[con_id] = asyncio.create_task(self._ask_month(con_id, row["symbol"]))

    def _month_fields(self, row: dict) -> dict:
        info = self._futures.get(row.get("con_id", row["id"]))
        if info is None:
            unknown = ("contract_month", "multiplier", "tick", "followed", "old_month_expires")
            return dict.fromkeys(unknown)
        return {
            "contract_month": info.contract_month,
            # What a point of the price is worth
            "multiplier": info.point_value,
            "tick": info.min_tick,
            "followed": self._followed(row),
            "old_month_expires": self._old_month_expires(row, info),
        }

    def _old_month_expires(self, row: dict, info: FutureInfo) -> str | None:
        """The last trading day (2026-12-18) of a row's month that the roll
        left behind (ADR 0031), None for the front one or a later one."""
        front = self._known_front(f"{row['symbol']}{SUFFIX}")
        day = info.contract.lastTradeDateOrContractMonth[:8]
        if front is None or info.contract_month >= front.contract_month or len(day) != 8:
            return None
        return f"{day[:4]}-{day[4:6]}-{day[6:]}"

    def _followed(self, row: dict) -> bool | None:
        """Whether the row's month is the one its continuous future follows,
        None until the front one is known."""
        front = self._known_front(f"{row['symbol']}{SUFFIX}")
        if front is None:
            return None
        return front.contract.conId == row.get("con_id", row["id"])

    async def _ask_month(self, con_id: int, symbol: str):
        """Ask IB what a future held or ordered is, and send the account again
        with it; not asked again for a while if it doesn't say."""
        try:
            self._futures[con_id] = await self._future(
                Contract(conId=con_id, secType="FUT", symbol=symbol)
            )
            await self._ask_front(symbol)
            self._changed()
        except (LookupError, ConnectionError) as error:
            log.warning("IB didn't say which future %s [%s] is: %s", symbol, con_id, error)
            await self.sleep(MONTH_RETRY_SECONDS)
        finally:
            self._asking.pop(con_id, None)

    async def _ask_front(self, symbol: str):
        """Have the front month of a future's product known, if it has one."""
        if self._front is None:
            return
        try:
            await self._front(f"{symbol}{SUFFIX}")
            self._front_failed.pop(symbol, None)
        except (LookupError, ConnectionError) as error:
            self._front_failed[symbol] = self.now()
            log.warning("IB didn't say which month of %s is the front: %s", symbol, error)

    def _send_state(self):
        net_liquidation = self._balance(NET_LIQUIDATION_TAGS, "BASE")
        daily_pnl = self._daily_pnl
        started = None if net_liquidation is None or daily_pnl is None else net_liquidation - daily_pnl
        positions = self._positions()
        self._ask_unknown_months([*positions, *self._orders, *self._trades])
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
            # What IB rejects an order by: the net liquidation less the margin in use
            "available_funds": self._balance(("AvailableFunds",), "USD"),
            "daily_pnl": daily_pnl,
            "daily_pnl_pct": daily_pnl / started * 100 if started else None,
            "positions": self._with_months(positions),
            "orders": self._with_months(
                sorted(self._orders, key=lambda row: row["id"], reverse=True)
            ),
            "trades": self._with_months(self._trades),
        }
        self._send()
