"""Test doubles for the IB connection seam.

FakeIB stands in for ib_async.IB: it records every connection it accepts
and, like the real one, emits disconnectedEvent when the connection ends,
whether we close it (disconnect) or TWS/Gateway goes away (drop). Ports
opens real listening sockets standing in for TWS/Gateway API ports.
"""

import asyncio
import socket

import pytest
from eventkit import Event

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
