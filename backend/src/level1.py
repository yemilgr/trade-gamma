"""The market data line of each contract, shared by whoever needs it."""

from ib_async import IB, Contract, Ticker

def line_key(contract: Contract) -> str:
    """What a contract's line is kept by: an underlying's symbol, but an
    option's contract id, since it shares its underlying's symbol; a future
    month's is its contract id too, so that at a roll the new month gets a
    line of its own while the old one is still held (spec 71)."""
    if contract.secType == "OPT" and contract.conId:
        return f"OPT:{contract.conId}"
    if contract.secType == "FUT" and contract.conId:
        return f"FUT:{contract.conId}"
    return contract.symbol

def generic_ticks(contract: Contract) -> str:
    """The generic ticks of contract's line: an option's open interest
    (101), which the GEX needs, whoever opens the line."""
    return "101" if contract.secType == "OPT" else ""

class Level1Lines:
    """The one place that requests and cancels a market data line
    (`reqMktData`), of an underlying or an option: the spots, the charts, the
    dialogs' quotes, the GEX's batches and an order's quotes share it.
    ib_async keeps one Ticker and one request id per contract, so a second
    line would take over the first's: the first then stays open at IB, where
    it counts towards the lines' limit, with no way to cancel it, and the
    first holder's cancel ends the second's line. The first to hold a
    contract's line opens it and the last to release it cancels it."""

    def __init__(self, ib: IB):
        self.ib = ib
        self._holders: dict[str, int] = {}
        self._contracts: dict[str, Contract] = {}
        self._tickers: dict[str, Ticker] = {}

    def hold(self, contract: Contract) -> Ticker:
        """The ticker of contract's line, opened if nobody held it."""
        symbol = line_key(contract)
        if symbol not in self._holders:
            self._holders[symbol] = 0
            self._contracts[symbol] = contract
            self._tickers[symbol] = self.ib.reqMktData(contract, generic_ticks(contract))
        self._holders[symbol] += 1
        return self._tickers[symbol]

    def holds(self, contract: Contract) -> bool:
        """Whether contract's line is open: holding it opens none, and its
        ticker already has what IB sent."""
        return line_key(contract) in self._holders

    def release(self, contract: Contract):
        """Let go of contract's line, cancelling it with its last holder,
        unless the connection that held it has ended."""
        symbol = line_key(contract)
        self._holders[symbol] -= 1
        if self._holders[symbol]:
            return
        del self._holders[symbol], self._contracts[symbol], self._tickers[symbol]
        if self.ib.isConnected():
            self.ib.cancelMktData(contract)

    def ticker(self, symbol: str) -> Ticker | None:
        """The ticker of symbol's line (its bid/ask, among others), None if
        nobody holds it."""
        return self._tickers.get(symbol)

    def reopen(self) -> list[Ticker]:
        """Request every line again, once each: the connection that held
        them ended. Returns the new tickers."""
        for symbol, contract in self._contracts.items():
            self._tickers[symbol] = self.ib.reqMktData(contract, generic_ticks(contract))
        return list(self._tickers.values())
