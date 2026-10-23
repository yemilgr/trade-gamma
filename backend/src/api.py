"""The HTTP and WebSocket API the frontend talks to."""

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

from . import gex
from .candles import BAR_SIZES, Interval, session_candles
from .chain import Chain, NoSpot
from .contracts import Contracts, UnknownTicker
from .ib_conn import IbStatus, IBConnection
from .spot import NotSubscribed
from .streams import Listener
from .subscriptions import Subscriptions

log = logging.getLogger(__name__)


def status_message(ib_status: IbStatus) -> dict:
    return {"type": "status", "ib": ib_status}


async def receive_subscriptions(
    websocket: WebSocket, subscriptions: Subscriptions, client: Listener
):
    """Watch what each subscribe message from client asks for, until it closes."""
    with suppress(WebSocketDisconnect):
        while True:
            message = await websocket.receive_json()
            if message.get("type") != "subscribe":
                continue
            symbol, interval = message.get("symbol"), message.get("interval")
            if not isinstance(symbol, str) or interval not in BAR_SIZES:
                log.warning("Ignoring an invalid subscribe message: %s", message)
                continue
            try:
                await subscriptions.subscribe(client, symbol, interval)
            except (UnknownTicker, ConnectionError) as error:
                log.warning("Not subscribing to %s: %s", symbol, error)


def create_app(connection: IBConnection) -> FastAPI:
    config = connection.config
    contracts = Contracts(connection.ib, config.gex_strike_window_pct)
    subscriptions = Subscriptions(connection.ib, contracts)
    chain = Chain(connection.ib, contracts, config.gex_batch_size, config.gex_batch_timeout)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await connection.start()
        yield
        await connection.stop()

    app = FastAPI(title="trade-gamma", lifespan=lifespan)

    @app.exception_handler(UnknownTicker)
    def unknown_ticker(request: Request, error: UnknownTicker):
        return JSONResponse({"error": str(error)}, status_code=404)

    @app.exception_handler(NoSpot)
    def no_spot(request: Request, error: NoSpot):
        return JSONResponse({"error": str(error)}, status_code=503)

    @app.exception_handler(NotSubscribed)
    def not_subscribed(request: Request, error: NotSubscribed):
        return JSONResponse({"error": str(error)}, status_code=403)

    @app.get("/api/health")
    def health():
        return {"ib": connection.status}

    @app.get("/api/candles/{symbol}")
    async def candles(symbol: str, interval: Interval = "5m"):
        contract = await contracts.underlying(symbol)
        return await session_candles(connection.ib, contract, interval)

    @app.get("/api/profile/{symbol}")
    async def profile(symbol: str):
        return gex.profile(await chain.snapshot(symbol))

    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        await websocket.accept()
        # Every message for this client: status changes, spot and candles
        outbox: asyncio.Queue[dict] = asyncio.Queue()
        send = outbox.put_nowait

        def on_status(ib_status: IbStatus):
            send(status_message(ib_status))

        connection.on_status.append(on_status)
        send(status_message(connection.status))
        # Reading is also how a closed client is noticed while nothing is sent
        closed = asyncio.create_task(
            receive_subscriptions(websocket, subscriptions, send)
        )
        try:
            while True:
                message = asyncio.create_task(outbox.get())
                await asyncio.wait({message, closed}, return_when=asyncio.FIRST_COMPLETED)
                if closed.done():
                    message.cancel()
                    return
                await websocket.send_json(message.result())
        except WebSocketDisconnect:
            pass
        finally:
            connection.on_status.remove(on_status)
            closed.cancel()
            subscriptions.unsubscribe(send)

    return app
