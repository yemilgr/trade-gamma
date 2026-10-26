"""The ticker typed in the UI, resolved to the contract IB knows, and the
option contracts of its strike window."""

import asyncio
from collections import defaultdict
from collections.abc import Mapping
from datetime import date, datetime, time, timedelta
from typing import NamedTuple

from ib_async import IB, Contract, Index, Option, Stock
from ib_async.contract import TradingSession

from .models import ET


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


class NoHours(LookupError):
    """IB answered the request for an underlying's trading hours with an error."""


def _weekday_before(day: date) -> date:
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
    high, a band around the spot."""

    session: date
    expirations: list[date]
    contracts: list[Contract]
    low: float
    high: float

    def covers(self, spot: float, reach: float) -> bool:
        """Whether the band holds every strike within reach of spot."""
        return self.low <= spot - reach and spot + reach <= self.high


class Contracts:
    def __init__(self, ib: IB, strike_window_pct: float, em_multiple: float):
        self.ib = ib
        # The widest strike window, and the window of an expiration with no
        # expected move: ±this % of the spot
        self.strike_window_pct = strike_window_pct
        # Otherwise an expiration's window is ±this many of its expected moves
        self.em_multiple = em_multiple
        # The contracts IB qualified, by ticker
        self._underlyings: dict[str, Contract] = {}
        # By the underlying's conId: the session's band, and the regular
        # trading hours IB listed on that session's date
        self._bands: dict[int, _Band] = {}
        self._hours: dict[int, tuple[date, list[TradingSession]]] = {}

    async def underlying(self, symbol: str) -> Contract:
        """The index (SPX, NDX or RUT), stock or ETF a ticker names, asked of
        IB the first time only. Raises UnknownTicker if IB doesn't recognise
        it."""
        symbol = symbol.strip().upper()
        if symbol in self._underlyings:
            return self._underlyings[symbol]
        index = INDICES.get(symbol)
        unqualified = (
            Index(symbol, index.exchange, "USD") if index else Stock(symbol, "SMART", "USD")
        )
        [contract] = await self.ib.qualifyContractsAsync(unqualified)
        if contract is None:
            raise UnknownTicker(f"{symbol} is not a stock or ETF IB recognises")
        self._underlyings[symbol] = contract
        return contract

    async def _sessions(self, underlying: Contract, now: datetime) -> list[TradingSession]:
        """The regular trading sessions IB lists for the underlying, asked
        of IB once per New York date. Raises NoHours if IB answers with an
        error."""
        session_date = now.astimezone(ET).date()
        cached = self._hours.get(underlying.conId)
        if cached is not None and cached[0] == session_date:
            return cached[1]
        details = await self.ib.reqContractDetailsAsync(underlying)
        # ib_async answers an error with no details: asked for again next time
        if not details:
            raise NoHours(f"IB sent no regular hours for {underlying.symbol}")
        sessions = details[0].liquidSessions()
        self._hours[underlying.conId] = (session_date, sessions)
        return sessions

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
        sessions = await self._sessions(underlying, now)
        opened = [session.start for session in sessions if session.start <= now]
        if opened:
            return max(opened).astimezone(ET).date()
        today = now.astimezone(ET).date()
        if not sessions:
            return today
        return _weekday_before(today)

    async def last_close(self, underlying: Contract, now: datetime) -> datetime:
        """The close of the underlying's latest session to have closed by
        now, as IB lists its regular hours (liquidHours), so early on a half
        day; with none listed, 16:00 ET on the last weekday before today.
        Raises NoHours if IB answers with an error."""
        sessions = await self._sessions(underlying, now)
        closed = [session.end for session in sessions if session.end <= now]
        if closed:
            return max(closed)
        previous = _weekday_before(now.astimezone(ET).date())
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
        reaches past it. Raises UnknownTicker if IB lists no options on
        underlying."""
        # Half the widest strike window, in dollars
        reach = spot * self.strike_window_pct / 100
        band = self._bands.get(underlying.conId)
        # Fetched again if the window reaches past the band, as the spot nears its edge
        if band is None or band.session != session or not band.covers(spot, reach):
            band, listed = await self._fetch(underlying, session, spot, band_reach=2 * reach)
            # Unless IB failed to list an expiration: it's asked for again next time
            if listed:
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
    ) -> tuple[_Band, bool]:
        """The session's first two expirations, and their contracts whose
        strikes are within band_reach of spot; and whether IB listed the
        contracts of each expiration, as it answers an error with none."""
        chains = await self.ib.reqSecDefOptParamsAsync(
            underlying.symbol, "", underlying.secType, underlying.conId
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
                self.ib.reqContractDetailsAsync(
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
        contracts = [d.contract for ds in details for d in ds]
        band = _Band(
            session,
            expirations,
            _near(contracts, spot, band_reach),
            spot - band_reach,
            spot + band_reach,
        )
        return band, all(details)
