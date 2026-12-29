"""Test doubles for the IB seam.

FakeIB stands in for ib_async.IB. It records every connection it accepts
and, like the real one, emits disconnectedEvent when the connection ends,
whether we close it (disconnect) or TWS/Gateway goes away (drop). It
qualifies contracts, with an underlying's regular trading hours in its
details (liquid_hours), and serves historical bars (those of the sessions
asked for, or an error: history_error) and market data, recording
each request and the subscriptions still open, and tests stream new data
through it (update_bar, tick). It lists option chains and their contracts,
and streams each option's data (option_data) soon after its line is
requested, outside regular hours (market_open) as IB does for the market
data type asked for. A snapshot of a symbol the account has no market data
subscription for (not_subscribed) brings no prices, and IB's refusal on
errorEvent. Ports opens real listening sockets standing in for TWS/Gateway
API ports.
"""

import asyncio
import contextlib
import copy
import itertools
import socket
from collections.abc import Callable
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from eventkit import Event
from fastapi.testclient import TestClient
from ib_async import (
    AccountValue,
    BarData,
    BarDataList,
    CommissionReport,
    Contract,
    ContractDescription,
    ContractDetails,
    DOMLevel,
    Execution,
    Fill,
    Future,
    Option,
    OptionChain,
    OptionComputation,
    Order,
    OrderState,
    OrderStatus,
    PnL,
    PnLSingle,
    PortfolioItem,
    TickAttribLast,
    TickByTickAllLast,
    Ticker,
    Trade,
)

from src import account, answers, book, entry_watch, internals, liquidity, trail_engine
from src.api import create_app
from src.config import Config
from src.ib_conn import IBConnection
from src.models import ET, multiplier

# Where the clock starts: 14:00 on a Thursday in New York
NOW = datetime(2026, 10, 22, 14, 0, tzinfo=ET)


