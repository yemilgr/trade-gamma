"""The underlying's candles for the session, from IB's historical bars."""

import asyncio
import logging
from datetime import date
from typing import Literal

from ib_async import IB, BarData, BarDataList, Contract

from .streams import Stream

Interval = Literal["1m", "5m", "15m"]

log = logging.getLogger(__name__)

BAR_SIZES: dict[Interval, str] = {"1m": "1 min", "5m": "5 mins", "15m": "15 mins"}


def candle(bar: BarData) -> dict:
    """A bar as the chart draws it, timed by its start in Unix seconds. Its
    volume is None where IB has none: 0 for an index, -1 if unset."""
    return {
        "time": int(bar.date.timestamp()),
        "open": bar.open,
        "high": bar.high,
        "low": bar.low,
        "close": bar.close,
        "volume": bar.volume if bar.volume > 0 else None,
    }


async def _session_bars(
    ib: IB,
    contract: Contract,
    interval: Interval,
    keep_up_to_date: bool,
    session: date | None = None,
) -> BarDataList:
    # The session's close (the regular hours' last bar, early on a half day
    # too), or now
    end = f"{session:%Y%m%d} 16:00:00 US/Eastern" if session else ""
    # formatDate=2: bars dated in UTC, whatever TWS's time zone
    return await ib.reqHistoricalDataAsync(
        contract,
        endDateTime=end,
        durationStr="1 D",
        barSizeSetting=BAR_SIZES[interval],
        whatToShow="TRADES",
        useRTH=True,
        formatDate=2,
        keepUpToDate=keep_up_to_date,
    )


async def session_candles(
    ib: IB, contract: Contract, interval: Interval, session: date | None = None
) -> list[dict]:
    """The candles of a past session, or of the one in progress (or the last
    one) if none is given, regular trading hours only."""
    bars = await _session_bars(ib, contract, interval, keep_up_to_date=False, session=session)
    return [candle(bar) for bar in bars]


class CandleStream(Stream):
    """IB's bars for one (ticker, interval), kept up to date: each update of
    the candle in progress goes to every listener as a candle message."""

    def __init__(self, ib: IB, contract: Contract, interval: Interval):
        super().__init__()
        self.ib = ib
        self.symbol = contract.symbol
        self.interval = interval
        self.contract = contract
        self._bars: BarDataList | None = None
        self._closed = False
        self._opening = asyncio.create_task(self._open())

    async def _open(self):
        try:
            bars = await _session_bars(
                self.ib, self.contract, self.interval, keep_up_to_date=True
            )
        except ConnectionError as error:
            # Requested again when IB is back
            log.warning("No candles of %s this time: %s", self.symbol, error)
            return
        # The subscription starts with the request: closed before IB
        # answered, it can only be cancelled now
        if self._closed:
            self._cancel(bars)
            return
        self._bars = bars
        bars.updateEvent += self._on_update
        for message in self.catch_up():
            self._send(message)

    def catch_up(self) -> list[dict]:
        """The last two candles: a listener loaded the session's candles
        before subscribing, and since then the one in progress may have
        changed, or closed and been followed by a new one."""
        return [self._message(bar) for bar in (self._bars or [])[-2:]]

    def reopen(self):
        """Request the subscription again, dropping what's left of the one
        the ended connection held, and send the last two candles again."""
        self._opening.cancel()
        if self._bars is not None:
            self._bars.updateEvent -= self._on_update
            self._bars = None
        self._opening = asyncio.create_task(self._open())

    def close(self):
        """Cancel the subscription, now or as soon as IB answers."""
        self._closed = True
        if self._bars is not None:
            self._bars.updateEvent -= self._on_update
            self._cancel(self._bars)

    def _cancel(self, bars: BarDataList):
        # The connection that held it may have ended: IB forgot it
        if self.ib.isConnected():
            self.ib.cancelHistoricalData(bars)

    def _message(self, bar: BarData) -> dict:
        return {
            "type": "candle",
            "symbol": self.symbol,
            "interval": self.interval,
            "bar": candle(bar),
        }

    def _on_update(self, bars: BarDataList, has_new_bar: bool):
        self._send(self._message(bars[-1]))
