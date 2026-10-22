"""Entry point: serve the API on 127.0.0.1, connected to TWS / IB Gateway."""

import asyncio
import logging

import uvicorn

from src.api import create_app
from src.config import Config
from src.ib_conn import IBConnection


async def serve(config: Config):
    # Built on the running loop, which ib_async and the API share
    app = create_app(IBConnection(config))
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="127.0.0.1",
            port=config.api_port,
            log_level=config.log_level.lower(),
            # A profile can take half a minute: shutting down cancels it
            # after this many seconds, and still disconnects from IB
            timeout_graceful_shutdown=5,
        )
    )
    await server.serve()


def main():
    config = Config.from_env()
    logging.basicConfig(
        level=config.log_level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    # ib_async's INFO logs every account position on connect
    if config.log_level != "DEBUG":
        logging.getLogger("ib_async").setLevel(logging.WARNING)
    asyncio.run(serve(config))


if __name__ == "__main__":
    main()
