"""The HTTP and WebSocket API the frontend talks to."""

import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from .ib_conn import IbStatus, IBConnection


def status_message(ib_status: IbStatus) -> dict:
    return {"type": "status", "ib": ib_status}


async def receive_until_closed(websocket: WebSocket):
    with suppress(WebSocketDisconnect):
        while True:
            await websocket.receive_text()


def create_app(connection: IBConnection) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await connection.start()
        yield
        await connection.stop()

    app = FastAPI(title="trade-gamma", lifespan=lifespan)

    @app.get("/api/health")
    def health():
        return {"ib": connection.status}

    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        await websocket.accept()
        changes: asyncio.Queue[IbStatus] = asyncio.Queue()
        connection.on_status.append(changes.put_nowait)
        # Reading is how a closed client is noticed while nothing is sent
        closed = asyncio.create_task(receive_until_closed(websocket))
        try:
            await websocket.send_json(status_message(connection.status))
            while True:
                change = asyncio.create_task(changes.get())
                await asyncio.wait({change, closed}, return_when=asyncio.FIRST_COMPLETED)
                if closed.done():
                    change.cancel()
                    return
                await websocket.send_json(status_message(change.result()))
        except WebSocketDisconnect:
            pass
        finally:
            connection.on_status.remove(changes.put_nowait)
            closed.cancel()

    return app
