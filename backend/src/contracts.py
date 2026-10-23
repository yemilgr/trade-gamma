"""The ticker typed in the UI, resolved to the contract IB knows, and the
option contracts of its strike window."""

import asyncio
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import NamedTuple

from ib_async import IB, Contract, Index, Option, Stock


class _Index(NamedTuple):
    """Where IB lists an index whose options are profiled, and its series."""

    exchange: str
    # The trading class of its options settled at the close (PM); its
    # monthlies, named like the index, settle at the open (AM)
    pm_class: str


# The indices whose options are profiled, by symbol
INDICES = {
    "SPX": _Index("CBOE", "SPXW"),
    "NDX": _Index("NASDAQ", "NDXP"),
    "RUT": _Index("RUSSELL", "RUTW"),
}


class UnknownTicker(LookupError):
    pass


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


class StrikeWindow(NamedTuple):
    """The first two expirations on or after a session, and their option
    contracts whose strikes are within the strike window."""

    expirations: list[date]
    contracts: list[Contract]


class _Band(NamedTuple):
    """A session's expirations, and their contracts in a band around the spot."""

    session: date
    expirations: list[date]
    contracts: list[Contract]


class Contracts:
    def __init__(self, ib: IB, strike_window_pct: float):
        self.ib = ib
        self.strike_window_pct = strike_window_pct
        # By the underlying's conId
        self._bands: dict[int, _Band] = {}

    async def underlying(self, symbol: str) -> Contract:
        """The index (SPX, NDX or RUT), stock or ETF a ticker names. Raises
        UnknownTicker if IB doesn't recognise it."""
        symbol = symbol.strip().upper()
        index = INDICES.get(symbol)
        unqualified = (
            Index(symbol, index.exchange, "USD") if index else Stock(symbol, "SMART", "USD")
        )
        [contract] = await self.ib.qualifyContractsAsync(unqualified)
        if contract is None:
            raise UnknownTicker(f"{symbol} is not a stock or ETF IB recognises")
        return contract

    async def options(self, underlying: Contract, spot: float, session: date) -> StrikeWindow:
        """The calls and puts of the first two expirations on or after the
        session whose strikes are within the strike window of spot. They're
        fetched from IB once per session, in a band twice as wide. Raises
        UnknownTicker if IB lists no options on underlying."""
        # Half the strike window, in dollars
        reach = spot * self.strike_window_pct / 100
        band = self._bands.get(underlying.conId)
        if band is None or band.session != session:
            band, listed = await self._fetch(underlying, session, spot, band_reach=2 * reach)
            # Unless IB failed to list an expiration: it's asked for again next time
            if listed:
                self._bands[underlying.conId] = band
        return StrikeWindow(band.expirations, _near(band.contracts, spot, reach))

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
        band = _Band(session, expirations, _near(contracts, spot, band_reach))
        return band, all(details)