class FakeIB:
    def __init__(self, now: Callable[[], datetime] = lambda: datetime.now(UTC)):
        # IB's time, for what's asked of it "until now"
        self.now = now
        self.connected_port: int | None = None
        # What isConnected says: true unless the connection dropped, or a
        # test says IB is down, so the tests that never connect it can use it
        self.connected = True
        # (host, port, clientId) of every connection accepted, in order
        self.connections: list[tuple[str, int, int]] = []
        # How many of the next handshakes TWS rejects
        self.rejects = 0
        self.disconnectedEvent = Event("disconnectedEvent")
        # Symbols IB doesn't recognise: qualifyContractsAsync returns None for them
        self.unknown_symbols: set[str] = set()
        # Symbols IB never answers a request about their contracts for, as
        # TWS did for the indices and their options on 23 Oct 2026
        self.unanswered: set[str] = set()
        # What else IB never answers, as TWS did on 30 Oct 2026 for QQQ's
        # options of 2 Nov (rows, but never the end of the list): the
        # contracts of a (symbol, last trading day), a symbol's option
        # chain, and a snapshot of a symbol's price
        self.unanswered_expirations: set[tuple[str, str]] = set()
        self.unanswered_chains: set[str] = set()
        self.unanswered_snapshots: set[str] = set()
        # The symbol of every contract qualified, and of every snapshot of
        # market data (reqTickersAsync) requested
        self.qualify_requests: list[str] = []
        self.snapshot_requests: list[str] = []
        # Every snapshot of market data ("snapshot SPY") and historical
        # request ("history SPY 5 mins") made, in order
        self.request_log: list[str] = []
        self._con_ids = itertools.count(1000)
        self._stock_con_ids: dict[str, int] = {}
        # The bars IB has, and every historical request made: one gets those
        # of the sessions its durationStr spans up to its endDateTime, or now
        self.session_bars: list[BarData] = []
        # The bars of the requests for whatToShow MIDPOINT (those for TRADES
        # get session_bars), and the contracts IB knows by conId alone
        # (qualifying a Contract with just its conId), spec 31
        self.midpoint_bars: list[BarData] = []
        self.known_contracts: dict[int, Contract] = {}
        # The 1-minute bars of the market internals' indices, by symbol
        # (TICK-NYSE), and the (code, text) IB refuses an index's history and
        # its market data line with (spec 65); the history it never answers
        self.index_bars: dict[str, list[BarData]] = {}
        self.history_refusals: dict[str, tuple[int, str]] = {}
        self.market_data_refusals: dict[str, tuple[int, str]] = {}
        self.unanswered_history: set[str] = set()
        # The daily bars of each underlying's volatility, by (symbol,
        # whatToShow), and the whatToShow IB never answers or fails (spec 36)
        self.volatility_bars: dict[tuple[str, str], list[BarData]] = {}
        self.unanswered_volatility: set[str] = set()
        self.volatility_errors: dict[str, Exception] = {}
        # conIds whose qualifying never gets an answer
        self.unanswered_con_ids: set[int] = set()
        self.historical_requests: list[SimpleNamespace] = []
        # keepUpToDate subscriptions still open
        self.bar_streams: list[BarDataList] = []
        # While set, IB answers historical requests only once it's set too
        self.history_answer: asyncio.Event | None = None
        # What historical requests raise, if anything: ib_async fails those
        # pending with ConnectionError when the connection drops
        self.history_error: Exception | None = None
        # What only the requests outside regular hours (useRTH False) raise
        self.extended_hours_error: Exception | None = None
        # Market data lines open and the key of every line requested: the
        # symbol, or an option's local symbol (SPY 20261022 765C)
        self.market_data: dict[str, Ticker] = {}
        self.market_data_requests: list[str] = []
        # Every line requested (+key) and cancelled (-key), in order
        self.market_data_log: list[str] = []
        # The lines IB has open, by key: like ib_async, the fake keeps one
        # request id per contract, so a second request on a contract takes
        # over the first's id, and the first line stays open with no way to
        # cancel it; a cancel with no id left cancels nothing (ib_async logs
        # "cancelMktData: No reqId found")
        self.lines_at_ib: dict[str, int] = {}
        self.cancels_without_line: list[str] = []
        # Tick-by-tick lines open (by symbol), and every one requested (+symbol)
        # and cancelled (-symbol), in order
        self.tick_by_tick: dict[str, Ticker] = {}
        self.tick_by_tick_log: list[str] = []
        # Market depth (order book) lines open (by symbol), and every one
        # requested (+symbol rows) and cancelled (-symbol), in order
        self.depth: dict[str, Ticker] = {}
        self.depth_log: list[str] = []
        # The (symbol, time) of every tick-by-tick request, for the 15 s IB
        # asks between two of the same instrument
        self.tick_by_tick_requests: list[tuple[str, datetime]] = []
        # The error code IB rejects each symbol's tick-by-tick requests with
        # (a test removes it when IB admits them again)
        self.tick_by_tick_rejections: dict[str, int] = {}
        # The same for market depth, and the (symbol, time) of each request
        self.depth_rejections: dict[str, int] = {}
        self.depth_requests: list[tuple[str, datetime]] = []
        # Like ib_async, one Ticker per contract, reused by each new line
        self._tickers: dict[str, Ticker] = {}
        # What each option's line streams once requested, a field per tick
        # (open interest only with generic tick 101), after its delay in
        # seconds if it has one; nothing if not here
        self.option_data: dict[str, dict] = {}
        self.option_delays: dict[str, float] = {}
        # Outside regular hours, live lines (market data type 1) bring no
        # greeks; frozen ones (2) bring the data at the close but no open
        # interest, and IB says they're frozen
        self.market_open = True
        self.market_data_type = 1
        # What a snapshot of each symbol's market data (reqTickersAsync) holds
        self.snapshot_data: dict[str, dict] = {}
        # Symbols whose market data the account has no subscription for: IB
        # answers a snapshot of one with error 354, and no prices
        self.not_subscribed: set[str] = set()
        # What a what-if answers, by symbol: (initial margin change, commission)
        self.margins: dict[str, tuple[float | None, float | None]] = {}
        self.what_ifs: list[tuple[Contract, Order]] = []
        self.unanswered_what_ifs: set[str] = set()
        self.what_if_errors: dict[str, str] = {}
        self.errorEvent = Event("errorEvent")
        self.openOrderEvent = Event("openOrderEvent")
        self.orderStatusEvent = Event("orderStatusEvent")
        self.execDetailsEvent = Event("execDetailsEvent")
        self.commissionReportEvent = Event("commissionReportEvent")
        # The accounts IB manages, the values it has sent of them, and every
        # subscription to the account requested (+updates, +pnl) and
        # cancelled (-pnl), in order
        self.accounts: list[str] = ["DU815011"]
        self.account_values: list[AccountValue] = []
        self.account_log: list[str] = []
        # IB never answers the request for the account, or fails it
        self.account_unanswered = False
        self.account_error: Exception | None = None
        self.accountValueEvent = Event("accountValueEvent")
        self.pnlEvent = Event("pnlEvent")
        # The holdings of the account (by conId), and the open orders IB
        # answers reqAllOpenOrders with, as every application's
        self.holdings: dict[int, PortfolioItem] = {}
        self.open_orders: list[Trade] = []
        self.open_orders_requests = 0
        self.open_orders_unanswered = False
        # The fills of the day IB answers reqExecutions with
        self.kept_fills: list[Fill] = []  # kept by ib_async, reports applied
        self.executions_unanswered = False
        # The orders this client has placed and still rests (openTrades), the
        # orders it sent (placed), and how IB takes them: a cancel it never
        # confirms, a modify it never applies, a placed order it rejects
        self.client_id: int | None = None
        self.my_trades: list[Trade] = []
        self.placed: list[tuple[Contract, Order]] = []
        self.cancelled: list[Order] = []
        self.ignores_cancels = False
        self.ignores_modifications = False
        self.rejects_modifications = False
        # IB answers a modification with this error (code, text) for the order
        self.modification_error: tuple[int, str] | None = None
        # The same for single orders, by order id
        self.modification_errors_for: dict[int, tuple[int, str]] = {}
        # IB confirms a modification only by an openOrder event, handing back
        # another Trade object than the one placeOrder returns
        self.modifies_by_event = False
        self.rejects_orders = False
        # New orders of these types are turned down (Inactive), some with IB's
        # error (type -> (code, text)) for the order's id
        self.rejects_types: set[str] = set()
        self.placement_errors: dict[str, tuple[int, str]] = {}
        self._order_ids = itertools.count(100)
        self.updatePortfolioEvent = Event("updatePortfolioEvent")
        self.pnlSingleEvent = Event("pnlSingleEvent")
        # The status IB gives a new order at once (PendingSubmit: it answers
        # when accept() says), and the ids it hands out
        self.order_status = "Submitted"
        self.client = SimpleNamespace(getReqId=lambda: next(self._order_ids))
        self._req_ids = itertools.count(1)
        # Each symbol's option chain as reqSecDefOptParamsAsync lists it. Its
        # SMART entries' expirations and strikes make the option contracts
        # IB knows, but for the (expiration, strike) pairs in unlisted_options
        self.option_chains: dict[str, list[OptionChain]] = {}
        self.unlisted_options: set[tuple[str, float]] = set()
        self.contract_details_requests: list = []
        # Each underlying's regular trading hours, as IB writes them in its
        # contract details (liquidHours), in New York time: none if not here
        self.liquid_hours: dict[str, str] = {}
        self.trading_hours: dict[str, str] = {}
        # How many of the next contract details requests IB answers with an
        # error, which ib_async returns as no details
        self.contract_details_errors = 0
        # What a search for symbols (reqMatchingSymbolsAsync) answers,
        # whatever is searched for: None, as ib_async returns when IB
        # doesn't answer in 4 s; and every search made
        self.matching_symbols: list[ContractDescription] | None = []
        self.symbol_searches: list[str] = []
        # How long IB takes to answer a search, and the most searches it
        # has had to answer at once
        self.search_seconds = 0.0
        self._searches_in_flight = 0
        self.most_searches_in_flight = 0
        # The futures products IB knows by their root (spec 71), as add_future
        # makes them, and the bars of each month by its local symbol (MNQZ6);
        # a month with none gets session_bars
        self.futures: dict[str, SimpleNamespace] = {}
        self.future_bars: dict[str, list[BarData]] = {}

    async def connectAsync(self, host, port, clientId, timeout, **kwargs):
        self.client_id = clientId
        if self.rejects:
            self.rejects -= 1
            raise ConnectionError(f"clientId {clientId} already in use?")
        self.connections.append((host, port, clientId))
        self.connect_kwargs = kwargs
        self.connected_port = port
        self.connected = True

    def isConnected(self) -> bool:
        return self.connected

    # The account
    def managedAccounts(self) -> list[str]:
        return list(self.accounts)

    def accountValues(self, account: str = "") -> list[AccountValue]:
        return [v for v in self.account_values if account in ("", v.account)]

    async def reqAccountUpdatesAsync(self, account: str):
        self.account_log.append(f"+updates {account}")
        if self.account_unanswered:
            await asyncio.Future()
        if self.account_error:
            raise self.account_error

    def reqPnL(self, account: str, modelCode: str = "") -> PnL:
        self.account_log.append(f"+pnl {account}")
        return PnL(account=account)

    def cancelPnL(self, account: str, modelCode: str = ""):
        self.account_log.append(f"-pnl {account}")

    def set_account_value(
        self, tag: str, value: str, currency: str = "BASE", account: str | None = None
    ):
        """IB sends a value of the account (the first one's, if none is
        given): it replaces the one of its tag and currency."""
        account = account or self.accounts[0]
        value = AccountValue(account, tag, value, currency, "")
        self.account_values = [
            v
            for v in self.account_values
            if (v.account, v.tag, v.currency) != (account, tag, currency)
        ] + [value]
        self.accountValueEvent.emit(value)

    def set_daily_pnl(self, daily_pnl: float, account: str | None = None):
        """IB streams the account's P&L of the day."""
        self.pnlEvent.emit(PnL(account=account or self.accounts[0], dailyPnL=daily_pnl))

    def portfolio(self, account: str = "") -> list[PortfolioItem]:
        return [i for i in self.holdings.values() if account in ("", i.account)]

    def reqPnLSingle(self, account: str, modelCode: str, conId: int):
        self.account_log.append(f"+pnl {account} {conId}")

    def cancelPnLSingle(self, account: str, modelCode: str, conId: int):
        self.account_log.append(f"-pnl {account} {conId}")

    async def reqAllOpenOrdersAsync(self) -> list[Trade]:
        self.open_orders_requests += 1
        if self.open_orders_unanswered:
            await asyncio.Future()
        return list(self.open_orders)

    async def reqExecutionsAsync(self, execFilter=None) -> list[Fill]:
        if self.executions_unanswered:
            await asyncio.Future()
        # As ib_async's: new fills with empty reports, those kept by fills()
        # getting the reports
        return [Fill(f.contract, f.execution, CommissionReport(), f.time) for f in self.kept_fills]

    def trades(self) -> list[Trade]:
        return list(self.my_trades)

    def openTrades(self) -> list[Trade]:
        return [t for t in self.my_trades if not t.isDone()]

    def rest(self, contract: Contract, order: Order, status: str = "Submitted") -> Trade:
        """An order of this client resting on IB (a Bracket's leg)."""
        order.clientId = self.client_id if self.client_id is not None else 11
        if not order.orderId:
            order.orderId = next(self._order_ids)
        trade = Trade(contract, order, OrderStatus(status=status), [], [])
        self.my_trades.append(trade)
        return trade

    def placeOrder(self, contract: Contract, order: Order) -> Trade:
        """As ib_async's: a new order is sent; one with the id of a resting one
        modifies it (IB confirming by updating the resting order)."""
        self.placed.append((contract, order))
        for trade in self.my_trades:
            if trade.order.orderId == order.orderId and order.orderId:
                # IB never revises the OCA group of a live order (spec 38):
                # "OCA group type revision is not allowed." (10327), also from
                # no group into one
                if (order.ocaGroup, order.ocaType) != (trade.order.ocaGroup, trade.order.ocaType):
                    text = "OCA group type revision is not allowed."
                    self.errorEvent.emit(order.orderId, 10327, text, contract)
                    return trade
                if order.orderId in self.modification_errors_for:
                    code, text = self.modification_errors_for[order.orderId]
                    self.errorEvent.emit(order.orderId, code, text, contract)
                    return trade
                if self.modification_error is not None:
                    code, text = self.modification_error
                    self.errorEvent.emit(order.orderId, code, text, contract)
                    if code != 399:  # 399 is a warning: the order is still modified
                        return trade
                # IB takes the reference of a modified order, but not another
                # number of conditions (spec 76, seen in PAPER)
                if len(order.conditions) != len(trade.order.conditions):
                    trade.order.orderRef = order.orderRef
                    return trade
                if self.modifies_by_event:
                    stale = Trade(contract, copy.copy(trade.order), trade.orderStatus, [], [])
                    trade.order.lmtPrice = order.lmtPrice
                    trade.order.auxPrice = order.auxPrice
                    # As ib_conn.OrderWrapper hears them back
                    trade.order.conditions = copy.deepcopy(order.conditions)
                    self.openOrderEvent.emit(trade)
                    return stale
                if not self.ignores_modifications:
                    trade.order.totalQuantity = order.totalQuantity
                    trade.order.lmtPrice = order.lmtPrice
                    trade.order.auxPrice = order.auxPrice
                    trade.order.conditions = copy.deepcopy(order.conditions)
                    trade.order.orderRef = order.orderRef
                    trade.order.ocaGroup = order.ocaGroup
                    trade.order.ocaType = order.ocaType
                if self.rejects_modifications:
                    trade.orderStatus.status = "Inactive"
                return trade
        rejected = self.rejects_orders or order.orderType in self.rejects_types
        trade = self.rest(contract, order, "Inactive" if rejected else self.order_status)
        if order.orderType in self.placement_errors:
            code, text = self.placement_errors[order.orderType]
            trade.orderStatus.status = "Inactive"
            self.errorEvent.emit(order.orderId, code, text, contract)
        return trade

    async def whatIfOrderAsync(self, contract: Contract, order: Order) -> OrderState:
        """IB simulates an order: the initial margin it would add and its
        commission, by symbol (`margins`), and nothing placed. A symbol in
        `unanswered_what_ifs` gets no answer; one with no margin set, IB's
        unset values. A symbol in `what_if_errors` gets that error too, after
        the margin, as when the account can't hold the contract."""
        self.what_ifs.append((contract, order))
        if contract.symbol in self.unanswered_what_ifs:
            await asyncio.Future()
        margin, commission = self.margins.get(contract.symbol, (None, None))
        unset = 1.7976931348623157e308
        state = OrderState(
            initMarginChange=str(unset if margin is None else margin),
            commission=unset if commission is None else commission,
        )
        if contract.symbol in self.what_if_errors:
            self.errorEvent.emit(next(self._order_ids), 201, self.what_if_errors[contract.symbol], contract)
        return state

    def cancelOrder(self, order: Order):
        self.cancelled.append(order)
        if self.ignores_cancels:
            return
        for trade in self.my_trades:
            if trade.order.orderId == order.orderId:
                trade.orderStatus.status = "Cancelled"
                # ib_async's own mark; IB's answer comes after
                with contextlib.suppress(RuntimeError):  # a test with no loop
                    asyncio.get_running_loop().call_soon(
                        self.errorEvent.emit,
                        order.orderId, 202, "Order Canceled - reason:", trade.contract,
                    )

    def fills(self) -> list[Fill]:
        return list(self.kept_fills)

    def set_holding(
        self,
        contract: Contract,
        position: float,
        market_price: float = 0.0,
        average_cost: float = 0.0,
        unrealized: float = 0.0,
        realized: float = 0.0,
        account: str | None = None,
        market_value: float | None = None,
    ):
        """IB sends a holding of the account; one of 0 closes it."""
        account = account or self.accounts[0]
        item = PortfolioItem(
            contract,
            position,
            market_price,
            market_price * position * multiplier(contract) if market_value is None else market_value,
            average_cost,
            unrealized,
            realized,
            account,
        )
        if position == 0:
            self.holdings.pop(contract.conId, None)
        else:
            self.holdings[contract.conId] = item
        self.updatePortfolioEvent.emit(item)

    def set_pnl_single(self, con_id: int, unrealized: float, realized: float, account: str | None = None):
        """IB streams the P&L of a holding."""
        self.pnlSingleEvent.emit(
            PnLSingle(
                account=account or self.accounts[0],
                conId=con_id,
                unrealizedPnL=unrealized,
                realizedPnL=realized,
            )
        )

    def disconnect(self):
        if self.connected_port is None:
            return
        self.connected_port = None
        self.disconnectedEvent.emit()

    def drop(self):
        """TWS/Gateway went away on its own (closed, or its daily restart).
        Like ib_async's, the connection forgets its market data lines and
        bar subscriptions: they must be requested again once it's back."""
        self.connected = False
        self.market_data.clear()
        self.lines_at_ib.clear()
        self.tick_by_tick.clear()
        self.depth.clear()
        self._tickers.clear()
        self.bar_streams.clear()
        self.disconnect()

    # Contracts and market data
    async def qualifyContractsAsync(self, *contracts):
        qualified = []
        for contract in contracts:
            # A contract named by its conId alone: one IB knows, or None
            if not contract.symbol and contract.conId:
                self.qualify_requests.append(f"conId {contract.conId}")
                await asyncio.sleep(0)
                if contract.conId in self.unanswered_con_ids:
                    await asyncio.Future()
                qualified.append(self.known_contracts.get(contract.conId))
                continue
            self.qualify_requests.append(contract.symbol)
            if contract.symbol in self.unanswered:
                await asyncio.Future()
            if contract.secType == "CONTFUT":
                product = self.futures.get(contract.symbol)
                known = (
                    product is not None
                    and contract.exchange == product.exchange
                    and contract.currency in ("", product.currency)
                )
                qualified.append(self._continuous(contract, product) if known else None)
                continue
            if contract.symbol in self.unknown_symbols:
                qualified.append(None)
                continue
            # Like IB, the same conId each time
            contract.conId = self._stock_con_ids.setdefault(contract.symbol, next(self._con_ids))
            qualified.append(contract)
        return qualified

    def _continuous(self, contract, product) -> Contract:
        # IB's front month of the product: the nearest, which isn't the
        # backend's rule
        contract.conId = product.con_id
        return contract

    async def reqHistoricalDataAsync(
        self,
        contract,
        endDateTime,
        durationStr,
        barSizeSetting,
        whatToShow,
        useRTH,
        formatDate=1,
        keepUpToDate=False,
        **kwargs,
    ):
        request = SimpleNamespace(
            contract=contract,
            endDateTime=endDateTime,
            durationStr=durationStr,
            barSizeSetting=barSizeSetting,
            whatToShow=whatToShow,
            useRTH=useRTH,
            formatDate=formatDate,
            keepUpToDate=keepUpToDate,
        )
        self.historical_requests.append(request)
        self.request_log.append(f"history {contract.symbol} {barSizeSetting}")
        if whatToShow.endswith("_VOLATILITY"):
            if whatToShow in self.unanswered_volatility:
                await asyncio.Future()
            if self.history_answer:
                await self.history_answer.wait()
            if whatToShow in self.volatility_errors:
                raise self.volatility_errors[whatToShow]
            return BarDataList(self.volatility_bars.get((contract.symbol, whatToShow), []))
        if not useRTH and self.extended_hours_error:
            raise self.extended_hours_error
        if contract.symbol in self.unanswered_history:
            await asyncio.Future()
        if contract.symbol in self.history_refusals:
            # Like ib_async, the error is told and the request ends with no bars
            code, text = self.history_refusals[contract.symbol]
            self.errorEvent.emit(next(self._req_ids), code, text, contract)
            return BarDataList()
        if contract.symbol in self.index_bars:
            held = self.index_bars[contract.symbol]
            return BarDataList(self._bars_within(endDateTime, durationStr, useRTH, held=held))
        if contract.secType == "CONTFUT":
            raise AssertionError("no historical request goes to a CONTFUT")
        if contract.secType == "FUT":
            held = self.future_bars.get(contract.localSymbol, self.session_bars)
            if barSizeSetting == "1 day":
                return BarDataList(self._daily_bars(endDateTime, durationStr, held))
            bars = BarDataList(self._bars_within(endDateTime, durationStr, useRTH, held=held, globex=True))
            bars.contract, bars.barSizeSetting = contract, barSizeSetting
            if keepUpToDate:
                self.bar_streams.append(bars)
            return bars
        # (Only a MIDPOINT request names its kind, as tests may wrap _bars_within)
        kind = (True,) if whatToShow == "MIDPOINT" else ()
        bars = BarDataList(self._bars_within(endDateTime, durationStr, useRTH, *kind))
        bars.contract, bars.barSizeSetting = contract, barSizeSetting
        # Like ib_async, a subscription starts with the request, not the answer
        if keepUpToDate:
            self.bar_streams.append(bars)
        if self.history_answer:
            await self.history_answer.wait()
        if self.history_error:
            raise self.history_error
        return bars

    def _bars_within(
        self,
        end: str,
        duration: str,
        rth: bool = True,
        midpoint: bool = False,
        held: list[BarData] | None = None,
        globex: bool = False,
    ) -> list[BarData]:
        """The bars of the N sessions of "N D" up to end's ET date (end in
        UTC, yyyymmdd-HH:MM:SS), or today's: with useRTH, IB counts sessions,
        not calendar days (docs/SPEC.md §11). Only with useRTH False, the
        bars outside 09:30-16:00 ET (pre-market and after-hours) too."""
        # "N S": the bars of the N seconds up to end
        if duration.endswith(" S"):
            until = self._end_instant(end)
            since = until - timedelta(seconds=int(duration.removesuffix(" S")))
            return [b for b in self.session_bars if since <= b.date < until]
        if end:
            last = self._end_instant(end).astimezone(ET).date()
        else:
            last = self.now().astimezone(ET).date()
        if held is None:
            held = self.midpoint_bars if midpoint else self.session_bars
        has = [b for b in held if not rth or self._regular(b)]
        day_of = {b.date: b.date.astimezone(ET).date() for b in has}
        if globex:
            # A futures session starts at 18:00 ET and is dated by the day it ends
            day_of = {
                b.date: day + timedelta(days=1) if b.date.astimezone(ET).time() >= time(18) else day
                for b, day in ((b, day_of[b.date]) for b in has)
            }
        sessions = sorted({day for day in day_of.values() if day <= last})
        wanted = set(sessions[-int(duration.removesuffix(" D")) :])
        return [b for b in has if day_of[b.date] in wanted]

    def _daily_bars(self, end: str, duration: str, held: list[BarData]) -> list[BarData]:
        """A future's daily bars, one for each session the bars it held
        trade in (dated by the day it ends, as a date, as IB's are), the
        last N of "N D" up to end's ET date."""
        last = self._end_instant(end).astimezone(ET).date()
        days: dict[date, list[BarData]] = {}
        for found in held:
            local = found.date.astimezone(ET)
            day = local.date() + timedelta(days=1) if local.time() >= time(18) else local.date()
            days.setdefault(day, []).append(found)
        wanted = sorted(day for day in days if day <= last)[-int(duration.removesuffix(" D")) :]
        return [
            BarData(
                date=day,
                open=days[day][0].open,
                high=max(b.high for b in days[day]),
                low=min(b.low for b in days[day]),
                close=days[day][-1].close,
                volume=sum(b.volume for b in days[day]),
            )
            for day in wanted
        ]

    @staticmethod
    def _end_instant(end: str) -> datetime:
        """A request's endDateTime, which the backend writes in UTC: IB
        refuses the time zone form (US/Eastern) for SPX with error 10314."""
        return datetime.strptime(end, "%Y%m%d-%H:%M:%S").replace(tzinfo=UTC)

    @staticmethod
    def _regular(bar: BarData) -> bool:
        return time(9, 30) <= bar.date.astimezone(ET).time() < time(16)

    def cancelHistoricalData(self, bars):
        self.bar_streams.remove(bars)

    def update_bar(self, bars: BarDataList, bar: BarData):
        """IB updates a keepUpToDate subscription: bar is the one in progress,
        a new one if it starts later than the last."""
        new = not bars or bar.date > bars[-1].date
        if new:
            bars.append(bar)
        else:
            bars[-1] = bar
        bars.updateEvent.emit(bars, new)

    async def reqSecDefOptParamsAsync(
        self, underlyingSymbol, futFopExchange, underlyingSecType, underlyingConId
    ):
        if underlyingSymbol in self.unanswered_chains:
            await asyncio.Future()
        return self.option_chains.get(underlyingSymbol, [])

    async def reqContractDetailsAsync(self, contract):
        """An underlying's details, or those of every option contract that
        matches contract's fields; an unset strike or right matches any."""
        self.contract_details_requests.append(contract)
        if contract.symbol in self.unanswered:
            await asyncio.Future()
        expiration = (contract.symbol, contract.lastTradeDateOrContractMonth)
        if contract.secType == "OPT" and expiration in self.unanswered_expirations:
            await asyncio.Future()
        if self.contract_details_errors:
            self.contract_details_errors -= 1
            return []
        if contract.secType == "FUT":
            return self._future_months(contract)
        # Asked for by its conId alone: a futures month held
        if contract.conId and not contract.symbol:
            if contract.conId in self.unanswered_con_ids:
                await asyncio.Future()
            return [
                details
                for product in self.futures.values()
                for details in self._future_months(
                    Future(product.root, includeExpired=True)
                )
                if details.contract.conId == contract.conId
            ]
        if contract.secType != "OPT":
            hours = self.liquid_hours.get(contract.symbol, "")
            extended = self.trading_hours.get(contract.symbol, "")
            return [
                ContractDetails(
                    contract, timeZoneId="US/Eastern", liquidHours=hours, tradingHours=extended
                )
            ]
        return [
            ContractDetails(contract=option)
            for option in self._options(contract.symbol)
            if option.lastTradeDateOrContractMonth == contract.lastTradeDateOrContractMonth
            and contract.tradingClass in ("", option.tradingClass)
            and contract.multiplier in ("", option.multiplier)
            and contract.right in ("", option.right)
            and contract.strike in (0, option.strike)
        ]

    def add_future(
        self,
        root: str,
        months: tuple[tuple[str, str], ...] = (("Z6", "20261218"), ("H7", "20270319")),
        exchange: str = "CME",
        currency: str = "USD",
        tick: float = 0.25,
        multiplier: str = "2",
        zone: str = "US/Central",
        name: str = "Micro E-Mini Nasdaq-100 Index",
        closed: tuple[str, ...] = (),
        also_on: tuple[str, ...] = (),
        magnifier: int = 1,
    ):
        """IB knows a futures product: its months as (code, last trading day),
        each with a conId, as `reqContractDetailsAsync(Future(root))` lists
        them (those expired too), once on exchange and once on each of
        also_on. Its sessions run 18:00 to 17:00 ET, as IB writes them in
        zone, but for the days in closed."""
        self.futures[root] = SimpleNamespace(
            root=root,
            months=[
                (f"{root}{code}", last, next(self._con_ids)) for code, last in months
            ],
            exchange=exchange,
            also_on=also_on,
            magnifier=magnifier,
            currency=currency,
            tick=tick,
            multiplier=multiplier,
            zone=zone,
            name=name,
            closed=closed,
            con_id=next(self._con_ids),
        )

    def future_month(self, root: str, month: int = 0) -> Future:
        """A month of a product as IB's portfolio names it: with no exchange."""
        product = self.futures[root]
        local, last, con_id = product.months[month]
        return Future(
            root, last, localSymbol=local, multiplier=product.multiplier,
            currency=product.currency, conId=con_id,
        )  # fmt: skip

    def _future_hours(self, product: SimpleNamespace) -> str:
        """The sessions of the next two weeks as IB writes tradingHours, in
        the product's zone."""
        zone = ZoneInfo(product.zone)
        today = self.now().astimezone(ET).date()
        written = []
        for ahead in range(-1, 15):
            day = today + timedelta(days=ahead)
            if day.weekday() >= 5 or f"{day:%Y%m%d}" in product.closed:
                written.append(f"{day:%Y%m%d}:CLOSED")
                continue
            # The session that ends on day, from 18:00 ET the day before
            # (Sunday for Monday's)
            start = datetime.combine(day - timedelta(days=1), time(18), ET)
            end = datetime.combine(day, time(17), ET)
            start, end = start.astimezone(zone), end.astimezone(zone)
            written.append(f"{start:%Y%m%d:%H%M}-{end:%Y%m%d:%H%M}")
        return ";".join(written)

    def _future_months(self, contract) -> list[ContractDetails]:
        product = self.futures.get(contract.symbol)
        if product is None:
            return []
        hours = self._future_hours(product)
        details = []
        for exchange in (product.exchange, *product.also_on):
            for local, last, con_id in product.months:
                if last < f"{self.now().astimezone(ET):%Y%m%d}" and not contract.includeExpired:
                    continue
                details.append(
                    ContractDetails(
                        contract=Future(
                            product.root,
                            last,
                            exchange=exchange,
                            localSymbol=local,
                            multiplier=product.multiplier,
                            currency=product.currency,
                            conId=con_id,
                        ),
                        longName=product.name,
                        minTick=product.tick,
                        priceMagnifier=product.magnifier,
                        timeZoneId=product.zone,
                        tradingHours=hours,
                        liquidHours=hours,
                    )
                )
        return details

    def _options(self, symbol: str) -> list[Option]:
        return [
            Option(
                symbol,
                expiration,
                strike,
                right,
                "SMART",
                chain.multiplier,
                "USD",
                tradingClass=chain.tradingClass,
                localSymbol=option_key(chain.tradingClass, expiration, strike, right),
                # Positive, like IB's: the app refuses a con_id of 0 or less
                conId=abs(hash((chain.tradingClass, expiration, strike, right))) or 1,
            )
            for chain in self.option_chains.get(symbol, [])
            if chain.exchange == "SMART"
            for expiration in chain.expirations
            for strike in chain.strikes
            if (expiration, strike) not in self.unlisted_options
            for right in "CP"
        ]

    # Real ib_async keys tickers by hash(contract), which raises for a
    # contract without a conId, so market data needs a qualified contract.
    def reqMktData(self, contract, genericTickList="", snapshot=False, *args, **kwargs):
        hash(contract)
        if snapshot and genericTickList:
            raise ValueError("IB error 321: no generic ticks in a snapshot")
        key = contract.localSymbol or contract.symbol
        self.market_data_requests.append(key)
        self.market_data_log.append(f"+{key}")
        self.lines_at_ib[key] = self.lines_at_ib.get(key, 0) + 1
        ticker = self.market_data[key] = self._tickers.setdefault(key, Ticker(contract=contract))
        if key in self.market_data_refusals:
            # IB says so, and the line brings nothing
            code, text = self.market_data_refusals[key]
            self.errorEvent.emit(next(self._req_ids), code, text, contract)
        data = self.option_data.get(key, {})
        if not self.market_open and self.market_data_type == 2:
            data = {"marketDataType": 2} | data
            data = {f: v for f, v in data.items() if not f.endswith("OpenInterest")}
        elif not self.market_open:
            data = {f: v for f, v in data.items() if f != "modelGreeks"}
        if "101" not in genericTickList.split(","):
            data = {f: v for f, v in data.items() if not f.endswith("OpenInterest")}
        loop = asyncio.get_running_loop()
        for field, value in data.items():
            loop.call_later(self.option_delays.get(key, 0), self._stream, key, ticker, field, value)
        return ticker

    def ticker(self, contract) -> Ticker | None:
        return self._tickers.get(contract.localSymbol or contract.symbol)

    @property
    def wrapper(self):
        """As far as ib_async's goes: the tickers with a market data line open."""
        lines = {ticker: 1 for ticker in self.market_data.values()}
        return SimpleNamespace(ticker2ReqId={"mktData": lines})

    def _stream(self, key: str, ticker: Ticker, field: str, value):
        # Nothing arrives on a line cancelled since
        if self.market_data.get(key) is ticker:
            self.tick(key, **{field: value})

    def reqMarketDataType(self, marketDataType: int):
        self.market_data_type = marketDataType

    def cancelMktData(self, contract):
        key = contract.localSymbol or contract.symbol
        if key not in self.market_data:
            self.cancels_without_line.append(key)
            return
        del self.market_data[key]
        self.market_data_log.append(f"-{key}")
        self.lines_at_ib[key] -= 1
        if not self.lines_at_ib[key]:
            del self.lines_at_ib[key]

    def leaked_lines(self) -> dict[str, int]:
        """The lines IB has open that no request id leads to any more, by
        key: they can't be cancelled, and count towards IB's limit."""
        leaked = {
            key: count - (key in self.market_data) for key, count in self.lines_at_ib.items()
        }
        return {key: count for key, count in leaked.items() if count}

    def reqTickByTickData(self, contract, tickType, numberOfTicks=0, ignoreSize=False):
        """Like ib_async, the line shares the Ticker of the contract's market
        data line, which is where its ticks arrive."""
        hash(contract)
        assert tickType == "Last"
        key = contract.localSymbol or contract.symbol
        self.tick_by_tick_log.append(f"+{key}")
        self.tick_by_tick_requests.append((key, self.now()))
        ticker = self._tickers.setdefault(key, Ticker(contract=contract))
        if code := self.tick_by_tick_rejections.get(key):
            # IB answers with an error, and the line never opens
            self.errorEvent.emit(next(self._req_ids), code, f"tick-by-tick {code}", contract)
            return ticker
        self.tick_by_tick[key] = ticker
        return ticker

    def cancelTickByTickData(self, contract, tickType):
        key = contract.localSymbol or contract.symbol
        del self.tick_by_tick[key]
        self.tick_by_tick_log.append(f"-{key}")

    def trade(
        self,
        key: str,
        at: datetime,
        price: float,
        size: float,
        exchange: str = "ARCA",
        conditions: str = "",
    ):
        """IB streams a trade on key's open tick-by-tick line."""
        ticker = self.tick_by_tick[key]
        tick = TickByTickAllLast(1, at, price, size, TickAttribLast(), exchange, conditions)
        # Like ib_async's, a ticker holds the ticks of the data that just arrived
        ticker.tickByTicks = [tick]
        ticker.last, ticker.lastSize = price, size
        ticker.time = at
        ticker.updateEvent.emit(ticker)

    def reqMktDepth(self, contract, numRows=5, isSmartDepth=False, mktDepthOptions=None):
        """Like ib_async, the book arrives in the contract's Ticker, as
        domBids and domAsks, best price first."""
        hash(contract)
        assert isSmartDepth
        key = contract.localSymbol or contract.symbol
        self.depth_log.append(f"+{key} {numRows}")
        self.depth_requests.append((key, self.now()))
        ticker = self._tickers.setdefault(key, Ticker(contract=contract))
        ticker.domBids.clear()
        ticker.domAsks.clear()
        if code := self.depth_rejections.get(key):
            # IB answers with an error, and the book never opens
            self.errorEvent.emit(next(self._req_ids), code, f"market depth {code}", contract)
            return ticker
        self.depth[key] = ticker
        return ticker

    def cancelMktDepth(self, contract, isSmartDepth=False):
        key = contract.localSymbol or contract.symbol
        ticker = self.depth.pop(key)
        ticker.domBids.clear()
        ticker.domAsks.clear()
        self.depth_log.append(f"-{key}")

    def book(self, key: str, bids: list[tuple[float, float]], asks: list[tuple[float, float]]):
        """IB sends key's book as these (price, size) levels, best first."""
        ticker = self.depth[key]
        ticker.domBids = [DOMLevel(price, size, "") for price, size in bids]
        ticker.domAsks = [DOMLevel(price, size, "") for price, size in asks]
        ticker.updateEvent.emit(ticker)

    def reset_book(self, key: str):
        """IB's error 317, market depth data has been RESET: ib_async empties
        the book."""
        self.book(key, [], [])

    async def reqTickersAsync(self, *contracts):
        tickers = []
        for contract in contracts:
            self.snapshot_requests.append(contract.symbol)
            self.request_log.append(f"snapshot {contract.symbol}")
            if contract.symbol in self.unanswered_snapshots:
                await asyncio.Future()
            # Ticker resets its prices in __post_init__, so they're set afterwards
            ticker = Ticker(contract=contract)
            if contract.symbol in self.not_subscribed:
                self.errorEvent.emit(
                    next(self._req_ids),
                    354,
                    "Requested market data is not subscribed. Delayed market data is "
                    f"available.{contract.symbol} Index/TOP/ALL",
                    contract,
                )
                tickers.append(ticker)
                continue
            for field, value in self.snapshot_data.get(contract.symbol, {}).items():
                setattr(ticker, field, value)
            tickers.append(ticker)
        return tickers

    async def reqMatchingSymbolsAsync(self, pattern: str):
        self.symbol_searches.append(pattern)
        self._searches_in_flight += 1
        self.most_searches_in_flight = max(
            self.most_searches_in_flight, self._searches_in_flight
        )
        try:
            await asyncio.sleep(self.search_seconds)
            return self.matching_symbols
        finally:
            self._searches_in_flight -= 1

    def accept(self, status: str = "Submitted"):
        """IB answers every order still pending with status."""
        for trade in self.my_trades:
            if trade.orderStatus.status == "PendingSubmit":
                trade.orderStatus.status = status
                trade.statusEvent.emit(trade)

    def tick(self, key: str, at: datetime | None = None, **prices):
        """IB streams new prices on key's open market data line, at a time
        (now unless given)."""
        ticker = self.market_data[key]
        for field, value in prices.items():
            setattr(ticker, field, value)
        ticker.time = at or datetime.now(UTC)
        ticker.updateEvent.emit(ticker)


