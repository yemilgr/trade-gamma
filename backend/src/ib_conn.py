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
Mode = Literal["paper", "live"]

# API ports probed on connect and the mode each serves: TWS (paper, live),
# then IB Gateway (paper, live). Paper and live both listening is refused.
IB_PORTS: dict[int, Mode] = {7497: "paper", 7496: "live", 4002: "paper", 4001: "live"}

# Seconds a port has to accept a TCP connection, and TWS to complete the API handshake
PROBE_TIMEOUT = 1.0
CONNECT_TIMEOUT = 10

# Seconds between failed connection attempts: doubling from the first, capped
FIRST_RETRY_WAIT = 1
MAX_RETRY_WAIT = 60

# Seconds reconnect_now() waits for an attempt: the probe and the handshake
RECONNECT_TIMEOUT = PROBE_TIMEOUT + CONNECT_TIMEOUT + 1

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


def account_mode(accounts: list[str]) -> Mode | None:
    """The mode IB account ids belong to: paper ids start with D (DU…, DF…).
    None with no accounts or when they disagree."""
    paper = [account.startswith("D") for account in accounts]
    if paper and all(paper):
        return "paper"
    if paper and not any(paper):
        return "live"
    return None


class IBConnection:
    def __init__(self, config: Config, ib: IB | None = None, ports=IB_PORTS, sleep=None):
        self.config = config
        self.ib = ib or IB()
        # Candidate API ports in the order they are preferred, each with its
        # mode (None for a plain sequence of ports: no mode to check)
        self.ports: dict[int, Mode | None] = (
            dict(ports) if isinstance(ports, dict) else dict.fromkeys(ports)
        )
        # The connected account's mode, None while disconnected
        self.mode: Mode | None = None
        self._sleep = sleep or asyncio.sleep
        self.status: IbStatus = "disconnected"
        # Called with the new status each time it changes
        self.on_status: list[Callable[[IbStatus], None]] = []
        # Set when the current connection ends
        self._ended = asyncio.Event()
        # Set once the first connection attempt has finished, either way
        self._first_attempt_done = asyncio.Event()
        self._keeper: asyncio.Task | None = None
        # Set by reconnect_now() to cut short the wait between attempts
        self._nudge = asyncio.Event()
        # Callers of reconnect_now() waiting for the next attempt to finish
        self._attempt_waiters: list[asyncio.Future] = []
        self.ib.disconnectedEvent += self._on_disconnected

    def apply(self, config: Config):
        """Use config from the next attempt on; a new host or client ID ends
        the connection, if any, so the keeper reconnects with them at once
        (failing, it retries as usual, and reconnect_now() still works)."""
        changed = (config.ib_host, config.ib_client_id) != (
            self.config.ib_host,
            self.config.ib_client_id,
        )
        self.config = config
        if not changed:
            return
        if self.status == "connected":
            self.ib.disconnect()
        else:
            self._nudge.set()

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
            while True:
                connected = await self.connect()
                self._attempt_finished()
                if connected:
                    break
                if await self._wait_to_retry(wait):
                    wait = FIRST_RETRY_WAIT
                else:
                    wait = min(wait * 2, MAX_RETRY_WAIT)

    async def reconnect_now(self) -> IbStatus:
        """Skip the wait before the next attempt and return the status once
        it has finished. Callers share an attempt; connected, it does nothing."""
        if self.status == "connected":
            return self.status
        waiter = asyncio.get_running_loop().create_future()
        self._attempt_waiters.append(waiter)
        self._nudge.set()
        try:
            await asyncio.wait_for(waiter, RECONNECT_TIMEOUT)
        except asyncio.TimeoutError:
            pass
        finally:
            if waiter in self._attempt_waiters:
                self._attempt_waiters.remove(waiter)
        return self.status

    def _attempt_finished(self):
        self._nudge.clear()
        for waiter in self._attempt_waiters:
            if not waiter.done():
                waiter.set_result(None)
        self._attempt_waiters.clear()

    async def _wait_to_retry(self, wait: float) -> bool:
        """Wait before the next attempt; whether reconnect_now() cut it short."""
        sleeping = asyncio.ensure_future(self._sleep(wait))
        nudged = asyncio.ensure_future(self._nudge.wait())
        try:
            await asyncio.wait({sleeping, nudged}, return_when=asyncio.FIRST_COMPLETED)
            return nudged.done()
        finally:
            sleeping.cancel()
            nudged.cancel()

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
        if status == "disconnected":
            self.mode = None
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
        expected = self.ports[port]
        accounts = self.ib.managedAccounts()
        actual = account_mode(accounts)
        if expected is not None and actual != expected:
            # The port's mode is only a convention (TWS lets you change it);
            # the account ids are IB's own word on paper vs live.
            self.ib.disconnect()
            log.error(
                "Port %s should serve a %s account but serves %s; disconnected",
                port,
                expected,
                ", ".join(accounts) or "none",
            )
            return False
        self.mode = actual
        log.info("Connected to TWS/Gateway on port %s (%s)", port, actual)
        self._ended.clear()
        self._set_status("connected")
        return True

    async def _discover_port(self) -> int | None:
        host = self.config.ib_host
        listening = await asyncio.gather(
            *(port_listening(host, port, PROBE_TIMEOUT) for port in self.ports)
        )
        up = [port for port, ok in zip(self.ports, listening) if ok]
        if not up:
            tried = ", ".join(str(port) for port in self.ports)
            log.error("No TWS/Gateway API port listening on %s (tried %s)", host, tried)
            return None
        if len({self.ports[port] for port in up}) > 1:
            listed = ", ".join(f"{port} ({self.ports[port]})" for port in up)
            log.error(
                "Paper and live API ports are both listening on %s: %s. "
                "Close one and reconnect",
                host,
                listed,
            )
            return None
        return up[0]
