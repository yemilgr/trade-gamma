"""IB's search for the tickers that match what's typed: those the dashboard
profiles, a US stock or ETF with options, one of its indices, or a futures
product of CME Group in USD (spec 71), which IB lists as an IND with FUT among
its derivatives."""

import asyncio
from dataclasses import dataclass
from typing import Literal

from ib_async import IB, ContFuture

from .answers import answered
from .contracts import INDICES
from .futures import EXCHANGES, SUFFIX

# A stock or ETF (IB lists both as STK), an index, or a continuous future
Kind = Literal["stock", "index", "future"]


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
        futures = await self._futures(found)
        return [*matches.values(), *futures]

    async def _futures(self, found) -> list[Match]:
        """The continuous futures of the products in IB's answer: each IND with
        FUT among its derivatives, on an exchange of CME Group and in USD, once
        per root and exchange, if its ContFuture qualifies (SPXESUP passes the
        rest and its root may not be its symbol). Raises NoAnswer if IB doesn't
        qualify them."""
        products: dict[tuple[str, str], str] = {}
        for description in found:
            contract = description.contract
            if (
                contract
                and contract.secType == "IND"
                and contract.currency == "USD"
                and contract.primaryExchange in EXCHANGES
                and "FUT" in description.derivativeSecTypes
            ):
                products.setdefault(
                    (contract.symbol, contract.primaryExchange), contract.description
                )
        if not products:
            return []
        qualified = await answered(
            self.ib.qualifyContractsAsync(
                *(ContFuture(root, exchange, currency="USD") for root, exchange in products)
            ),
            "which futures the search found are",
        )
        return [
            Match(f"{root}{SUFFIX}", name, "future", exchange)
            for ((root, exchange), name), contract in zip(products.items(), qualified)
            if contract is not None and contract.conId
        ]