def option_key(trading_class: str, last_trade: str, strike: float, right: str) -> str:
    """The local symbol FakeIB gives an option, by its trading class and the
    last day it trades as IB lists it: SPY 20261022 765C"""
    return f"{trading_class} {last_trade} {strike:g}{right}"


def description(
    symbol: str,
    name: str = "",
    exchange: str = "NASDAQ",
    sec_type: str = "STK",
    currency: str = "USD",
    derivatives: tuple[str, ...] = ("OPT", "WAR"),
) -> ContractDescription:
    """A contract as a search for symbols lists it: by default a US stock
    with options."""
    contract = Contract(
        symbol=symbol,
        secType=sec_type,
        primaryExchange=exchange,
        currency=currency,
        description=name,
    )
    return ContractDescription(contract, list(derivatives))


def greeks(gamma: float | None, iv: float | None = 0.12) -> OptionComputation:
    """IB's greeks of an option: its model's, or those at the bid or the ask."""
    return OptionComputation(tickAttrib=0, impliedVol=iv, gamma=gamma)


def complete_data(symbol: str, expiration: str, strikes: list[float]):
    """IB has every field of these options to send."""
    data = {
        "modelGreeks": greeks(0.05),
        "bidGreeks": greeks(0.05, iv=0.11),
        "askGreeks": greeks(0.05, iv=0.13),
        "volume": 100.0,
        "callOpenInterest": 0.0,
        "putOpenInterest": 0.0,
    }
    return {option_key(symbol, expiration, k, right): data for k in strikes for right in "CP"}


