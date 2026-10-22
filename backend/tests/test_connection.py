"""Connecting to whichever TWS/Gateway API port is listening, and staying connected."""

from conftest import errors, until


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
