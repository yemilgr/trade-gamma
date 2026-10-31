"""Entry point: serve the API on 127.0.0.1, connected to TWS / IB Gateway."""

import asyncio
import logging
from pathlib import Path
from typing import Any

import uvicorn
from uvicorn.config import LOGGING_CONFIG

from src.api import create_app
from src.config import Config
from src.ib_conn import IBConnection


def server(
    config: Config,
    frontend: Path | None = None,
    log_config: dict[str, Any] | None = LOGGING_CONFIG,
) -> uvicorn.Server:
    """The API's server; the app is built when it starts serving, on the
    running loop, which ib_async and the API share. log_config None leaves
    uvicorn's logs to the root logger's handlers."""
    return uvicorn.Server(
        uvicorn.Config(
            lambda: create_app(IBConnection(config), frontend=frontend),
            factory=True,
            host="127.0.0.1",
            port=config.api_port,
            log_level=config.log_level.lower(),
            log_config=log_config,
            # A profile can take half a minute: shutting down cancels it
            # after this many seconds, and still disconnects from IB
            timeout_graceful_shutdown=5,
        )
    )


def setup_logging(config: Config, **handlers: Any):
    """The root logger at config's level; handlers are logging.basicConfig's
    (filename, stream…), stderr if none."""
    logging.basicConfig(
        level=config.log_level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        **handlers,
    )
    # ib_async's INFO logs every account position on connect
    if config.log_level != "DEBUG":
        logging.getLogger("ib_async").setLevel(logging.WARNING)


def main():
    config = Config.from_env()
    setup_logging(config)
    asyncio.run(server(config).serve())


if __name__ == "__main__":
    main()