def option_chain(
    trading_class: str,
    expirations: list[str],
    strikes: list[float],
    exchange: str = "SMART",
    multiplier: str = "100",
) -> OptionChain:
    """An entry of an option chain, as reqSecDefOptParamsAsync lists it."""
    return OptionChain(exchange, 0, trading_class, multiplier, expirations, strikes)


def bar(
    at: str, open: float, high: float, low: float, close: float, volume: float = 0
) -> BarData:
    """A bar starting at an ISO-8601 UTC time, dated as with formatDate=2."""
    return BarData(
        date=datetime.fromisoformat(at),
        open=open,
        high=high,
        low=low,
        close=close,
        volume=volume,
    )


# How often the streams look at the clock for a due sample or a second to close
POLL_SECONDS = frozenset(
    {
        book.CHECK_SECONDS,
        liquidity.CLOSE_CHECK_SECONDS,
        internals.CHECK_SECONDS,
        account.ORDERS_POLL_SECONDS,
        trail_engine.CHECK_SECONDS,
        entry_watch.CHECK_SECONDS,
    }
)


def make_trade(
    contract: Contract,
    action: str = "BUY",
    quantity: float = 1,
    order_type: str = "LMT",
    limit: float | None = None,
    stop: float | None = None,
    status: str = "Submitted",
    perm_id: int = 1,
    account: str = "DU815011",
    tif: str = "DAY",
) -> Trade:
    """An order of the account with its status, as reqAllOpenOrders returns it."""
    order = Order(
        action=action,
        totalQuantity=quantity,
        orderType=order_type,
        permId=perm_id,
        account=account,
        tif=tif,
        **({} if limit is None else {"lmtPrice": limit}),
        **({} if stop is None else {"auxPrice": stop}),
    )
    return Trade(contract, order, OrderStatus(status=status), [], [])


