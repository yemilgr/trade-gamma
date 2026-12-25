"""Connecting to whichever TWS/Gateway API port is listening, and staying connected."""

import asyncio
from datetime import datetime

import pytest
from conftest import errors, until

from src.config import Config
from src.ib_conn import IBConnection, ib_end_time, make_ib
from src.models import ET


async def test_connects_with_its_client_id_to_the_first_port_that_listens(
    connection_to, ib, ports
):
    closed, first, second = ports.free(), ports.listen(), ports.listen()
    connection = connection_to(closed, first, second)

    assert await connection.connect()

    assert ib.connections == [("127.0.0.1", first, 11)]
    assert connection.status == "connected"


async def test_fails_naming_the_host_and_ports_tried_when_none_listens(
    connection_to, ib, ports, caplog
):
    paper, live = ports.free(), ports.free()
    connection = connection_to(paper, live)

    assert not await connection.connect()

    assert ib.connections == []
    assert connection.status == "disconnected"
    [error] = errors(caplog)
    assert "127.0.0.1" in error and str(paper) in error and str(live) in error


async def test_retries_with_doubling_waits_up_to_60s_until_tws_listens(
    connection_to, ib, ports, waits, background
):
    port = ports.free()
    connection = connection_to(port)

    background(connection.keep_connected())
    await until(lambda: len(waits) >= 8)
    ports.listen(port)  # TWS starts
    await until(lambda: connection.status == "connected")

    assert waits[:6] == [1, 2, 4, 8, 16, 32]
    assert set(waits[6:]) == {60}
    assert ib.connections == [("127.0.0.1", port, 11)]


async def test_reconnects_on_its_own_when_tws_drops_waiting_from_1s_again(
    connection_to, ib, ports, waits, background
):
    port = ports.free()
    connection = connection_to(port)
    background(connection.keep_connected())
    await until(lambda: len(waits) >= 3)
    ports.listen(port)
    await until(lambda: connection.status == "connected")
    waits.clear()

    ports.stop(port)
    ib.drop()  # TWS closes, e.g. its daily restart

    assert connection.status == "disconnected"
    await until(lambda: len(waits) >= 2)
    ports.listen(port)
    await until(lambda: connection.status == "connected")
    assert waits[:2] == [1, 2]
    assert len(ib.connections) == 2


async def test_keeps_retrying_while_tws_rejects_the_handshake(
    connection_to, ib, ports, waits, background, caplog
):
    port = ports.listen()
    ib.rejects = 2  # e.g. another API client holds client ID 11
    connection = connection_to(port)

    background(connection.keep_connected())
    await until(lambda: connection.status == "connected")

    assert waits == [1, 2]
    first, second = errors(caplog)
    assert str(port) in first and "already in use" in first


async def test_tells_its_listeners_each_time_the_status_changes(
    connection_to, ib, ports, waits, background
):
    port = ports.listen()
    connection = connection_to(port)
    seen = []
    connection.on_status.append(seen.append)

    background(connection.keep_connected())
    await until(lambda: connection.status == "connected")
    ports.stop(port)
    ib.drop()
    await until(lambda: len(waits) >= 2)  # failed attempts change nothing
    ports.listen(port)
    await until(lambda: len(seen) == 3)

    assert seen == ["connected", "disconnected", "connected"]


class Gate:
    """A sleep that waits until released, recording the waits asked for."""

    def __init__(self):
        self.waits = []
        self._release = asyncio.Event()

    async def sleep(self, seconds):
        self.waits.append(seconds)
        await self._release.wait()


@pytest.fixture
def gated(ib, ports):
    gate = Gate()

    def make(port):
        connection = IBConnection(
            Config(ib_host="127.0.0.1", ib_client_id=11),
            ib=ib,
            ports=(port,),
            sleep=gate.sleep,
        )
        return connection, gate

    return make


async def test_reconnect_now_skips_the_wait_and_connects(gated, ib, ports, background):
    port = ports.free()
    connection, gate = gated(port)
    background(connection.keep_connected())
    await until(lambda: gate.waits == [1])
    ports.listen(port)  # TWS starts, during the wait

    assert await connection.reconnect_now() == "connected"
    assert len(ib.connections) == 1


async def test_reconnect_now_reports_a_failed_attempt_and_restarts_the_backoff(
    gated, ports, background
):
    port = ports.free()
    connection, gate = gated(port)
    background(connection.keep_connected())
    await until(lambda: gate.waits == [1])

    assert await connection.reconnect_now() == "disconnected"
    await until(lambda: len(gate.waits) == 2)
    assert gate.waits == [1, 1]


async def test_concurrent_reconnects_share_one_attempt(gated, ib, ports, background):
    port = ports.free()
    connection, gate = gated(port)
    background(connection.keep_connected())
    await until(lambda: gate.waits == [1])
    ports.listen(port)

    first, second = await asyncio.gather(
        connection.reconnect_now(), connection.reconnect_now()
    )

    assert (first, second) == ("connected", "connected")
    assert len(ib.connections) == 1


