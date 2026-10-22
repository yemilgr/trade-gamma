"""Test doubles for the IB seam.

FakeIB stands in for ib_async.IB. It records every connection it accepts
and, like the real one, emits disconnectedEvent when the connection ends,
whether we close it (disconnect) or TWS/Gateway goes away (drop). It
qualifies contracts and serves historical bars and market data, recording
each request and the subscriptions still open, and tests stream new data
through it (update_bar, tick). Ports opens real listening sockets standing
in for TWS/Gateway API ports.
"""

import asyncio
import itertools
import socket
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from eventkit import Event
from ib_async import BarData, BarDataList, Ticker

from src.config import Config
from src.ib_conn import IBConnection


class FakeIB:
    def __init__(self):
        self.connected_port: int | None = None
        # (host, port, clientId) of every connection accepted, in order
        self.connections: list[tuple[str, int, int]] = []
        # How many of the next handshakes TWS rejects
        self.rejects = 0
        self.disconnectedEvent = Event("disconnectedEvent")
        # Symbols IB doesn't recognise: qualifyContractsAsync returns None for them
        self.unknown_symbols: set[str] = set()
        self._con_ids = itertools.count(1000)
        # The bars reqHistoricalDataAsync returns, and every request made
        self.session_bars: list[BarData] = []
        self.historical_requests: list[SimpleNamespace] = []
        # keepUpToDate subscriptions still open
        self.bar_streams: list[BarDataList] = []
        # While set, IB answers historical requests only once it's set too
        self.history_answer: asyncio.Event | None = None
        # Market data lines open, by symbol, and the symbol of every line requested
        self.market_data: dict[str, Ticker] = {}
        self.market_data_requests: list[str] = []

    async def connectAsync(self, host, port, clientId, timeout, **kwargs):
        if self.rejects:
            self.rejects -= 1
            raise ConnectionError(f"clientId {clientId} already in use?")
        self.connections.append((host, port, clientId))
        self.connected_port = port

    def disconnect(self):
        if self.connected_port is None:
            return
        self.connected_port = None
        self.disconnectedEvent.emit()

    def drop(self):
        """TWS/Gateway went away on its own (closed, or its daily restart)."""
        self.disconnect()

    # Contracts and market data
    async def qualifyContractsAsync(self, *contracts):
        qualified = []
        for contract in contracts:
            if contract.symbol in self.unknown_symbols:
                qualified.append(None)
                continue
            contract.conId = next(self._con_ids)
            qualified.append(contract)
        return qualified

    async def reqHistoricalDataAsync(
        self,
        contract,
        endDateTime,
        durationStr,
        barSizeSetting,
        whatToShow,
        useRTH,
        formatDate=1,
        keepUpToDate=False,
        **kwargs,
    ):
        request = SimpleNamespace(
            contract=contract,
            endDateTime=endDateTime,
            durationStr=durationStr,
            barSizeSetting=barSizeSetting,
            whatToShow=whatToShow,
            useRTH=useRTH,
            formatDate=formatDate,
            keepUpToDate=keepUpToDate,
        )
        self.historical_requests.append(request)
        bars = BarDataList(self.session_bars)
        bars.contract, bars.barSizeSetting = contract, barSizeSetting
        # Like ib_async, a subscription starts with the request, not the answer
        if keepUpToDate:
            self.bar_streams.append(bars)
        if self.history_answer:
            await self.history_answer.wait()
        return bars

    def cancelHistoricalData(self, bars):
        self.bar_streams.remove(bars)

    def update_bar(self, bars: BarDataList, bar: BarData):
        """IB updates a keepUpToDate subscription: bar is the one in progress,
        a new one if it starts later than the last."""
        new = not bars or bar.date > bars[-1].date
        if new:
            bars.append(bar)
        else:
            bars[-1] = bar
        bars.updateEvent.emit(bars, new)

    # Real ib_async keys tickers by hash(contract), which raises for a
    # contract without a conId, so market data needs a qualified contract.
    def reqMktData(self, contract, genericTickList="", snapshot=False, *args, **kwargs):
        hash(contract)
        self.market_data_requests.append(contract.symbol)
        ticker = self.market_data[contract.symbol] = Ticker(contract=contract)
        return ticker

    def cancelMktData(self, contract):
        del self.market_data[contract.symbol]

    def tick(self, symbol: str, at: datetime | None = None, **prices):
        """IB streams new prices on symbol's open market data line, at a
        time (now unless given)."""
        ticker = self.market_data[symbol]
        for field, value in prices.items():
            setattr(ticker, field, value)
        ticker.time = at or datetime.now(UTC)
        ticker.updateEvent.emit(ticker)


def bar(at: str, open: float, high: float, low: float, close: float) -> BarData:
    """A bar starting at an ISO-8601 UTC time, dated as with formatDate=2."""
    return BarData(
        date=datetime.fromisoformat(at), open=open, high=high, low=low, close=close
    )


class Ports:
    """Listening sockets standing in for TWS/Gateway API ports.

    Plain sockets rather than asyncio servers: the kernel completes the
    handshake for whichever event loop probes them (TestClient runs the
    app on its own loop, in another thread).
    """

    def __init__(self):
        self.sockets: dict[int, socket.socket] = {}

    def listen(self, port: int = 0) -> int:
        sock = socket.create_server(("127.0.0.1", port))
        port = sock.getsockname()[1]
        self.sockets[port] = sock
        return port

    def stop(self, port: int):
        self.sockets.pop(port).close()

    def free(self) -> int:
        """A port nothing listens on."""
        port = self.listen()
        self.stop(port)
        return port


@pytest.fixture
def ports():
    ports = Ports()
    yield ports
    for port in list(ports.sockets):
        ports.stop(port)


@pytest.fixture
def ib():
    return FakeIB()


@pytest.fixture
def waits():
    """Seconds the connection waited between attempts, in order."""
    return []


@pytest.fixture
def connection_to(ib, waits):
    """A new, not yet connected IBConnection to the given candidate ports,
    over FakeIB, whose waits between attempts are recorded instead of slept."""

    async def sleep(seconds):
        waits.append(seconds)
        await asyncio.sleep(0)

    def connection_to(*candidate_ports: int) -> IBConnection:
        return IBConnection(
            Config(ib_host="127.0.0.1", ib_client_id=11),
            ib=ib,
            ports=candidate_ports,
            sleep=sleep,
        )

    return connection_to


def errors(caplog) -> list[str]:
    """The ERROR messages logged so far."""
    return [r.getMessage() for r in caplog.records if r.levelname == "ERROR"]


@pytest.fixture
async def background():
    """Run coroutines as tasks for the test, cancelling what's left at the end."""
    tasks = []

    def background(coroutine):
        tasks.append(asyncio.create_task(coroutine))

    yield background
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def until(condition, timeout: float = 2.0):
    """Wait for condition() to hold, failing the test after timeout seconds."""
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.005)