def make_fill(
    contract: Contract,
    side: str = "BOT",
    shares: float = 1,
    price: float = 1.0,
    realized: float | None = None,
    account: str = "DU815011",
    time: datetime | None = None,
    exec_id: str = "",
) -> Fill:
    """A fill of the day, as reqExecutions returns it. realized is the P&L of
    its commission report, which IB sends a moment after the fill: none, and
    the report is empty."""
    exec_id = exec_id or f"0001.{next(_EXEC_IDS)}"
    report = CommissionReport(execId=exec_id, realizedPNL=realized) if realized is not None else CommissionReport()
    return Fill(
        contract,
        Execution(
            execId=exec_id, side=side, shares=shares, price=price, acctNumber=account, time=time or NOW
        ),
        report,
        time or NOW,
    )


_EXEC_IDS = itertools.count(1)


class Clock:
    """The scheduler's time: it stands still but for sleeps, which it
    records, and the moves of a test."""

    def __init__(self, at: datetime):
        self.at = at
        self.sleeps: list[float] = []

    def now(self) -> datetime:
        return self.at

    def advance(self, seconds: float):
        self.at += timedelta(seconds=seconds)

    async def sleep(self, seconds: float):
        if seconds in POLL_SECONDS:
            # A stream looking at this clock again, not waiting for a moment:
            # it neither moves the time nor counts as a sleep
            await asyncio.sleep(0.01)
            return
        self.sleeps.append(seconds)
        self.advance(seconds)
        await asyncio.sleep(0)


