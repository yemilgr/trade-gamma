"""Snapshots recorded in SQLite: the raw data of each contract, so a profile
is worked out when it's read (docs/SPEC.md §7.6)."""

import asyncio
import sqlite3
import threading
from contextlib import closing
from datetime import date, datetime
from pathlib import Path
from typing import Literal

from .models import ContractRow, Snapshot, iso_utc

SCHEMA = """
CREATE TABLE IF NOT EXISTS snapshot (
  id           INTEGER PRIMARY KEY,
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,
  ts           TEXT NOT NULL,
  spot         REAL NOT NULL,
  data_mode    TEXT NOT NULL,
  expirations  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS snapshot_lookup ON snapshot (symbol, session_date, ts);

CREATE TABLE IF NOT EXISTS contract_row (
  snapshot_id   INTEGER NOT NULL REFERENCES snapshot (id),
  expiration    TEXT NOT NULL,
  strike        REAL NOT NULL,
  opt_right     TEXT NOT NULL,
  trading_class TEXT NOT NULL,
  multiplier    INTEGER NOT NULL,
  gamma         REAL,
  gamma_source  TEXT,
  iv            REAL,
  volume        REAL NOT NULL,
  oi            REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS contract_row_snapshot ON contract_row (snapshot_id);
"""


class Store:
    """The database at path, its folder and tables created on first use. Each
    call opens its own connection in a worker thread, so none blocks the
    event loop."""

    def __init__(self, path: Path):
        self.path = path
        self._ready = False
        self._init = threading.Lock()

    async def save(self, snapshot: Snapshot) -> int:
        """Record snapshot, and return its id."""
        return await asyncio.to_thread(self._save, snapshot)

    async def load(self, symbol: str, snapshot: int | Literal["latest"]) -> Snapshot | None:
        """The recorded snapshot of symbol with this id, or its newest, or
        None."""
        return await asyncio.to_thread(self._load, symbol, snapshot)

    async def sessions(self, symbol: str) -> list[str]:
        """The dates (YYYY-MM-DD) symbol has recordings of, oldest first."""
        return await asyncio.to_thread(self._sessions, symbol)

    def _connect(self) -> sqlite3.Connection:
        with self._init:
            if not self._ready:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with closing(sqlite3.connect(self.path)) as db:
                    # Readers don't wait for a write
                    db.execute("PRAGMA journal_mode=WAL")
                    db.executescript(SCHEMA)
                self._ready = True
        return sqlite3.connect(self.path)

    def _save(self, snapshot: Snapshot) -> int:
        with closing(self._connect()) as db, db:
            cursor = db.execute(
                "INSERT INTO snapshot (symbol, session_date, ts, spot, data_mode, expirations)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (
                    snapshot.symbol,
                    snapshot.session_date.isoformat(),
                    iso_utc(snapshot.ts),
                    snapshot.spot,
                    snapshot.data_mode,
                    ",".join(e.isoformat() for e in snapshot.expirations),
                ),
            )
            snapshot_id = cursor.lastrowid
            db.executemany(
                "INSERT INTO contract_row VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        snapshot_id,
                        r.expiration.isoformat(),
                        r.strike,
                        r.right,
                        r.trading_class,
                        r.multiplier,
                        r.gamma,
                        r.gamma_source,
                        r.iv,
                        r.volume,
                        r.oi,
                    )
                    for r in snapshot.rows
                ],
            )
        assert snapshot_id is not None
        return snapshot_id

    def _sessions(self, symbol: str) -> list[str]:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT DISTINCT session_date FROM snapshot WHERE symbol = ?"
                " ORDER BY session_date",
                (symbol,),
            ).fetchall()
        return [day for (day,) in found]

    def _load(self, symbol: str, snapshot: int | Literal["latest"]) -> Snapshot | None:
        with closing(self._connect()) as db:
            if snapshot == "latest":
                head = db.execute(
                    "SELECT session_date, ts, spot, data_mode, expirations, id FROM snapshot"
                    " WHERE symbol = ? ORDER BY ts DESC, id DESC LIMIT 1",
                    (symbol,),
                ).fetchone()
            else:
                head = db.execute(
                    "SELECT session_date, ts, spot, data_mode, expirations, id FROM snapshot"
                    " WHERE id = ? AND symbol = ?",
                    (snapshot, symbol),
                ).fetchone()
            if head is None:
                return None
            snapshot_id = head[5]
            rows = db.execute(
                "SELECT expiration, strike, opt_right, trading_class, multiplier, gamma,"
                " gamma_source, iv, volume, oi FROM contract_row WHERE snapshot_id = ?"
                " ORDER BY rowid",
                (snapshot_id,),
            ).fetchall()
        session_date, ts, spot, data_mode, expirations, _ = head
        return Snapshot(
            symbol=symbol,
            session_date=date.fromisoformat(session_date),
            ts=datetime.fromisoformat(ts),
            spot=spot,
            data_mode=data_mode,
            expirations=[date.fromisoformat(e) for e in expirations.split(",") if e],
            rows=[
                ContractRow(date.fromisoformat(e), k, right, tc, mult, g, gs, iv, v, oi)
                for e, k, right, tc, mult, g, gs, iv, v, oi in rows
            ],
            id=snapshot_id,
        )
