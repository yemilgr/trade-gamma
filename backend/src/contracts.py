"""The ticker typed in the UI, resolved to the contract IB knows, and the
option contracts of its strike window."""

import asyncio
import logging
from collections import defaultdict
from collections.abc import Callable, Mapping
from copy import copy
from datetime import UTC, date, datetime, time, timedelta
from typing import NamedTuple

from ib_async import IB, ContFuture, Contract, ContractDetails, Future, Index, Option, Stock
from ib_async.contract import TradingSession

from .answers import NoAnswer, answered
from .config import Config
from .ib_conn import ib_end_time
from .futures import (
    EXCHANGES,
    SENT_DECIMALS,
    Month,
    first_session,
    front_month,
    front_on,
    is_continuous,
    month_of,
    root_of,
    session_of,
)
from .models import ET

log = logging.getLogger(__name__)

# How long before an expiration IB left unanswered is asked for again: each
# try costs the whole ANSWER_SECONDS
RELIST_SECONDS = 600


class _Index(NamedTuple):
    """Where IB lists an index whose options are profiled, its series, and
    its name."""

    exchange: str
    # The trading class of its options settled at the close (PM); its
    # monthlies, named like the index, settle at the open (AM)
    pm_class: str
    name: str


# The indices whose options are profiled, by symbol
INDICES = {
    "SPX": _Index("CBOE", "SPXW", "S&P 500"),
    "NDX": _Index("NASDAQ", "NDXP", "Nasdaq 100"),
    "RUT": _Index("RUSSELL", "RUTW", "Russell 2000"),
}


class UnknownTicker(LookupError):
    pass


class FutureInfo(NamedTuple):
    """What IB lists of a future month, the one a continuous future follows
    or one held, besides its contract: how it ticks, its multiplier, its name
    and its sessions."""

    contract: Contract
    # Of the price as it is quoted, which orders and candles are in
    min_tick: float
    multiplier: float
    name: str
    sessions: list[TradingSession]
    # The month it is of, YYYYMM (202703)
    contract_month: str = ""
    # What IB multiplies the dollars by to quote it: 100 for corn, in cents
    price_magnifier: int = 1

    @property
    def point_value(self) -> float:
        """The dollars a point of the quoted price is worth, which IB's costs
        and P&L are divided by to be a price again."""
        return self.multiplier / self.price_magnifier


def _expired(contract: Contract) -> Contract:
    """The contract, as IB is asked for the bars of one that expired."""
    found = copy(contract)
    found.includeExpired = True
    return found


class NoHours(LookupError):
    """IB answered the request for an underlying's trading hours with an error."""


# No regular session of the US market is this long: one listed so is the whole
# day's trading, not its regular hours
REGULAR_MAX = timedelta(hours=8)


def _regular(sessions: list[TradingSession]) -> list[TradingSession]:
    """The regular sessions IB lists, with any too long to be one cut to 09:30
    to 16:00 ET of the day it ends. Seen on 15 Dec 2026: the last day listed
    had its trading hours (21:00 the evening before to 20:00) as regular."""
    return [
        s
        if s.end - s.start <= REGULAR_MAX
        else TradingSession(
            *(datetime.combine(s.end.astimezone(ET).date(), at, ET) for at in (time(9, 30), time(16)))
        )
        for s in sessions
    ]


def _multiplier(contract: Contract) -> float:
    try:
        return float(contract.multiplier)
    except ValueError:
        return 1.0


def weekday_before(day: date) -> date:
    """The last weekday before day: a holiday on it isn't known."""
    previous = day - timedelta(days=1)
    while previous.weekday() >= 5:
        previous -= timedelta(days=1)
    return previous


def ib_date(text: str) -> date:
    """A date as IB writes it: 20261022"""
    return datetime.strptime(text, "%Y%m%d").date()


