"""IB's search for the tickers that match what's typed: those the dashboard
profiles, a US stock or ETF with options, or one of its indices."""

import asyncio
from dataclasses import dataclass
from typing import Literal

from ib_async import IB

from .contracts import INDICES

# A stock or ETF (IB lists both as STK), or an index
Kind = Literal["stock", "index"]


@dataclass(frozen=True)
class Match:
    """A ticker that matches what's typed, with its name and primary exchange."""

    symbol: str
    name: str
    kind: Kind
    exchange: str


class Search:
    def __init__(self, ib: IB):
        self.ib = ib
        # IB takes no new search until it has answered the one before
        self._asking = asyncio.Lock()

    async def find(self, query: str) -> list[Match]:
        """The tickers whose symbol or name matches query, as IB finds them,
        after the indices whose symbol starts with it. A ConnectionError if
        IB doesn't answer (ib_async gives up after 4 s)."""
        query = query.strip()
        if not query:
            return []
        async with self._asking:
            found = await self.ib.reqMatchingSymbolsAsync(query)
        if found is None:
            raise ConnectionError(f"IB didn't answer the search for {query!r}")
        # Each symbol once, as IB first lists it
        matches: dict[str, Match] = {
            symbol: Match(symbol, index.name, "index", index.exchange)
            for symbol, index in INDICES.items()
            if symbol.startswith(query.upper())
        }
        for description in found:
            contract = description.contract
            if (
                contract
                and contract.secType == "STK"
                and contract.currency == "USD"
                and "OPT" in description.derivativeSecTypes
            ):
                matches.setdefault(
                    contract.symbol,
                    Match(contract.symbol, contract.description, "stock", contract.primaryExchange),
                )
        return list(matches.values())
