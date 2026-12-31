"""The kept state's backup (ADR 0013): the table dumped to a JSON file next
to the database, so recreating the database (mostly candles and snapshots
that are fetched again) doesn't lose what the user set."""

import asyncio
import json
import logging
import os
from pathlib import Path

from .store import Store

log = logging.getLogger(__name__)

# The keys the kept state holds (spec 40)
KEPT_STATE_KEYS = frozenset(
    {
        "settings",
        "theme",
        "theme-pair",
        "font",
        "layout",
        "liquidity-layers",
        "gex-layers",
        "indicators",
        "interval",
        "recents",
        "toasts",
        "account",
        "watchlist",
        "logs",
        "drawing-styles",
        "bracket",
        "trail",
        "chart-colors",
        "position-tabs",
        "alerts",
        "companion",
        "internals",
        "journal",
        "pnl-flash",
        "brake",
    }
)
# Those the backend writes, and no page may (spec 80)
BACKEND_KEYS = frozenset({"brake"})
# The most a value's JSON takes, in bytes
MAX_KEPT_STATE_BYTES = 256 * 1024
# Seconds after a write before the file is written, so a burst is one dump
BACKUP_DELAY_SECONDS = 1.0


class KeptStateBackup:
    """Dumps the store's kept state to path after each change, once the
    writes pause, and restores it from there into an empty table."""

    def __init__(self, store: Store, path: Path, delay: float | None = None):
        self.store = store
        self.path = path
        self.delay = BACKUP_DELAY_SECONDS if delay is None else delay
        self._task: asyncio.Task | None = None

    async def restore(self):
        """Fill an empty table from the file. A missing or unreadable file, or
        a table that holds something, leaves everything as it is."""
        try:
            if await self.store.kept_state():
                return
        except Exception as error:  # a database that can't be opened: the cache's problem too
            log.warning("Kept state not restored, the database fails: %s", error)
            return
        try:
            kept = json.loads(await asyncio.to_thread(self.path.read_text))
        except FileNotFoundError:
            return
        except (OSError, ValueError) as error:
            log.warning("Kept state backup %s is unreadable, ignored: %s", self.path, error)
            return
        if not isinstance(kept, dict):
            log.warning("Kept state backup %s is not an object, ignored", self.path)
            return
        try:
            for key, value in kept.items():
                if key in KEPT_STATE_KEYS and len(json.dumps(value)) <= MAX_KEPT_STATE_BYTES:
                    await self.store.save_kept_state(key, value)
        except Exception as error:
            log.warning("Kept state not restored, the database fails: %s", error)
            return
        log.info("Kept state restored from %s", self.path)

    def changed(self):
        """The table changed: dump it once the writes pause."""
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._later())

    async def flush(self):
        """Dump now what a pending dump would, if there is one."""
        if self._task is not None and not self._task.done():
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            await self._dump()

    async def _later(self):
        await asyncio.sleep(self.delay)
        await self._dump()

    async def _dump(self):
        try:
            kept = await self.store.kept_state()
            await asyncio.to_thread(self._write, json.dumps(kept, indent=2, sort_keys=True))
        except Exception as error:
            log.warning("Kept state backup not written to %s: %s", self.path, error)

    def _write(self, text: str):
        """Atomically: a temp file next to it, then renamed over it."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_name(self.path.name + ".tmp")
        temp.write_text(text)
        os.replace(temp, self.path)