def _profiled(symbol: str, trading_class: str) -> bool:
    # A stock's options of any trading class, but an index's two only
    index = INDICES.get(symbol)
    return index is None or trading_class in (symbol, index.pm_class)


def _am_settled(symbol: str, trading_class: str) -> bool:
    # The indices' monthlies, named like the index (SPX, not SPXW), settle
    # at the open of their expiration date
    return symbol in INDICES and trading_class == symbol


def _expiration(symbol: str, trading_class: str, last_trade: str) -> date:
    """The date a series' options expire on, from the last day they trade
    as IB lists it: that day, but the next for an AM-settled series."""
    if _am_settled(symbol, trading_class):
        return ib_date(last_trade) + timedelta(days=1)
    return ib_date(last_trade)


def expiration_of(option: Contract) -> date:
    """The date option expires on."""
    return _expiration(option.symbol, option.tradingClass, option.lastTradeDateOrContractMonth)


def am_settled(option: Contract) -> bool:
    """Whether option settles at the open of its expiration date, rather
    than at the close."""
    return _am_settled(option.symbol, option.tradingClass)


def _near(contracts: list[Contract], spot: float, reach: float) -> list[Contract]:
    return [c for c in contracts if abs(c.strike - spot) <= reach]


# However narrow a strike window, it holds this many strikes on each side of
# the spot: at or below it, and above it
NEAREST_STRIKES = 2


def _within(contracts: list[Contract], spot: float, reach: float) -> list[Contract]:
    """The contracts of one expiration within reach of spot, and those of
    the strikes nearest to it on each side, wherever they are."""
    strikes = sorted({c.strike for c in contracts})
    nearest = {
        *[strike for strike in strikes if strike <= spot][-NEAREST_STRIKES:],
        *[strike for strike in strikes if strike > spot][:NEAREST_STRIKES],
    }
    kept = {c.strike for c in _near(contracts, spot, reach)} | nearest
    return [c for c in contracts if c.strike in kept]


class StrikeWindow(NamedTuple):
    """The first two expirations on or after a session, and their option
    contracts whose strikes are within each one's strike window."""

    expirations: list[date]
    contracts: list[Contract]


class _Band(NamedTuple):
    """A session's expirations, and their contracts with strikes from low to
    high, a band around the spot; with an expiration IB didn't list, when to
    ask for it again."""

    session: date
    expirations: list[date]
    contracts: list[Contract]
    low: float
    high: float
    retry_at: datetime | None

    def covers(self, spot: float, reach: float) -> bool:
        """Whether the band holds every strike within reach of spot."""
        return self.low <= spot - reach and spot + reach <= self.high


