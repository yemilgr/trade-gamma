"""The backend's logs kept in memory, for the logs panel (spec 47, ADR 0016)."""

import asyncio
import logging
from collections import deque
from collections.abc import Callable
from threading import RLock

# Records kept, and the longest message of one
CAPACITY = 2000
MAX_MESSAGE = 4000
# Records of a burst go out together, this many seconds after the first
BATCH_SECONDS = 0.1
# The loggers uvicorn keeps handlers of its own on (they don't propagate)
UVICORN_LOGGERS = ("uvicorn", "uvicorn.error", "uvicorn.access")

Listener = Callable[[dict], None]


class CancelledQueryFilter(logging.Filter):
    """IB answers each cancelHistoricalData with "Error 162 … query
    cancelled", which ib_async logs as an ERROR; it's the echo of our own
    cancel (a ticker or interval change), so it goes down to DEBUG. Any other
    162 (IB refusing a query) stays an error."""

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if (
            record.levelno > logging.DEBUG
            and message.startswith("Error 162,")
            and "query cancelled" in message
        ):
            record.levelno = logging.DEBUG
            record.levelname = "DEBUG"
        return True


class FutureDiscoveryFilter(logging.Filter):
    """An exchange probe can legitimately return no continuous contract."""

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if "ContFuture(" in message and (
            message.startswith("Error 200,") or message.startswith("Unknown contract:")
        ):
            record.levelno = logging.DEBUG
            record.levelname = "DEBUG"
        return True


class InternalHistoryFilter(logging.Filter):
    """An empty TRIN history is handled by the internal recorder and backoff."""

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if (message.startswith("Error 162,") and "HMDS query returned no data" in message
                and ("TRIN-NYSE@NYSE" in message or "TRIN-NASD@NASDAQ" in message)):
            record.levelno = logging.DEBUG
            record.levelname = "DEBUG"
        return True


class LateAnswerFilter(logging.Filter):
    """After IB drops and comes back (Error 1100, then 1102) it can answer
    requests ib_async already ended: for a contract's details (message 10) the
    decoder's `self._results[reqId]` is a KeyError, which it logs as an ERROR
    with the whole message. The answer is dropped, as `answers.answered`
    says, so it goes down to DEBUG. Any other decoder error stays an error."""

    def filter(self, record: logging.LogRecord) -> bool:
        if (
            record.levelno > logging.DEBUG
            and record.getMessage().startswith("Error handling fields: ['10',")
            and record.exc_info
            and record.exc_info[0] is KeyError
        ):
            record.levelno = logging.DEBUG
            record.levelname = "DEBUG"
        return True


class LogBuffer(logging.Handler):
    """A handler that keeps the last CAPACITY records and tells the listeners
    (the pages watching the logs) of each burst of new ones.

    While at least one page watches, the root logger goes down to DEBUG so
    the panel shows them; the other handlers (the console) stay at the
    configured level."""

    def __init__(self, capacity: int = CAPACITY, batch_seconds: float = BATCH_SECONDS):
        super().__init__(level=logging.DEBUG)
        self.entries: deque[dict] = deque(maxlen=capacity)
        self.batch_seconds = batch_seconds
        self.base_level: int | str = logging.INFO
        self.watchers: list[Listener] = []
        self._next_id = 1
        self._pending: list[dict] = []
        self._scheduled = False
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock = RLock()

    def attach(self, *names: str):
        """Handle the records of the named loggers (the root's if none),
        once."""
        for name in names or ("",):
            logger = logging.getLogger(name)
            if self not in logger.handlers:
                logger.addHandler(self)

    def detach(self, *names: str):
        for name in names or ("",):
            logging.getLogger(name).removeHandler(self)

    def emit(self, record: logging.LogRecord):
        try:
            message = record.getMessage()
            if record.exc_info:
                message += "\n" + logging.Formatter().formatException(record.exc_info)
        except Exception:  # a bad format string must not break the caller
            message = str(record.msg)
        entry = {
            "ts": int(record.created * 1000),
            "level": record.levelname,
            "logger": record.name,
            "message": message[:MAX_MESSAGE],
        }
        with self._lock:
            entry["id"] = self._next_id
            self._next_id += 1
            self.entries.append(entry)
            if not self.watchers or self._loop is None:
                return
            self._pending.append(entry)
            if self._scheduled:
                return
            self._scheduled = True
            loop = self._loop
        # Records come from any thread
        try:
            loop.call_soon_threadsafe(loop.call_later, self.batch_seconds, self._flush)
        except RuntimeError:  # the loop is closed
            with self._lock:
                self._scheduled = False

    def _flush(self):
        with self._lock:
            batch, self._pending = self._pending, []
            self._scheduled = False
            listeners = list(self.watchers)
        if batch:
            for send in listeners:
                send({"type": "logs", "entries": batch, "reset": False})

    def since(self, after: int = 0, level: str | None = None) -> list[dict]:
        """The kept records with an id over after, from level up."""
        floor = logging.getLevelName(level.upper()) if level else logging.NOTSET
        if not isinstance(floor, int):
            floor = logging.NOTSET
        with self._lock:
            return [
                entry
                for entry in self.entries
                if entry["id"] > after and logging.getLevelName(entry["level"]) >= floor
            ]

    def clear(self):
        with self._lock:
            self.entries.clear()
            self._pending.clear()

    def watch(self, send: Listener):
        """Send the kept records, then each new one, to send."""
        with self._lock:
            if send in self.watchers:
                return
            self._loop = asyncio.get_running_loop()
            self.watchers.append(send)
            first = [entry for entry in self.entries]
        send({"type": "logs", "entries": first, "reset": True})
        self.apply_levels()

    def unwatch(self, send: Listener):
        with self._lock:
            if send not in self.watchers:
                return
            self.watchers.remove(send)
        self.apply_levels()

    def apply_levels(self, base: int | str | None = None):
        """The root logger at the configured level, or DEBUG while the logs
        are watched; every other handler at the configured level. ib_async's
        own stay at WARNING unless the configured level is DEBUG (it logs
        every account position at INFO)."""
        if base is not None:
            self.base_level = base
        base_level = logging.getLevelName(str(self.base_level).upper()) if isinstance(
            self.base_level, str
        ) else self.base_level
        debug = base_level == logging.DEBUG
        root = logging.getLogger()
        root.setLevel(logging.DEBUG if self.watchers else base_level)
        for handler in root.handlers:
            if handler is not self:
                handler.setLevel(base_level)
        logging.getLogger("ib_async").setLevel(logging.NOTSET if debug else logging.WARNING)

