"""Entry point: serve the API on 127.0.0.1, connected to TWS / IB Gateway."""

import argparse
import asyncio
import logging
from pathlib import Path
from typing import Any

import uvicorn
from uvicorn.config import LOGGING_CONFIG

from src.api import create_app
from src.config import Config
from src.ib_conn import IBConnection
from src.logbuffer import UVICORN_LOGGERS, CancelledQueryFilter, FutureDiscoveryFilter, InternalHistoryFilter, LateAnswerFilter, LogBuffer

# The backend's logs, kept for the logs panel (spec 47)
LOGS = LogBuffer()


def attach_logs() -> LogBuffer:
    """LOGS on the root logger and on uvicorn's (they don't propagate, and
    its log_config sets its handlers up when the server starts)."""
    LOGS.attach()
    LOGS.attach(*UVICORN_LOGGERS)
    return LOGS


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
            lambda: create_app(IBConnection(config), frontend=frontend, logs=attach_logs()),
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
    logging.getLogger("ib_async.wrapper").addFilter(CancelledQueryFilter())
    logging.getLogger("ib_async.wrapper").addFilter(FutureDiscoveryFilter())
    logging.getLogger("ib_async.wrapper").addFilter(InternalHistoryFilter())
    logging.getLogger("ib_async.ib").addFilter(FutureDiscoveryFilter())
    logging.getLogger("ib_async.Decoder").addFilter(LateAnswerFilter())
    # ib_async's INFO logs every account position on connect
    # LOGS keeps every record while the panel watches: the console's handlers
    # keep config's level
    LOGS.attach()
    LOGS.apply_levels(config.log_level)
    for warning in config.env_warnings:
        logging.getLogger("config").warning("%s", warning)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--frontend",
        type=Path,
        metavar="DIR",
        help="also serve the built frontend in DIR (frontend/dist) at /",
    )
    args = parser.parse_args()
    frontend = args.frontend.resolve() if args.frontend else None
    if frontend is not None and not (frontend / "index.html").is_file():
        parser.error(f"{frontend} has no index.html: run `npm run build` in frontend")
    config = Config.from_env()
    setup_logging(config)
    asyncio.run(server(config, frontend).serve())


if __name__ == "__main__":
    main()
