"""The spot: the underlying's price, streamed from IB."""

import math
import time
from datetime import UTC, datetime

from ib_async import IB, Contract, Ticker

from .answers import answered
from .futures import ticker_of
from .level1 import Level1Lines, line_key
from .models import iso_utc
from .options import greeks_of
from .streams import Stream

# IB's errors refusing market data the account has no subscription for:
# not subscribed (354, as for SPX, NDX and RUT without their index's data),
# or not for the API (10089, as for SPY before the open), in whole or in
# part (10090, 10091), and without delayed data either (10168)
NOT_SUBSCRIBED = frozenset({354, 10089, 10090, 10091, 10168})


class NotSubscribed(PermissionError):
    """IB refused market data the account has no subscription for."""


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


def quote_of(ticker: Ticker) -> tuple[float | None, float | None]:
    """The line's bid and ask, each None until IB sends it."""
    bid = ticker.bid if ticker.bid > 0 else None
    ask = ticker.ask if ticker.ask > 0 else None
    return bid, ask


def live_price(ticker: Ticker) -> float | None:
    """The price a trail follows and a waiting entry is judged by: the last, else the middle of the quote, never
    the close of another day. A last outside the quote is an old print (an
    option that has not traded for a while): the quote says where it is."""
    last = ticker.last if ticker.last > 0 else None
    bid, ask = quote_of(ticker)
    if bid and ask:
        return last if last and bid <= last <= ask else (bid + ask) / 2
    if last and bid:
        return max(last, bid)
    if last and ask:
        return min(last, ask)
    return last


async def current_spot(ib: IB, contract: Contract) -> float | None:
    """The spot now, from a one-off snapshot: ib_async keeps one request id
    per ticker and kind of request, so a second streaming line on contract
    would take over a SpotStream's, which could then never be cancelled.
    Raises NotSubscribed if IB refuses it, sending no price, and NoAnswer if
    it doesn't answer."""
    refusal: str | None = None

    def on_error(req_id: int, code: int, message: str, about: Contract | None):
        nonlocal refusal
        if code in NOT_SUBSCRIBED and about is not None and about.conId == contract.conId:
            refusal = f"Error {code}, {message}"

    ib.errorEvent += on_error
    try:
        [ticker] = await answered(ib.reqTickersAsync(contract), f"the price of {contract.symbol}")
    finally:
        ib.errorEvent -= on_error
    price = spot_price(ticker)
    if price is None and refusal:
        raise NotSubscribed(f"IB has no market data subscription for {contract.symbol}: {refusal}")
    return price


class SpotStream(Stream):
    """The spot of the underlying, from its shared Level 1 line: each change
    of it goes to every listener as a spot message. With con_id, it is the
    price of that contract (spec 31) instead, as a contract_spot message
    that says which by con_id, not by symbol, as no ticker's chart takes it."""

    def __init__(self, lines: Level1Lines, contract: Contract, con_id: int | None = None):
        super().__init__()
        self.lines = lines
        self.contract = contract
        self.con_id = con_id
        # The last spot message sent
        self._message: dict | None = None
        # When the line last changed price (time.monotonic), 0 if never
        self.heard = 0.0
        self._ticker = lines.hold(contract)
        self._ticker.updateEvent += self._on_update

    def catch_up(self) -> list[dict]:
        """The current spot."""
        return [self._message] if self._message else []

    def reopen(self):
        """Listen to the line's new ticker: the lines have been requested
        again."""
        self._ticker.updateEvent -= self._on_update
        self._ticker = self.lines.ticker(line_key(self.contract))
        self._ticker.updateEvent += self._on_update

    def close(self):
        """Let go of the line."""
        self._ticker.updateEvent -= self._on_update
        self.lines.release(self.contract)

    def _on_update(self, ticker: Ticker):
        price = spot_price(ticker)
        if price is None:
            return
        greeks = greeks_of(ticker) if self.con_id is not None else None
        last = self._message
        if last and price == last["price"] and greeks == last.get("greeks"):
            return
        self.heard = time.monotonic()
        ts = iso_utc(ticker.time or datetime.now(UTC))
        if self.con_id is not None:
            self._message = {
                "type": "contract_spot",
                "con_id": self.con_id,
                "price": price,
                "greeks": greeks,
                "ts": ts,
            }
        else:
            self._message = {
                "type": "spot",
                "symbol": ticker_of(self.contract),
                "price": price,
                "ts": ts,
            }
        self._send(self._message)
