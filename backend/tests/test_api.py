"""How the API reports the IB connection: /api/health and /ws status messages."""

import pytest
from fastapi.testclient import TestClient

from src.api import create_app


@pytest.fixture
def serve(connection_to):
    """A TestClient for the app, connecting over FakeIB to the given ports."""

    def serve(*ports: int) -> TestClient:
        return TestClient(create_app(connection_to(*ports)))

    return serve


def test_health_reports_ib_disconnected_while_nothing_listens(serve, ports):
    with serve(ports.free()) as client:
        assert client.get("/api/health").json() == {"ib": "disconnected"}


def test_health_reports_ib_connected_while_tws_listens(serve, ports):
    with serve(ports.listen()) as client:
        assert client.get("/api/health").json() == {"ib": "connected"}


def test_ws_sends_the_ib_status_as_soon_as_a_client_connects(serve, ports):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        assert ws.receive_json() == {"type": "status", "ib": "connected"}


def test_ws_sends_the_new_status_each_time_ib_drops_or_comes_back(serve, ports, ib):
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()

        client.portal.call(ib.drop)  # on the app's event loop, as IB would

        assert ws.receive_json() == {"type": "status", "ib": "disconnected"}
        # TWS is still listening, so the backend reconnects on its own
        assert ws.receive_json() == {"type": "status", "ib": "connected"}