class Ports:
    """Listening sockets standing in for TWS/Gateway API ports.

    Plain sockets rather than asyncio servers: the kernel completes the
    handshake for whichever event loop probes them (TestClient runs the
    app on its own loop, in another thread).
    """

    def __init__(self):
        self.sockets: dict[int, socket.socket] = {}

    def listen(self, port: int = 0) -> int:
        sock = socket.create_server(("127.0.0.1", port))
        port = sock.getsockname()[1]
        self.sockets[port] = sock
        return port

    def stop(self, port: int):
        self.sockets.pop(port).close()

    def free(self) -> int:
        """A port nothing listens on."""
        port = self.listen()
        self.stop(port)
        return port


@pytest.fixture
def ports():
    ports = Ports()
    yield ports
    for port in list(ports.sockets):
        ports.stop(port)


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "data" / "tradegamma.sqlite"


@pytest.fixture
def serve(connection_to, clock, db_path, monkeypatch):
    """A TestClient for the app, connecting over FakeIB to the given ports,
    with settings the defaults but for those given, and but for recording in
    db_path and empty watchlists. Its time is clock's; with frontend, it
    serves that folder at / too. The market internals are recorded, which
    takes four lines of IB and the market's hours, only if recording says so."""

    def serve(
        *ports: int, frontend: Path | None = None, engine=None, recording=False, **config
    ) -> TestClient:
        if not recording:
            monkeypatch.setattr(internals.Internals, "start", lambda self: None)
        config = {"db_path": db_path, "gex_watchlist": (), "liq_watchlist": (), **config}
        return TestClient(
            create_app(
                connection_to(*ports, **config),
                now=clock.now,
                sleep=clock.sleep,
                frontend=frontend,
                engine=engine,
            )
        )

    return serve