async def test_reconnect_now_does_nothing_while_connected(connection_to, ib, ports):
    connection = connection_to(ports.listen())
    assert await connection.connect()

    assert await connection.reconnect_now() == "connected"
    assert len(ib.connections) == 1


async def test_connects_not_read_only(connection_to, ib, ports):
    connection = connection_to(ports.listen())

    assert await connection.connect()

    assert ib.connect_kwargs.get("readonly") is not True


async def test_refuses_to_connect_with_a_paper_and_a_live_port_listening(
    connection_to, ib, ports, caplog
):
    paper, live = ports.listen(), ports.listen()
    connection = connection_to({paper: "paper", live: "live"})

    assert not await connection.connect()

    assert ib.connections == []
    assert connection.status == "disconnected"
    [error] = errors(caplog)
    assert str(paper) in error and str(live) in error
    assert "paper" in error and "live" in error


async def test_two_paper_ports_listening_connect_to_the_first(connection_to, ib, ports):
    first, second = ports.listen(), ports.listen()
    connection = connection_to({first: "paper", second: "paper"})

    assert await connection.connect()

    assert ib.connections == [("127.0.0.1", first, 11)]


async def test_a_live_port_serving_a_paper_account_disconnects(
    connection_to, ib, ports, caplog
):
    port = ports.listen()
    ib.accounts = ["DU815011"]
    connection = connection_to({port: "live"})

    assert not await connection.connect()

    assert connection.status == "disconnected"
    assert connection.mode is None
    assert ib.connected_port is None
    [error] = errors(caplog)
    assert str(port) in error and "DU815011" in error


async def test_a_paper_port_serving_a_live_account_disconnects(
    connection_to, ib, ports
):
    port = ports.listen()
    ib.accounts = ["U1234567"]
    connection = connection_to({port: "paper"})

    assert not await connection.connect()
    assert connection.status == "disconnected"


async def test_a_matching_port_and_account_exposes_the_mode(connection_to, ib, ports):
    port = ports.listen()
    ib.accounts = ["U1234567"]
    connection = connection_to({port: "live"})

    assert await connection.connect()

    assert connection.mode == "live"
    assert connection.status == "connected"


async def test_keeps_retrying_after_a_guard_refusal(
    connection_to, ib, ports, waits, background
):
    paper, live = ports.listen(), ports.listen()
    connection = connection_to({paper: "paper", live: "live"})

    background(connection.keep_connected())
    await until(lambda: len(waits) >= 2)
    assert connection.status == "disconnected"
    ports.stop(live)  # the user closes the live one
    await until(lambda: connection.status == "connected")

    assert ib.connections == [("127.0.0.1", paper, 11)]
    assert connection.mode == "paper"


@pytest.mark.parametrize(
    ("at", "sent"),
    [
        # 16:00 ET is 20:00 UTC in summer time and 21:00 UTC in winter
        (datetime(2026, 10, 2, 16, tzinfo=ET), "20261002-20:00:00"),
        (datetime(2026, 12, 18, 16, tzinfo=ET), "20261218-21:00:00"),
    ],
)
def test_a_historical_request_ends_at_an_instant_written_in_utc(at, sent):
    # IB refuses "20261002 16:00:00 US/Eastern" for SPX with error 10314
    assert ib_end_time(at) == sent


async def test_upstream_outage_and_recovery_with_data_maintained(connection_to, ib):
    connection = connection_to()
    changes = []
    connection.on_connectivity.append(changes.append)
    ib.errorEvent.emit(-1, 1100, "lost", None)
    ib.errorEvent.emit(-1, 1100, "lost", None)
    assert not ib.upstream_available
    ib.errorEvent.emit(-1, 1102, "maintained", None)
    assert ib.upstream_available
    assert changes == [False, True]


async def test_recovery_does_not_ask_for_the_account_summary():
    ib = make_ib()
    sent = []
    ib.client.getReqId = lambda: 1
    ib.client.reqAccountSummary = lambda *args: sent.append(args)
    ib.errorEvent.emit(-1, 1102, "maintained", None)
    await asyncio.sleep(0)
    assert sent == []


def test_upstream_outage_is_reported_by_health_and_ib_requests_are_unavailable(serve, ports, ib):
    with serve(ports.listen()) as client:
        assert client.get("/api/health").json()["ib"] == "connected"
        client.portal.call(ib.errorEvent.emit, -1, 1100, "lost", None)
        assert client.get("/api/health").json()["ib"] == "disconnected"
        assert client.get("/api/market-hours").status_code == 503
        client.portal.call(ib.errorEvent.emit, -1, 1102, "maintained", None)
        assert client.get("/api/health").json()["ib"] == "connected"
        assert len(ib.connections) == 1


async def test_upstream_recovery_with_data_lost_reconnects(connection_to, ib, ports):
    connection = connection_to(ports.listen())
    await connection.connect()
    ib.errorEvent.emit(-1, 1100, "lost", None)
    ib.errorEvent.emit(-1, 1101, "data lost", None)
    assert connection.status == "disconnected"
    await connection.connect()
    assert connection.status == "connected"
    assert len(ib.connections) == 2
