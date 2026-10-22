"""The connection to TWS / IB Gateway."""

import asyncio
import logging
from collections.abc import Callable
from contextlib import suppress
from typing import Literal

from ib_async import IB
from ib_async.ib import StartupFetchNONE

from .config import Config

IbStatus = Literal["connected", "disconnected"]

# API ports probed on connect: TWS (paper, live), then IB Gateway (paper, live).
# Paper or live doesn't matter here: the dashboard only reads market data.
IB_PORTS = (7497, 7496, 4002, 4001)

# Seconds a port has to accept a TCP connection, and TWS to complete the API handshake
PROBE_TIMEOUT = 1.0
CONNECT_TIMEOUT = 10

# Seconds between failed connection attempts: doubling from the first, capped
FIRST_RETRY_WAIT = 1
MAX_RETRY_WAIT = 60

log = logging.getLogger(__name__)


async def port_listening(host: str, port: int, timeout: float) -> bool:
    """Whether something accepts TCP connections on host:port."""
    try:
        _, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port), timeout
        )
    except (OSError, asyncio.TimeoutError):
        return False
    writer.close()
    return True


class IBConnection:
    def __init__(self, config: Config, ib: IB | None = None, ports=IB_PORTS, sleep=None):
        self.config = config
        self.ib = ib or IB()
        # Candidate API ports, in the order they are preferred
        self.ports = tuple(ports)
        self._sleep = sleep or asyncio.sleep
        self.status: IbStatus = "disconnected"
        # Called with the new status each time it changes
        self.on_status: list[Callable[[IbStatus], None]] = []
        # Set when the current connection ends
        self._ended = asyncio.Event()
        # Set once the first connection attempt has finished, either way
        self._first_attempt_done = asyncio.Event()
        self._keeper: asyncio.Task | None = None
        self.ib.disconnectedEvent += self._on_disconnected

    async def start(self):
        """Keep connected in the background. Returns once the first attempt
        has finished, so the status is known."""
        self._keeper = asyncio.create_task(self.keep_connected())
        await self._first_attempt_done.wait()

    async def stop(self):
        """Stop reconnecting, then end the connection (ending it first would
        reconnect: ib_async's disconnect() fires disconnectedEvent too)."""
        if self._keeper:
            self._keeper.cancel()
            with suppress(asyncio.CancelledError):
                await self._keeper
        self.ib.disconnect()

    async def keep_connected(self):
        """Stay connected: whenever the connection ends, reconnect at once,
        then retry with doubling waits until an attempt succeeds."""
        while True:
            if self.status == "connected":
                await self._ended.wait()
            wait = FIRST_RETRY_WAIT
            while not await self.connect():
                await self._sleep(wait)
                wait = min(wait * 2, MAX_RETRY_WAIT)

    async def connect(self) -> bool:
        """Connect to the first candidate port that is listening."""
        try:
            return await self._connect()
        finally:
            self._first_attempt_done.set()

    def _set_status(self, status: IbStatus):
        if status == self.status:
            return
        self.status = status
        for listener in list(self.on_status):
            listener(status)

    def _on_disconnected(self):
        log.info("Disconnected from TWS/Gateway")
        self._set_status("disconnected")
        self._ended.set()

    async def _connect(self) -> bool:
        port = await self._discover_port()
        if port is None:
            return False
        try:
            await self.ib.connectAsync(
                self.config.ib_host,
                port,
                clientId=self.config.ib_client_id,
                timeout=CONNECT_TIMEOUT,
                readonly=True,
                fetchFields=StartupFetchNONE,
            )
        except Exception as error:
            # ib_async has already closed the socket it opened
            log.error(
                "TWS/Gateway on port %s refused client ID %s: %s",
                port,
                self.config.ib_client_id,
                str(error) or type(error).__name__,
            )
            return False
        log.info("Connected to TWS/Gateway on port %s", port)
        self._ended.clear()
        self._set_status("connected")
        return True

    async def _discover_port(self) -> int | None:
        host = self.config.ib_host
        listening = await asyncio.gather(
            *(port_listening(host, port, PROBE_TIMEOUT) for port in self.ports)
        )
        port = next((port for port, ok in zip(self.ports, listening) if ok), None)
        if port is None:
            tried = ", ".join(str(port) for port in self.ports)
            log.error("No TWS/Gateway API port listening on %s (tried %s)", host, tried)
        return port