@pytest.fixture
def ib(clock):
    return FakeIB(now=clock.now)


@pytest.fixture
def clock():
    return Clock(NOW)


@pytest.fixture
def quick_answers(monkeypatch):
    """IB's requests time out after 0.05 s, not ANSWER_SECONDS."""
    monkeypatch.setattr(answers, "ANSWER_SECONDS", 0.05)


@pytest.fixture
def waits():
    """Seconds the connection waited between attempts, in order."""
    return []


@pytest.fixture
def connection_to(ib, waits):
    """A new, not yet connected IBConnection to the given candidate ports,
    over FakeIB, whose waits between attempts are recorded instead of slept;
    its settings are the defaults but for those given."""

    async def sleep(seconds):
        waits.append(seconds)
        await asyncio.sleep(0)

    def connection_to(*candidate_ports, **config) -> IBConnection:
        """Ports are ints (mode unknown: no guard) or one dict port -> mode."""
        [first, *_] = candidate_ports or [None]
        return IBConnection(
            Config(ib_host="127.0.0.1", ib_client_id=11, **config),
            ib=ib,
            ports=first if isinstance(first, dict) else candidate_ports,
            sleep=sleep,
        )

    return connection_to


def errors(caplog) -> list[str]:
    """The ERROR messages logged so far."""
    return [r.getMessage() for r in caplog.records if r.levelname == "ERROR"]


def warnings(caplog) -> list[str]:
    """The WARNING messages logged so far."""
    return [r.getMessage() for r in caplog.records if r.levelname == "WARNING"]


@pytest.fixture
async def background():
    """Run coroutines as tasks for the test, cancelling what's left at the end."""
    tasks = []

    def background(coroutine):
        tasks.append(asyncio.create_task(coroutine))

    yield background
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def until(condition, timeout: float = 2.0):
    """Wait for condition() to hold, failing the test after timeout seconds."""
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.005)


def load_gex(client, *symbols: str):
    """Mark symbols' GEX loaded, as the user's button does, but without
    taking a snapshot at once: the tests ask for the profile themselves."""
    for symbol in symbols:
        client.app.state.loaded._loaded["gex"][symbol] = None
