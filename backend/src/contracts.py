"""The ticker typed in the UI, resolved to the contract IB knows."""

from ib_async import IB, Contract, Stock


class UnknownTicker(LookupError):
    pass


class Contracts:
    def __init__(self, ib: IB):
        self.ib = ib

    async def underlying(self, symbol: str) -> Contract:
        """The stock or ETF a ticker names. Raises UnknownTicker if IB
        doesn't recognise it."""
        symbol = symbol.strip().upper()
        [contract] = await self.ib.qualifyContractsAsync(Stock(symbol, "SMART", "USD"))
        if contract is None:
            raise UnknownTicker(f"{symbol} is not a stock or ETF IB recognises")
        return contract
