"""The spot: the underlying's price, streamed from IB."""

import math
from datetime import UTC, datetime

from ib_async import IB, Contract, Ticker

from .models import iso_utc
from .streams import Stream


def _known(price: float) -> bool:
    # Unset prices are NaN; IB sends -1 for a price it doesn't have
    return not math.isnan(price) and price > 0


def spot_price(ticker: Ticker) -> float | None:
    """The last price, else the bid/ask midpoint, else the close; None
    until IB has sent any of them."""
    if _known(ticker.last):
        return ticker.last
    if ticker.hasBidAsk():
        return ticker.midpoint()
    if _known(ticker.close):
        return ticker.close
    return None


async def current_spot(ib: IB, contract: Contract) -> float | None:
    """The spot now, from a one-off snapshot: ib_async keeps one request id
    per ticker and kind of request, so a second streaming line on contract
    would take over a SpotStream's, which could then never be cancelled."""
    [ticker] = await ib.reqTickersAsync(contract)
    return spot_price(ticker)


class SpotStream(Stream):
    """One market data line on the underlying: each change of the spot goes
    to every listener as a spot message."""

    def __init__(self, ib: IB, contract: Contract):
        super().__init__()
        self.ib = ib
        self.contract = contract
        # The last spot message sent
        self._message: dict | None = None
        self._ticker = ib.reqMktData(contract)
        self._ticker.updateEvent += self._on_update

    def catch_up(self) -> list[dict]:
        """The current spot."""
        return [self._message] if self._message else []

    def close(self):
        """Cancel the market data line."""
        self._ticker.updateEvent -= self._on_update
        self.ib.cancelMktData(self.contract)

    def _on_update(self, ticker: Ticker):
        price = spot_price(ticker)
        if price is None or (self._message and price == self._message["price"]):
            return
        self._message = {
            "type": "spot",
            "symbol": self.contract.symbol,
            "price": price,
            "ts": iso_utc(ticker.time or datetime.now(UTC)),
        }
        self._send(self._message)
