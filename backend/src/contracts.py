"""The ticker typed in the UI, resolved to the contract IB knows, and the
option contracts of its strike window."""

import asyncio
from collections import defaultdict
from datetime import date, datetime
from typing import NamedTuple

from ib_async import IB, Contract, Option, Stock


class UnknownTicker(LookupError):
    pass


def ib_date(text: str) -> date:
    """A date as IB writes it: 20261022"""
    return datetime.strptime(text, "%Y%m%d").date()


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
        """The stock or ETF a ticker names. Raises UnknownTicker if IB
        doesn't recognise it."""
        symbol = symbol.strip().upper()
        [contract] = await self.ib.qualifyContractsAsync(Stock(symbol, "SMART", "USD"))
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
        # The trading classes listing each expiration (SPY also has 2SPY,
        # adjusted options on other dates)
        classes: dict[str, set[str]] = defaultdict(set)
        for chain in chains:
            if chain.exchange == "SMART" and chain.multiplier == "100":
                for expiration in chain.expirations:
                    classes[expiration].add(chain.tradingClass)
        expirations = sorted(e for e in classes if e >= f"{session:%Y%m%d}")[:2]
        if not expirations:
            raise UnknownTicker(f"{underlying.symbol} has no options IB lists")
        # One request lists an expiration's contracts: far quicker than
        # qualifying each strike, and IB only lists the strikes it has
        details = await asyncio.gather(
            *(
                self.ib.reqContractDetailsAsync(
                    Option(
                        underlying.symbol,
                        expiration,
                        exchange="SMART",
                        multiplier="100",
                        currency="USD",
                        tradingClass=trading_class,
                    )
                )
                for expiration in expirations
                for trading_class in sorted(classes[expiration])
            )
        )
        contracts = [d.contract for ds in details for d in ds]
        band = _Band(
            session, [ib_date(e) for e in expirations], _near(contracts, spot, band_reach)
        )
        return band, all(details)