class Contracts:
    def apply(self, config: Config):
        """Use config's strike window and expected-move multiple from the
        next snapshot."""
        self.strike_window_pct = config.gex_strike_window_pct
        self.em_multiple = config.gex_em_multiple

    def forget_bands(self):
        """Forget the contracts kept for the strike window of before: the
        next snapshot lists them again."""
        self._bands.clear()

    def __init__(
        self,
        ib: IB,
        strike_window_pct: float,
        em_multiple: float,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ):
        self.ib = ib
        # The widest strike window, and the window of an expiration with no
        # expected move: ±this % of the spot
        self.strike_window_pct = strike_window_pct
        # Otherwise an expiration's window is ±this many of its expected moves
        self.em_multiple = em_multiple
        self._now = now
        # The contracts IB qualified, by ticker
        self._underlyings: dict[str, Contract] = {}
        # A continuous future's product exchange, by root; its front month and
        # what IB lists of it, by root, for the session it was worked out at
        self._exchanges: dict[str, str] = {}
        self._front_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self._fronts: dict[str, tuple[date, FutureInfo]] = {}
        self._future_infos: dict[int, FutureInfo] = {}
        # The months IB lists of a product, those expired too, with the sessions each
        # expired one traded near its end, by con_id, once known (ADR 0031)
        self._product_months: dict[str, tuple[date, list[Month]]] = {}
        self._traded: dict[int, frozenset[date]] = {}
        # The market internals' indices (spec 65), by their IB symbol: not
        # tickers the user can load
        self._internals: dict[str, Contract] = {}
        # Those qualified by conId
        self._by_con_id: dict[int, Contract] = {}
        # The lookups by conId in progress: another for the same one waits
        # for it rather than asking IB again
        self._looking_up: dict[int, asyncio.Task[Contract]] = {}
        # By the underlying's conId: the session's band, and the regular
        # trading hours IB listed on that session's date
        self._bands: dict[int, _Band] = {}
        self._hours: dict[int, tuple[date, list[TradingSession]]] = {}
        # The same underlying's regular and extended sessions, for the market's indicator
        self._market_hours: dict[
            int, tuple[date, list[TradingSession], list[TradingSession]]
        ] = {}

    async def underlying(self, symbol: str, future: bool = False) -> Contract:
        """The index (SPX, NDX or RUT), stock or ETF a ticker names, asked of
        IB the first time only; with future, a continuous future's (MNQ1!)
        front month too, which only charting asks for: orders, the GEX and the
        rest get an UnknownTicker for it (ADR 0030). Raises UnknownTicker if IB
        doesn't recognise it, and NoAnswer if it doesn't answer."""
        symbol = symbol.strip().upper()
        if is_continuous(symbol):
            if not future:
                raise UnknownTicker(f"{symbol} is a future: it is charted only")
            return (await self.future(symbol)).contract
        if symbol in self._underlyings:
            return self._underlyings[symbol]
        index = INDICES.get(symbol)
        unqualified = (
            Index(symbol, index.exchange, "USD") if index else Stock(symbol, "SMART", "USD")
        )
        [contract] = await answered(
            self.ib.qualifyContractsAsync(unqualified), f"which contract {symbol} is"
        )
        if contract is None:
            raise UnknownTicker(f"{symbol} is not a stock or ETF IB recognises")
        self._underlyings[symbol] = contract
        return contract

    def future_info(self, contract: Contract) -> FutureInfo | None:
        """What IB listed of a future month this resolver gave, None for any
        other contract."""
        return self._future_infos.get(contract.conId)

    async def future_month(self, contract: Contract) -> FutureInfo:
        """What IB lists of a future month held or ordered, the front one or
        not, of any product: its tick, its month and its sessions. Asked by
        its conId, and again only once the sessions listed are over. Raises
        UnknownTicker if IB lists nothing of it, and NoAnswer if it doesn't
        answer."""
        con_id = contract.conId
        kept = self._future_infos.get(con_id)
        if kept is not None and any(s.end > self._now() for s in kept.sessions):
            return kept
        name = contract.localSymbol or contract.symbol
        found = await answered(
            self.ib.reqContractDetailsAsync(Contract(conId=con_id)), f"the details of {name}"
        )
        # IB repeats a month on other exchanges (ES under QBALGO)
        exchange = contract.exchange or contract.primaryExchange
        own = [d for d in found or [] if d.contract.exchange == exchange]
        own = own or [d for d in found or [] if d.contract.exchange in EXCHANGES]
        details = next(iter(own or found or []), None)
        if details is None:
            raise UnknownTicker(f"IB lists nothing of {name}")
        self._future_infos[con_id] = self._info_of(details)
        return self._future_infos[con_id]

    @staticmethod
    def _info_of(details: ContractDetails) -> FutureInfo:
        # 1, or 100 for a product quoted in cents, whose tick IB says in dollars
        # (corn's is 0.0025, a quarter of a cent)
        magnifier = details.priceMagnifier or 1
        return FutureInfo(
            details.contract,
            round(details.minTick * magnifier, SENT_DECIMALS),
            _multiplier(details.contract),
            details.longName,
            details.tradingSessions(),
            details.contractMonth or details.contract.lastTradeDateOrContractMonth[:6],
            magnifier,
        )

    def known_future(self, symbol: str) -> FutureInfo | None:
        """The front month last worked out for a continuous future's ticker,
        whatever session that was, None if none yet."""
        kept = self._fronts.get(root_of(symbol))
        return kept[1] if kept else None

    async def future(self, symbol: str) -> FutureInfo:
        """The front month of a continuous future's ticker (MNQ1!) and what
        IB lists of it, worked out again each session. Raises UnknownTicker
        if it isn't a futures product of CME Group in USD, and NoAnswer if IB
        doesn't answer."""
        root = root_of(symbol)
        async with self._front_locks[root]:
            return await self._continuous(root)

    async def _continuous(self, root: str) -> FutureInfo:
        """The front month of root's product by the roll rule (ADR 0031). The
        product's ContFuture is only asked for to know it exists: no line or
        history goes to it."""
        session = session_of(self._now())
        kept = self._fronts.get(root)
        if kept is not None and kept[0] == session:
            return kept[1]
        exchange = self._exchanges.get(root) or await self._product(root)
        found = await answered(
            self.ib.reqContractDetailsAsync(
                Future(root, exchange=exchange, currency="USD", includeExpired=True)
            ),
            f"the months of {root}'s futures",
        )
        # IB repeats a product's months on other exchanges (ES under QBALGO)
        own = [d for d in found or [] if d.contract.exchange == exchange]
        months = [month_of(d) for d in own]
        self._product_months[root] = (session, months)
        front = front_month(months, self._now())
        if front is None:
            raise UnknownTicker(f"{root} has no futures month IB lists")
        details = next(d for d in own if d.contract.conId == front.contract.conId)
        info = self._info_of(details)
        self._future_infos[info.contract.conId] = info
        self._fronts[root] = (session, info)
        return info

    async def future_on(self, symbol: str, session: date) -> tuple[Contract, date | None]:
        """The month a continuous future followed during a session, as the
        contract to ask IB its bars of (expired ones included), and the first
        session it was the front month, None for the oldest IB lists (ADR
        0031). A month that expired counts its sessions from its daily bars,
        asked once. Raises UnknownTicker if it isn't a futures product of CME
        Group in USD, and NoAnswer if IB doesn't answer."""
        root = root_of(symbol)
        await self.future(symbol)
        today, months = self._product_months[root]
        # Only the months that can be the front that session need their sessions, and the one
        # before the front, which sets when the front began
        ordered = sorted(months, key=lambda m: m.last)
        counted = [
            await self._with_sessions(m) if m.last < today and m.last >= session else m
            for m in ordered
        ]
        front = front_on(counted, session)
        if front is None:
            raise UnknownTicker(f"{root} has no futures month IB lists")
        before = [i for i, m in enumerate(counted) if m.last < front.last]
        if before and counted[before[-1]].last < today:
            counted[before[-1]] = await self._with_sessions(counted[before[-1]])
        # An expired month is asked for by its own bars
        contract = front.contract
        if front.last < today:
            contract = _expired(contract)
        return contract, first_session(counted, front)

    async def _with_sessions(self, month: Month) -> Month:
        """An expired month with the sessions it traded in its last weeks,
        from its daily bars (IB no longer lists its hours)."""
        con_id = month.contract.conId
        if con_id not in self._traded:
            bars = await answered(
                self.ib.reqHistoricalDataAsync(
                    _expired(month.contract),
                    endDateTime=ib_end_time(datetime.combine(month.last, time(17), ET)),
                    durationStr="14 D",
                    barSizeSetting="1 day",
                    whatToShow="TRADES",
                    useRTH=False,
                    formatDate=2,
                ),
                f"the last sessions of {month.contract.localSymbol}",
            )
            self._traded[con_id] = frozenset(
                bar.date if type(bar.date) is date else bar.date.astimezone(ET).date()
                for bar in bars or []
            )
        return month._replace(traded=self._traded[con_id])

    async def _product(self, root: str) -> str:
        """The exchange of CME Group where root is a futures product in USD,
        found by qualifying its ContFuture on each. Raises UnknownTicker if
        none, and NoAnswer if IB doesn't answer."""
        preferred = {
            "ES": "CME", "MES": "CME", "NQ": "CME", "MNQ": "CME",
            "RTY": "CME", "M2K": "CME", "YM": "CBOT", "MYM": "CBOT",
            "NES": "CME", "NNQ": "CME", "N2K": "CME", "NDOW": "CBOT",
            "CL": "NYMEX", "MCL": "NYMEX", "GC": "COMEX", "MGC": "COMEX",
        }.get(root)
        exchanges = (preferred,) if preferred else ()
        exchanges += tuple(exchange for exchange in EXCHANGES if exchange != preferred)
        for exchange in exchanges:
            qualified = await answered(
                self.ib.qualifyContractsAsync(ContFuture(root, exchange, currency="USD")),
                f"which futures product {root} is on {exchange}",
            )
            for contract in qualified:
                if contract is not None and contract.conId:
                    self._exchanges[root] = contract.exchange
                    return contract.exchange
        raise UnknownTicker(f"{root} is not a futures product of CME Group IB recognises")

    async def internal(self, symbol: str, exchange: str) -> Contract:
        """The index IB lists a market internal as (TICK-NYSE on NYSE), asked
        of IB the first time only. Raises UnknownTicker if IB doesn't
        recognise it, and NoAnswer if it doesn't answer."""
        if symbol in self._internals:
            return self._internals[symbol]
        [contract] = await answered(
            self.ib.qualifyContractsAsync(Index(symbol, exchange, "USD")),
            f"which contract {symbol} is",
        )
        if contract is None:
            raise UnknownTicker(f"{symbol} is not an index IB recognises")
        # The first answer is the one kept, if two asked at once
        return self._internals.setdefault(symbol, contract)

    def remember(self, contracts: list[Contract]):
        """Keep contracts IB has qualified already (a chain's) by their
        conId, so `by_con_id` needn't ask IB for each."""
        for contract in contracts:
            if contract.conId:
                self._by_con_id.setdefault(contract.conId, contract)

    async def by_con_id(self, con_id: int) -> Contract:
        """The contract IB knows by its conId (an option position's id),
        asked of IB the first time only. Raises UnknownTicker if IB doesn't
        recognise it, and NoAnswer if it doesn't answer."""
        if con_id in self._by_con_id:
            return self._by_con_id[con_id]
        task = self._looking_up.get(con_id)
        if task is None:
            task = self._looking_up[con_id] = asyncio.create_task(self._qualify_con_id(con_id))
            task.add_done_callback(lambda _: self._looking_up.pop(con_id, None))
        # Shielded: a caller giving up doesn't cancel the others' lookup
        return await asyncio.shield(task)

    async def _qualify_con_id(self, con_id: int) -> Contract:
        [contract] = await answered(
            self.ib.qualifyContractsAsync(Contract(conId=con_id, exchange="SMART")),
            f"which contract {con_id} is",
        )
        if contract is None:
            raise UnknownTicker(f"contract {con_id} is not one IB recognises")
        self._by_con_id[con_id] = contract
        return contract

    async def _sessions(self, underlying: Contract, now: datetime) -> list[TradingSession]:
        """The regular trading sessions IB lists for the underlying, asked
        of IB once per New York date. Raises NoHours if IB answers with an
        error, and NoAnswer if it doesn't answer."""
        session_date = now.astimezone(ET).date()
        cached = self._hours.get(underlying.conId)
        if cached is not None and cached[0] == session_date:
            return cached[1]
        details = await answered(
            self.ib.reqContractDetailsAsync(underlying), f"{underlying.symbol}'s trading hours"
        )
        # ib_async answers an error with no details: asked for again next time
        if not details:
            raise NoHours(f"IB sent no regular hours for {underlying.symbol}")
        sessions = _regular(details[0].liquidSessions())
        self._hours[underlying.conId] = (session_date, sessions)
        return sessions

    async def market_hours(
        self, underlying: Contract, now: datetime
    ) -> tuple[list[TradingSession], list[TradingSession]]:
        """The regular (liquidHours) and the extended (tradingHours, pre-market
        through post-market) sessions IB lists for the underlying, asked of IB
        once per New York date. Raises NoHours if IB answers with an error,
        and NoAnswer if it doesn't answer."""
        session_date = now.astimezone(ET).date()
        cached = self._market_hours.get(underlying.conId)
        if cached is not None and cached[0] == session_date:
            return cached[1], cached[2]
        details = await answered(
            self.ib.reqContractDetailsAsync(underlying), f"{underlying.symbol}'s trading hours"
        )
        if not details:
            raise NoHours(f"IB sent no trading hours for {underlying.symbol}")
        regular = _regular(details[0].liquidSessions())
        extended = details[0].tradingSessions()
        self._market_hours[underlying.conId] = (session_date, regular, extended)
        return regular, extended

    async def in_regular_hours(self, underlying: Contract, now: datetime) -> bool:
        """Whether now is within the underlying's regular trading hours as IB
        lists them (liquidHours), so holidays and half days count. Raises
        NoHours if IB answers with an error."""
        sessions = await self._sessions(underlying, now)
        return any(session.start <= now < session.end for session in sessions)

    async def session(self, underlying: Contract, now: datetime) -> date:
        """The date of the session whose options are profiled at now: the
        latest to have opened, so it changes at the open and not at the close
        or at midnight. With none open yet today (before it, a weekend or a
        holiday) it's the last weekday before today, though a holiday on that
        day isn't known; or today where IB lists no hours. Raises NoHours if
        IB answers with an error."""
        info = self.future_info(underlying)
        if info is not None:
            # A future's session is dated by the day it ends
            opened = [session for session in info.sessions if session.start <= now]
            if opened:
                return max(opened, key=lambda session: session.start).end.astimezone(ET).date()
            return weekday_before(now.astimezone(ET).date())
        sessions = await self._sessions(underlying, now)
        opened = [session.start for session in sessions if session.start <= now]
        if opened:
            return max(opened).astimezone(ET).date()
        today = now.astimezone(ET).date()
        if not sessions:
            return today
        return weekday_before(today)

    async def last_close(self, underlying: Contract, now: datetime) -> datetime:
        """The close of the underlying's latest session to have closed by
        now, as IB lists its regular hours (liquidHours), so early on a half
        day; with none listed, 16:00 ET on the last weekday before today.
        Raises NoHours if IB answers with an error."""
        sessions = await self._sessions(underlying, now)
        closed = [session.end for session in sessions if session.end <= now]
        if closed:
            return max(closed)
        previous = weekday_before(now.astimezone(ET).date())
        return datetime.combine(previous, time(16), ET)

    async def options(
        self,
        underlying: Contract,
        spot: float,
        session: date,
        relative_moves: Mapping[date, float] | None = None,
    ) -> StrikeWindow:
        """The calls and puts of the first two expirations on or after the
        session whose strikes are within each one's strike window of spot:
        ±em_multiple times its expected move in relative_moves (as a fraction
        of the spot), but never wider than ±strike_window_pct, which is also the window
        of an expiration with none. They're fetched from IB once per session,
        in a band twice as wide as the widest window, and again whenever that
        reaches past it, or IB failed to list an expiration: next time if it
        answered with an error, after RELIST_SECONDS if it didn't answer.
        Raises UnknownTicker if IB lists no options on underlying, and
        NoAnswer if it doesn't answer for its option chain."""
        # Half the widest strike window, in dollars
        reach = spot * self.strike_window_pct / 100
        band = self._bands.get(underlying.conId)
        # Fetched again if the window reaches past the band, as the spot nears
        # its edge, or it's time to ask again for an expiration IB didn't list
        if (
            band is None
            or band.session != session
            or not band.covers(spot, reach)
            or (band.retry_at is not None and self._now() >= band.retry_at)
        ):
            band = await self._fetch(underlying, session, spot, band_reach=2 * reach)
            self._bands[underlying.conId] = band
        relative_moves = relative_moves or {}
        contracts = []
        for expiration in band.expirations:
            expiring = [c for c in band.contracts if expiration_of(c) == expiration]
            move = relative_moves.get(expiration)
            # Half this expiration's strike window, in dollars
            expiration_reach = (
                reach if move is None else min(self.em_multiple * move * spot, reach)
            )
            contracts += _within(expiring, spot, expiration_reach)
        return StrikeWindow(band.expirations, contracts)

    async def _fetch(
        self, underlying: Contract, session: date, spot: float, band_reach: float
    ) -> _Band:
        """The session's first two expirations, and their contracts whose
        strikes are within band_reach of spot, those IB listed: with an
        expiration it failed to list, the band says when to ask again."""
        chains = await answered(
            self.ib.reqSecDefOptParamsAsync(
                underlying.symbol, "", underlying.secType, underlying.conId
            ),
            f"{underlying.symbol}'s option chain",
        )
        # The series still trading that expire on each date: their trading
        # class (SPY also has 2SPY, adjusted options on other dates), and the
        # last day they trade, as IB lists them
        series: dict[date, set[tuple[str, str]]] = defaultdict(set)
        for chain in chains:
            if (
                chain.exchange == "SMART"
                and chain.multiplier == "100"
                and _profiled(underlying.symbol, chain.tradingClass)
            ):
                for last_trade in chain.expirations:
                    if last_trade >= f"{session:%Y%m%d}":
                        expiration = _expiration(underlying.symbol, chain.tradingClass, last_trade)
                        series[expiration].add((chain.tradingClass, last_trade))
        expirations = sorted(series)[:2]
        if not expirations:
            raise UnknownTicker(f"{underlying.symbol} has no options IB lists")
        # One request lists an expiration's contracts: far quicker than
        # qualifying each strike, and IB only lists the strikes it has
        details = await asyncio.gather(
            *(
                self._listed(
                    Option(
                        underlying.symbol,
                        last_trade,
                        exchange="SMART",
                        multiplier="100",
                        currency="USD",
                        tradingClass=trading_class,
                    )
                )
                for expiration in expirations
                for trading_class, last_trade in sorted(series[expiration])
            )
        )
        contracts = [d.contract for ds in details if ds for d in ds]
        # ib_async answers an error with no details, which is asked for
        # again next time; one IB didn't answer, after RELIST_SECONDS
        now = self._now()
        retry_at = None
        if None in details:
            retry_at = now + timedelta(seconds=RELIST_SECONDS)
        if [] in details:
            retry_at = now
        return _Band(
            session,
            expirations,
            _near(contracts, spot, band_reach),
            spot - band_reach,
            spot + band_reach,
            retry_at,
        )

    async def _listed(self, series: Option) -> list[ContractDetails] | None:
        """The contracts of an expiration's series as IB lists them: none if
        it answers with an error, and None if it doesn't answer, as TWS
        did on 30 Oct 2026 for QQQ's options of 2 Nov (docs/SPEC.md §11.16)."""
        what = f"the {series.tradingClass} options of {series.lastTradeDateOrContractMonth}"
        try:
            return await answered(self.ib.reqContractDetailsAsync(series), what)
        except NoAnswer as error:
            log.warning("%s; asked again in %d min", error, RELIST_SECONDS // 60)
            return None
