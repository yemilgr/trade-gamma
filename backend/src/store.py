"""Snapshots recorded in SQLite: the raw data of each contract, so a profile
is worked out when it's read; and the candles cache, the candles IB sent of
each ticker at each interval (docs/SPEC.md §7.6)."""

import asyncio
import json
import sqlite3
import threading
import zlib
from contextlib import closing
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Literal, NamedTuple

from .models import ET, ContractRow, Snapshot, iso_utc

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

CREATE TABLE IF NOT EXISTS candle (
  symbol       TEXT NOT NULL,
  interval     TEXT NOT NULL,
  time         INTEGER NOT NULL,
  session_date TEXT NOT NULL,
  open         REAL NOT NULL,
  high         REAL NOT NULL,
  low          REAL NOT NULL,
  close        REAL NOT NULL,
  volume       REAL,
  premarket    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (symbol, interval, time)
);
CREATE INDEX IF NOT EXISTS candle_session ON candle (symbol, interval, session_date);

CREATE TABLE IF NOT EXISTS candle_cover (
  symbol   TEXT NOT NULL,
  interval TEXT NOT NULL,
  through  TEXT NOT NULL,
  PRIMARY KEY (symbol, interval)
);

-- How far the pre-market candles (spec 30) are held: from the session
-- `first` up to the instant `through`, apart from the regular cover
CREATE TABLE IF NOT EXISTS premarket_cover (
  symbol   TEXT NOT NULL,
  interval TEXT NOT NULL,
  first    TEXT NOT NULL,
  through  TEXT NOT NULL,
  PRIMARY KEY (symbol, interval)
);

CREATE TABLE IF NOT EXISTS trade_group (
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,
  time         INTEGER NOT NULL,
  side         TEXT,
  venue        TEXT NOT NULL,
  price        REAL NOT NULL,
  volume       REAL NOT NULL,
  prints       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_group_session ON trade_group (symbol, session_date, time);

CREATE TABLE IF NOT EXISTS book_sample (
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,
  time         INTEGER NOT NULL,
  levels       BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS book_sample_session ON book_sample (symbol, session_date, time);

-- The market internals (spec 43) are gone: their recorded samples with them
DROP TABLE IF EXISTS internal_sample;

-- The last ADD and VOLD heard in each minute (spec 65), of which IB has no
-- history: advancing and declining issues, and up and down volume in shares.
-- A minute nothing was heard in has no row
CREATE TABLE IF NOT EXISTS internal_minute (
  market       TEXT NOT NULL,
  session_date TEXT NOT NULL,
  time         INTEGER NOT NULL,
  adv          REAL,
  dec          REAL,
  up_vol       REAL,
  down_vol     REAL,
  trin         REAL,
  PRIMARY KEY (market, time)
);
CREATE INDEX IF NOT EXISTS internal_minute_session ON internal_minute (session_date, time);

-- The executions of the current session (ADR 0008), for the charts' fill marks
CREATE TABLE IF NOT EXISTS fill (
  exec_id      TEXT PRIMARY KEY,
  order_key    TEXT NOT NULL,
  session_date TEXT NOT NULL,
  time         INTEGER NOT NULL,
  con_id       INTEGER NOT NULL,
  symbol       TEXT NOT NULL,
  sec_type     TEXT NOT NULL,
  expiry       TEXT,
  strike       REAL,
  opt_right    TEXT,
  action       TEXT NOT NULL,
  shares       REAL NOT NULL,
  price        REAL NOT NULL,
  order_ref    TEXT,
  underlying_price REAL,
  underlying_stop REAL,
  underlying_target REAL
);
CREATE INDEX IF NOT EXISTS fill_order ON fill (session_date, order_key, con_id);

CREATE TABLE IF NOT EXISTS drawing (
  symbol TEXT NOT NULL,
  id     TEXT NOT NULL,
  kind   TEXT NOT NULL,
  data   TEXT NOT NULL,
  PRIMARY KEY (symbol, id)
);

CREATE TABLE IF NOT EXISTS watchlist (
  symbol   TEXT PRIMARY KEY,
  position INTEGER NOT NULL
);

-- The companion's journal (spec 57, ADR 0024): never a quantity, an average
-- price or a P&L. time is Unix milliseconds; settled, that nothing more of
-- its outcome is to be learnt
CREATE TABLE IF NOT EXISTS recommendation (
  id           INTEGER PRIMARY KEY,
  session_date TEXT NOT NULL,
  time         INTEGER NOT NULL,
  symbol       TEXT NOT NULL,
  price        REAL,
  action       TEXT NOT NULL,
  entry        REAL,
  stop         REAL,
  target       REAL,
  invalidation TEXT NOT NULL,
  rule         TEXT NOT NULL,
  confidence   TEXT NOT NULL,
  why          TEXT NOT NULL,
  woken_by     TEXT NOT NULL,
  model        TEXT NOT NULL,
  stale        INTEGER NOT NULL,
  account_only INTEGER NOT NULL,
  price_15     REAL,
  price_60     REAL,
  first_touch  TEXT,
  useful       INTEGER,
  settled      INTEGER NOT NULL DEFAULT 0,
  call_id      INTEGER,
  -- An action on a holding (spec 70): which way it gains, its exits that are
  -- prices of the ticker, whether it is an option, whether an exit was at the
  -- average price (only that, ADR 0024), and what each action saved against
  -- keeping it
  held_side    TEXT,
  held_stop    REAL,
  held_target  REAL,
  held_premium INTEGER,
  held_option  INTEGER,
  held_at_average INTEGER,
  management_15  REAL,
  management_60  REAL,
  management_atr INTEGER,
  -- The holding it is about, as the briefing names it; how many times it has
  -- been said, and when last (spec 70): null while said once
  holding      TEXT,
  times        INTEGER NOT NULL DEFAULT 1,
  last_time    INTEGER
);
CREATE INDEX IF NOT EXISTS recommendation_session ON recommendation (session_date);

-- Every call of the companion (spec 70), with a card or without. latency_ms
-- is null while it's in flight, or if it was cancelled; waits, the JSON of
-- the Wait judgements that made no card
CREATE TABLE IF NOT EXISTS companion_call (
  id              INTEGER PRIMARY KEY,
  session_date    TEXT NOT NULL,
  time            INTEGER NOT NULL,
  symbol          TEXT NOT NULL,
  price           REAL,
  woken_by        TEXT NOT NULL,
  model           TEXT NOT NULL,
  latency_ms      INTEGER,
  recommendations INTEGER NOT NULL DEFAULT 0,
  reason          TEXT NOT NULL DEFAULT '',
  waits           TEXT NOT NULL DEFAULT '[]',
  asked           INTEGER NOT NULL,
  in_words        INTEGER NOT NULL,
  error           TEXT,
  -- The recommendations it repeated, the JSON of their ids
  repeated        TEXT NOT NULL DEFAULT '[]',
  -- The test bench's, which the day's calls leave out
  bench           INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS companion_call_session ON companion_call (session_date);

-- The test bench's runs (spec 70), apart from the journal: what each ran
-- with, and each setup it confirmed. answer is the model's, if it was asked
CREATE TABLE IF NOT EXISTS bench_run (
  id       INTEGER PRIMARY KEY,
  time     TEXT NOT NULL,
  playbook TEXT NOT NULL,
  variants TEXT NOT NULL,
  engine   TEXT,
  tickers  TEXT NOT NULL,
  sessions TEXT NOT NULL,
  missing  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bench_setup (
  id           INTEGER PRIMARY KEY,
  run_id       INTEGER NOT NULL REFERENCES bench_run (id),
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,
  rule         TEXT NOT NULL,
  direction    TEXT NOT NULL,
  time         INTEGER NOT NULL,
  level_name   TEXT NOT NULL,
  level_price  REAL NOT NULL,
  entry        REAL NOT NULL,
  stop         REAL NOT NULL,
  target       REAL,
  regime       TEXT,
  blocked      TEXT NOT NULL,
  repeated     INTEGER NOT NULL,
  result_r     REAL,
  mfe_r        REAL,
  mae_r        REAL,
  first_touch  TEXT,
  ended        TEXT,
  exit_time    INTEGER,
  answer       TEXT
);
CREATE INDEX IF NOT EXISTS bench_setup_run ON bench_setup (run_id);

CREATE TABLE IF NOT EXISTS managed_trail (
    account TEXT NOT NULL,
    con_id INTEGER NOT NULL,
    symbol TEXT NOT NULL,
    source TEXT NOT NULL,  -- share, premium or underlying: whose price it follows
    below INTEGER NOT NULL,  -- the stop is under that price, else over it
    mode TEXT NOT NULL,
    value REAL NOT NULL,  -- the distance, percent, multiple or number of candles
    interval TEXT NOT NULL,
    move TEXT NOT NULL,  -- live or close
    start_price REAL,
    state TEXT NOT NULL,  -- waiting, trailing or paused
    pause_reason TEXT,  -- user, moved or rejected
    last_sent REAL NOT NULL,
    path TEXT NOT NULL,  -- JSON [[unix_s, price]], the stop's price since placed
    created_ms INTEGER NOT NULL,
    held_level REAL,  -- a dragged atr or candles trail: the level it must get past
    user_stop REAL,  -- where the user last put the stop, the app's moves apart
    PRIMARY KEY (account, con_id)
);
-- The trading journal (spec 77, ADR 0038): the account's executions, kept for
-- good. commission and realized are NULL until IB's report; contract, the JSON
-- of what names it, its multiplier included
CREATE TABLE IF NOT EXISTS journal_execution (
  account    TEXT NOT NULL,
  exec_id    TEXT NOT NULL,
  time       REAL NOT NULL,
  con_id     INTEGER NOT NULL,
  contract   TEXT NOT NULL,
  action     TEXT NOT NULL,
  shares     REAL NOT NULL,
  price      REAL NOT NULL,
  commission REAL,
  realized   REAL,
  perm_id    INTEGER,
  PRIMARY KEY (account, exec_id)
);
-- What the account held of a contract when the executions didn't add up to it
CREATE TABLE IF NOT EXISTS journal_gap (
  account  TEXT NOT NULL,
  time     REAL NOT NULL,
  con_id   INTEGER NOT NULL,
  contract TEXT NOT NULL,
  quantity REAL NOT NULL
);
-- What an option held to its expiration was worth a share
CREATE TABLE IF NOT EXISTS journal_expiry (
  account TEXT NOT NULL,
  time    REAL NOT NULL,
  con_id  INTEGER NOT NULL,
  value   REAL NOT NULL,
  PRIMARY KEY (account, con_id)
);
-- What the first stop risked, in dollars, of each quantity entered of a trade
CREATE TABLE IF NOT EXISTS journal_risk (
  account  TEXT NOT NULL,
  trip     TEXT NOT NULL,
  quantity REAL NOT NULL,
  dollars  REAL NOT NULL
);
-- A trade's setup, E1 to E4 or none: the one detected and the user's
CREATE TABLE IF NOT EXISTS journal_setup (
  account  TEXT NOT NULL,
  trip     TEXT NOT NULL,
  detected TEXT,
  chosen   TEXT,
  PRIMARY KEY (account, trip)
);
-- The capital the user entered (spec 82, ADR 0041): what the account had as the
-- journal began, and movements, the JSON of its deposits (over 0) and
-- withdrawals (under 0), [[date, amount]], oldest first
CREATE TABLE IF NOT EXISTS journal_capital (
  account   TEXT PRIMARY KEY,
  starting  REAL NOT NULL,
  movements TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kept_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
"""


# The trading journal's tables (`journal_*`), their columns after the account,
# and the ones a row is known by
JOURNAL_COLUMNS = {
    "execution": ("exec_id", "time", "con_id", "contract", "action", "shares", "price", "commission", "realized", "perm_id"),
    "gap": ("time", "con_id", "contract", "quantity"),
    "expiry": ("time", "con_id", "value"),
    "risk": ("trip", "quantity", "dollars"),
    "setup": ("trip", "detected", "chosen"),
    "capital": ("starting", "movements"),
}
# With none, a row is only ever added; the capital is one row an account
JOURNAL_KEYS = {"execution": ("exec_id",), "expiry": ("con_id",), "setup": ("trip",), "capital": ()}


# The recommendation table's columns added by spec 70
MANAGEMENT_COLUMNS = {
    "held_side": "TEXT",
    "held_stop": "REAL",
    "held_target": "REAL",
    "held_premium": "INTEGER",
    "held_option": "INTEGER",
    "held_at_average": "INTEGER",
    "management_15": "REAL",
    "management_60": "REAL",
    "management_atr": "INTEGER",
}


class Cover(NamedTuple):
    """What a ticker's candles at an interval are cached for, with no gaps:
    from its first cached session up to the instant through."""

    first: date
    through: datetime


class Store:
    """The database at path, its folder and tables created on first use. Each
    call opens its own connection in a worker thread, so none blocks the
    event loop."""

    def __init__(self, path: Path):
        self.path = path
        self._ready = False
        self._init = threading.Lock()

    async def trails(self) -> list[dict]:
        """Every Managed Trail kept (spec 74), of every account."""
        return await asyncio.to_thread(self._trails)

    async def save_trail(self, row: dict):
        await asyncio.to_thread(self._save_trail, row)

    async def delete_trail(self, account: str, con_id: int):
        await asyncio.to_thread(self._delete_trail, account, con_id)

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

    async def profiles(self, symbol: str, session: date) -> list[dict]:
        """The profiles to choose from in a session: the latest, and for each
        :00, :15, :30 and :45 (ET) from the first snapshot's to the last's,
        the last snapshot at or before it (none if there isn't any yet)."""
        found = await asyncio.to_thread(self._snapshots_of, symbol, session)
        if not found:
            return []
        profiles = [_profile("último", *found[-1])]
        first, last = (_quarter_hour(ts) for _, ts in (found[0], found[-1]))
        mark = first
        while mark <= last:
            before = [snapshot for snapshot in found if snapshot[1] <= mark]
            if before:
                profiles.append(_profile(mark.astimezone(ET).strftime("%H:%M"), *before[-1]))
            mark += timedelta(minutes=15)
        return profiles

    async def snapshots(self, symbol: str, session: date) -> list[tuple[int, datetime]]:
        """Every snapshot recorded of symbol in a session, its id and when it
        was taken, oldest first: what a replay goes through."""
        return await asyncio.to_thread(self._snapshots_of, symbol, session)

    async def candle_symbols(self, interval: str) -> list[str]:
        """The tickers with cached candles at interval, in order."""
        return await asyncio.to_thread(self._candle_symbols, interval)

    async def save_bench_run(self, run: dict, setups: list[dict]) -> tuple[int, list[int]]:
        """Record a run of the test bench with its setups, and return its id
        and theirs, in order."""
        return await asyncio.to_thread(self._save_bench_run, run, setups)

    async def has_bench_setup(self, setup_id: int) -> bool:
        return await asyncio.to_thread(self._has_bench_setup, setup_id)

    async def save_bench_answer(self, setup_id: int, answer: str, engine: str):
        """Keep the engine's answer in a setup's row, and which engine in its
        run's."""
        await asyncio.to_thread(self._save_bench_answer, setup_id, answer, engine)

    async def save_trade_groups(self, symbol: str, session: date, groups: list[dict]):
        """Record the groups of trades (liquidity.py) of symbol in a session."""
        await asyncio.to_thread(self._save_trade_groups, symbol, session, groups)

    async def trade_groups(self, symbol: str, session: date) -> list[dict]:
        """The groups of trades recorded for symbol in a session, in the
        order they were saved."""
        return await asyncio.to_thread(self._trade_groups, symbol, session)

    async def save_fill(self, session: date, fill: dict) -> bool:
        """Record an execution (ADR 0008) of session, and whether it was new:
        one already recorded, by its exec_id, changes nothing."""
        return await asyncio.to_thread(self._save_fill, session, fill)

    async def has_fill(self, exec_id: str) -> bool:
        """Whether an execution is kept already."""
        return await asyncio.to_thread(self._has_fill, exec_id)

    async def fill_marks(self, session: date, order_key: str | None = None) -> list[dict]:
        """The executions up to session, an order's together (its shares added,
        its price their weighted mean, its time the first's), in time order;
        only one order's if order_key is given. Those of earlier sessions are
        the ones of contracts still held (ADR 0012, see prune_fills)."""
        return await asyncio.to_thread(self._fill_marks, session, order_key)

    async def prune_fills(self, session: date, held: set[int]):
        """Drop the executions of sessions before `session` whose contract is
        not among the held conIds (ADR 0012)."""
        await asyncio.to_thread(self._prune_fills, session, held)

    async def journal(self, account: str) -> dict[str, list[tuple]]:
        """What the trading journal keeps of an account (spec 77), a list of
        rows, with no account, for each table; the executions as they came."""
        return await asyncio.to_thread(self._journal, account)

    async def save_journal(self, table: str, account: str, *values):
        """Keep a row of a table of the trading journal (`JOURNAL_COLUMNS`),
        in place of the one with its key."""
        await asyncio.to_thread(self._save_journal, table, account, values)

    async def save_book_samples(self, symbol: str, session: date, samples: list[dict]):
        """Record samples of the book (book.py) of symbol in a session."""
        await asyncio.to_thread(self._save_book_samples, symbol, session, samples)

    async def book_samples(self, symbol: str, session: date) -> list[dict]:
        """The samples of the book recorded for symbol in a session, in time
        order."""
        return await asyncio.to_thread(self._book_samples, symbol, session)

    async def save_internal_minutes(self, minutes: list[dict]):
        """Record minutes of ADD and VOLD `{market, time, adv, dec, up_vol,
        down_vol}` (spec 65). One recorded before takes the new values, and
        keeps its own where they're None."""
        await asyncio.to_thread(self._save_internal_minutes, minutes)

    async def internal_minutes(self, session: date) -> list[dict]:
        """The minutes of ADD and VOLD recorded in a session, in time order."""
        return await asyncio.to_thread(self._internal_minutes, session)

    async def drawings(self, symbol: str) -> list[dict]:
        """The drawings of symbol (spec 15), each with its id and kind, in
        the order they were made."""
        return await asyncio.to_thread(self._drawings, symbol)

    async def save_drawing(self, symbol: str, drawing: dict):
        """Save a drawing of symbol, with its id and kind: a new one, or one
        saved before replaced where it was among them."""
        await asyncio.to_thread(self._save_drawing, symbol, drawing)

    async def delete_drawing(self, symbol: str, drawing_id: str):
        """Delete a drawing of symbol, if there is one with this id."""
        await asyncio.to_thread(self._delete_drawings, symbol, drawing_id)

    async def executions(self, session: date) -> list[dict]:
        """A session's executions, those of an order for a contract as one, at
        its average price and the time of its last, the oldest first."""
        return await asyncio.to_thread(self._executions, session.isoformat())

    async def record_recommendations(self, rows: list[dict]) -> list[int]:
        """Record rows (the recommendation table's columns), and return their ids."""
        return await asyncio.to_thread(self._record_recommendations, rows)

    async def recommendations(self, session: date) -> list[dict]:
        """The recommendations of an ET day, the newest first."""
        return await asyncio.to_thread(
            self._recommendations, "session_date = ?", (session.isoformat(),)
        )

    async def unsettled_recommendations(self) -> list[dict]:
        """Those whose outcome is still to be learnt, of any day."""
        return await asyncio.to_thread(self._recommendations, "settled = 0", ())

    async def update_recommendation(self, recommendation_id: int, values: dict) -> bool:
        """Set values (columns) of a recommendation; False if there is none."""
        return await asyncio.to_thread(self._update_recommendation, recommendation_id, values)

    async def record_call(self, row: dict) -> int:
        """Record a call of the companion (the companion_call table's
        columns), and return its id."""
        return await asyncio.to_thread(self._record_call, row)

    async def update_call(self, call_id: int, values: dict):
        """Set values (columns) of a call."""
        await asyncio.to_thread(self._update_call, call_id, values)

    async def calls(self, session: date) -> list[dict]:
        """The companion's calls of an ET day, the newest first, but the test
        bench's."""
        return await asyncio.to_thread(self._calls, session.isoformat())

    async def automatic_calls(self, session: date) -> int:
        """How many calls of an ET day the user didn't ask for."""
        return await asyncio.to_thread(self._automatic_calls, session.isoformat())

    async def kept_state(self) -> dict[str, object]:
        """The kept state (ADR 0013): every key held, with its JSON value."""
        return await asyncio.to_thread(self._kept_state)

    async def save_kept_state(self, key: str, value: object):
        """Keep the value under the key, whole, replacing what was there."""
        await asyncio.to_thread(self._save_kept_state, key, json.dumps(value))

    async def delete_kept_state(self, key: str):
        """Forget the key, if it's kept."""
        await asyncio.to_thread(self._delete_kept_state, key)

    async def watchlist(self) -> list[str]:
        """The user's watchlist (spec 23), its symbols in order."""
        return await asyncio.to_thread(self._watchlist)

    async def add_watchlist(self, symbol: str):
        """Add symbol (stripped, upper-cased) at the end; nothing if it's there."""
        await asyncio.to_thread(self._add_watchlist, symbol.strip().upper())

    async def move_watchlist(self, symbol: str, position: int):
        """Move symbol to position (past the end is the end); nothing if it isn't there."""
        await asyncio.to_thread(self._move_watchlist, symbol.strip().upper(), position)

    async def remove_watchlist(self, symbol: str):
        """Remove symbol, if it's there."""
        await asyncio.to_thread(self._remove_watchlist, symbol.strip().upper())

    async def delete_drawings(self, symbol: str):
        """Delete all the drawings of symbol."""
        await asyncio.to_thread(self._delete_drawings, symbol, None)

    async def save_candles(
        self,
        symbol: str,
        interval: str,
        candles: list[dict],
        through: datetime,
        since: datetime | None = None,
        premarket: bool = False,
        first: date | None = None,
    ):
        """Cache candles (as candle() gives them), each replacing the one of
        its time if any, and move the cover on to through, unless it's
        already past it: it never goes back. With since, only if the cover
        already reaches since, so that a gap before it stays one; else
        whoever saves them makes sure the cache is left with no gaps.
        With premarket the candles are the pre-market's (spec 30) and the
        cover moved is the pre-market cover, whose start is moved back to
        first if given (it never moves forward)."""
        await asyncio.to_thread(
            self._save_candles, symbol, interval, candles, through, since, premarket, first
        )

    async def candles(
        self,
        symbol: str,
        interval: str,
        sessions: int,
        until: date | None = None,
        premarket: bool = False,
    ) -> list[dict]:
        """The cached regular candles of the last sessions (dates with any)
        up to until, or the last one cached, in time order. With premarket,
        also the pre-market candles (marked "premarket": true) of those
        sessions and of any after them up to until: they never count as a
        session."""
        return await asyncio.to_thread(
            self._candles, symbol, interval, sessions, until, premarket
        )

    async def cached_sessions(self, symbol: str, interval: str, until: date | None = None) -> int:
        """How many sessions (dates with any candle) are cached up to until,
        or in all."""
        return await asyncio.to_thread(self._cached_sessions, symbol, interval, until)

    async def cover(self, symbol: str, interval: str) -> Cover | None:
        """What symbol's candles at interval are cached for, or None if none
        are."""
        return await asyncio.to_thread(self._cover, symbol, interval)

    async def premarket_cover(self, symbol: str, interval: str) -> Cover | None:
        """What symbol's pre-market candles at interval are held for (the
        session they start at and the instant they reach), or None."""
        return await asyncio.to_thread(self._premarket_cover, symbol, interval)

    async def drop_covers(self):
        """Forget how far every cached series reaches (the candles stay):
        the next load of each asks IB for the whole history."""
        await asyncio.to_thread(self._drop_covers)

    def _drop_covers(self):
        with closing(self._connect()) as db, db:
            db.execute("DELETE FROM candle_cover")
            db.execute("DELETE FROM premarket_cover")

    def _save_candles(
        self,
        symbol: str,
        interval: str,
        candles: list[dict],
        through: datetime,
        since: datetime | None,
        premarket: bool = False,
        first: date | None = None,
    ):
        with closing(self._connect()) as db, db:
            db.executemany(
                "INSERT OR REPLACE INTO candle VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        symbol,
                        interval,
                        c["time"],
                        # A future's candle carries its session
                        c.get("session") or datetime.fromtimestamp(c["time"], ET).date().isoformat(),
                        c["open"],
                        c["high"],
                        c["low"],
                        c["close"],
                        c["volume"],
                        int(premarket),
                    )
                    for c in candles
                ],
            )
            # UTC times to the second sort as text
            if premarket:
                self._move_premarket_cover(db, symbol, interval, through, since, first)
            elif since is None:
                db.execute(
                    "INSERT INTO candle_cover VALUES (?, ?, ?) ON CONFLICT (symbol, interval)"
                    " DO UPDATE SET through = max(through, excluded.through)",
                    (symbol, interval, iso_utc(through)),
                )
            else:
                db.execute(
                    "UPDATE candle_cover SET through = max(through, ?)"
                    " WHERE symbol = ? AND interval = ? AND through >= ?",
                    (iso_utc(through), symbol, interval, iso_utc(since)),
                )

    @staticmethod
    def _move_premarket_cover(
        db: sqlite3.Connection,
        symbol: str,
        interval: str,
        through: datetime,
        since: datetime | None,
        first: date | None,
    ):
        if since is None:
            start = (first or through.astimezone(ET).date()).isoformat()
            db.execute(
                "INSERT INTO premarket_cover VALUES (?, ?, ?, ?) ON CONFLICT (symbol, interval)"
                " DO UPDATE SET through = max(through, excluded.through),"
                " first = min(first, excluded.first)",
                (symbol, interval, start, iso_utc(through)),
            )
        else:
            db.execute(
                "UPDATE premarket_cover SET through = max(through, ?)"
                " WHERE symbol = ? AND interval = ? AND through >= ?",
                (iso_utc(through), symbol, interval, iso_utc(since)),
            )

    def _candles(
        self, symbol: str, interval: str, sessions: int, until: date | None, premarket: bool = False
    ) -> list[dict]:
        last = (until or date.max).isoformat()
        with closing(self._connect()) as db:
            window = (
                "SELECT DISTINCT session_date FROM candle"
                " WHERE symbol = ? AND interval = ? AND premarket = 0 AND session_date <= ?"
                " ORDER BY session_date DESC LIMIT ?"
            )
            if premarket:
                found = db.execute(
                    "SELECT time, open, high, low, close, volume, premarket FROM candle"
                    f" WHERE symbol = ? AND interval = ? AND session_date <= ? AND session_date >= ("
                    f"  SELECT min(session_date) FROM ({window})"
                    " ) ORDER BY time",
                    (symbol, interval, last, symbol, interval, last, sessions),
                ).fetchall()
            else:
                found = db.execute(
                    "SELECT time, open, high, low, close, volume, premarket FROM candle"
                    f" WHERE symbol = ? AND interval = ? AND premarket = 0 AND session_date IN ({window})"
                    " ORDER BY time",
                    (symbol, interval, symbol, interval, last, sessions),
                ).fetchall()
        return [
            {"time": t, "open": o, "high": h, "low": low, "close": c, "volume": v}
            | ({"premarket": True} if pre else {})
            for t, o, h, low, c, v, pre in found
        ]

    def _candle_symbols(self, interval: str) -> list[str]:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT DISTINCT symbol FROM candle WHERE interval = ? ORDER BY symbol", (interval,)
            ).fetchall()
        return [symbol for [symbol] in found]

    def _save_bench_run(self, run: dict, setups: list[dict]) -> tuple[int, list[int]]:
        with closing(self._connect()) as db, db:
            run_id = db.execute(
                f"INSERT INTO bench_run ({', '.join(run)}) VALUES ({', '.join('?' * len(run))})",
                tuple(run.values()),
            ).lastrowid
            assert run_id is not None
            ids = []
            for setup in setups:
                row = {"run_id": run_id} | setup
                setup_id = db.execute(
                    f"INSERT INTO bench_setup ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})",
                    tuple(row.values()),
                ).lastrowid
                assert setup_id is not None
                ids.append(setup_id)
        return run_id, ids

    def _has_bench_setup(self, setup_id: int) -> bool:
        with closing(self._connect()) as db:
            found = db.execute("SELECT 1 FROM bench_setup WHERE id = ?", (setup_id,)).fetchone()
        return found is not None

    def _save_bench_answer(self, setup_id: int, answer: str, engine: str):
        with closing(self._connect()) as db, db:
            db.execute("UPDATE bench_setup SET answer = ? WHERE id = ?", (answer, setup_id))
            db.execute(
                "UPDATE bench_run SET engine = ?"
                " WHERE id = (SELECT run_id FROM bench_setup WHERE id = ?)",
                (engine, setup_id),
            )

    def _cached_sessions(self, symbol: str, interval: str, until: date | None) -> int:
        with closing(self._connect()) as db:
            [count] = db.execute(
                "SELECT count(DISTINCT session_date) FROM candle"
                " WHERE symbol = ? AND interval = ? AND premarket = 0 AND session_date <= ?",
                (symbol, interval, (until or date.max).isoformat()),
            ).fetchone()
        return count

    def _cover(self, symbol: str, interval: str) -> Cover | None:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT (SELECT min(session_date) FROM candle"
                " WHERE symbol = ? AND interval = ? AND premarket = 0),"
                " through FROM candle_cover WHERE symbol = ? AND interval = ?",
                (symbol, interval, symbol, interval),
            ).fetchone()
        if found is None or found[0] is None:
            return None
        first, through = found
        return Cover(date.fromisoformat(first), datetime.fromisoformat(through))

    def _premarket_cover(self, symbol: str, interval: str) -> Cover | None:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT first, through FROM premarket_cover WHERE symbol = ? AND interval = ?",
                (symbol, interval),
            ).fetchone()
        if found is None:
            return None
        return Cover(date.fromisoformat(found[0]), datetime.fromisoformat(found[1]))

    def _save_trade_groups(self, symbol: str, session: date, groups: list[dict]):
        with closing(self._connect()) as db, db:
            db.executemany(
                "INSERT INTO trade_group VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        symbol,
                        session.isoformat(),
                        g["time"],
                        g["side"],
                        g["venue"],
                        g["price"],
                        g["volume"],
                        g["prints"],
                    )
                    for g in groups
                ],
            )

    def _trade_groups(self, symbol: str, session: date) -> list[dict]:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT time, side, venue, price, volume, prints FROM trade_group"
                " WHERE symbol = ? AND session_date = ? ORDER BY rowid",
                (symbol, session.isoformat()),
            ).fetchall()
        return [
            {"time": t, "side": side, "venue": venue, "price": p, "volume": v, "prints": n}
            for t, side, venue, p, v, n in found
        ]

    def _save_fill(self, session: date, fill: dict) -> bool:
        with closing(self._connect()) as db, db:
            added = db.execute(
                "INSERT OR IGNORE INTO fill VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    fill["exec_id"],
                    fill["order_key"],
                    session.isoformat(),
                    fill["time"],
                    fill["con_id"],
                    fill["symbol"],
                    fill["sec_type"],
                    fill["expiry"],
                    fill["strike"],
                    fill["right"],
                    fill["action"],
                    fill["shares"],
                    fill["price"],
                    fill.get("order_ref"),
                    fill.get("underlying_price"),
                    fill.get("underlying_stop"),
                    fill.get("underlying_target"),
                ),
            )
        return added.rowcount > 0

    def _has_fill(self, exec_id: str) -> bool:
        with closing(self._connect()) as db, db:
            return db.execute("SELECT 1 FROM fill WHERE exec_id = ?", (exec_id,)).fetchone() is not None

    def _prune_fills(self, session: date, held: set[int]):
        marks = ",".join("?" * len(held))
        with closing(self._connect()) as db, db:
            db.execute(
                f"DELETE FROM fill WHERE session_date < ? AND con_id NOT IN ({marks})",
                (session.isoformat(), *held),
            )

    def _fill_marks(self, session: date, order_key: str | None) -> list[dict]:
        with closing(self._connect()) as db, db:
            found = db.execute(
                "SELECT order_key, con_id, symbol, sec_type, expiry, strike, opt_right, action,"
                " SUM(shares), SUM(shares * price) / SUM(shares), MIN(time),"
                " MAX(order_ref = 'tk:open' OR order_ref LIKE 'tk:entry:%'),"
                # The drawing it was entered from (`protective.entry_ref`), if any
                " MAX(CASE WHEN order_ref LIKE 'tk:entry:%'"
                "  THEN SUBSTR(order_ref, LENGTH('tk:entry:') + 1) END),"
                # The first of its executions that knows it
                " (SELECT p.underlying_price FROM fill p WHERE p.order_key = fill.order_key"
                "  AND p.con_id = fill.con_id AND p.action = fill.action"
                "  AND p.underlying_price IS NOT NULL ORDER BY p.time LIMIT 1),"
                # Its stop and target, both of the first that had a stop: they may have moved since
                + ",".join(
                    f" (SELECT p.{level} FROM fill p WHERE p.order_key = fill.order_key"
                    "  AND p.con_id = fill.con_id AND p.action = fill.action"
                    "  AND p.underlying_stop IS NOT NULL ORDER BY p.time, p.rowid LIMIT 1)"
                    for level in ("underlying_stop", "underlying_target")
                )
                +                " FROM fill WHERE session_date <= ? AND (? IS NULL OR order_key = ?)"
                " GROUP BY order_key, con_id, action HAVING SUM(shares) > 0 ORDER BY MIN(time), order_key",
                (session.isoformat(), order_key, order_key),
            ).fetchall()
        return [
            {
                "id": f"{key}:{con_id}",
                "con_id": con_id,
                "symbol": symbol,
                "sec_type": sec_type,
                "expiry": expiry,
                "strike": strike,
                "right": right,
                "action": action,
                "shares": shares,
                "price": price,
                "time": time,
                "opens": bool(opens),
                "drawing_id": drawing_id,
                "underlying": underlying,
                "underlying_stop": stop,
                "underlying_target": target,
            }
            for (
                key, con_id, symbol, sec_type, expiry, strike, right, action,
                shares, price, time, opens, drawing_id, underlying, stop, target,
            ) in found
        ]

    def _journal(self, account: str) -> dict[str, list[tuple]]:
        with closing(self._connect()) as db:
            return {
                table: db.execute(
                    f"SELECT {', '.join(columns)} FROM journal_{table} WHERE account = ? ORDER BY rowid",
                    (account,),
                ).fetchall()
                for table, columns in JOURNAL_COLUMNS.items()
            }

    def _save_journal(self, table: str, account: str, values: tuple):
        columns = JOURNAL_COLUMNS[table]
        keys = JOURNAL_KEYS.get(table)
        # Updated and not replaced, so an execution keeps its place
        conflict = (
            f" ON CONFLICT ({', '.join(('account', *keys))}) DO UPDATE SET "
            + ", ".join(f"{column} = excluded.{column}" for column in columns if column not in keys)
            if keys is not None
            else ""
        )
        with closing(self._connect()) as db, db:
            db.execute(
                f"INSERT INTO journal_{table} (account, {', '.join(columns)})"
                f" VALUES ({', '.join('?' * (len(columns) + 1))}){conflict}",
                (account, *values),
            )

    def _save_book_samples(self, symbol: str, session: date, samples: list[dict]):
        with closing(self._connect()) as db, db:
            db.executemany(
                "INSERT INTO book_sample VALUES (?, ?, ?, ?)",
                [
                    (symbol, session.isoformat(), s["time"], _pack_levels(s))
                    for s in samples
                ],
            )

    def _book_samples(self, symbol: str, session: date) -> list[dict]:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT time, levels FROM book_sample"
                " WHERE symbol = ? AND session_date = ? ORDER BY time, rowid",
                (symbol, session.isoformat()),
            ).fetchall()
        return [{"time": t, **_unpack_levels(levels)} for t, levels in found]

    def _save_internal_minutes(self, minutes: list[dict]):
        with closing(self._connect()) as db, db:
            db.executemany(
                "INSERT INTO internal_minute (market, session_date, time, adv, dec, up_vol, down_vol, trin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
                " ON CONFLICT (market, time) DO UPDATE SET"
                " adv = coalesce(excluded.adv, adv), dec = coalesce(excluded.dec, dec),"
                " up_vol = coalesce(excluded.up_vol, up_vol),"
                " down_vol = coalesce(excluded.down_vol, down_vol), trin = coalesce(excluded.trin, trin)",
                [
                    (
                        m["market"],
                        datetime.fromtimestamp(m["time"], ET).date().isoformat(),
                        m["time"],
                        m["adv"],
                        m["dec"],
                        m["up_vol"],
                        m["down_vol"],
                        m.get("trin"),
                    )
                    for m in minutes
                ],
            )

    def _internal_minutes(self, session: date) -> list[dict]:
        with closing(self._connect()) as db:
            db.row_factory = sqlite3.Row
            found = db.execute(
                "SELECT market, time, adv, dec, up_vol, down_vol, trin FROM internal_minute"
                " WHERE session_date = ? ORDER BY time, market",
                (session.isoformat(),),
            ).fetchall()
        return [{k: v for k, v in dict(row).items() if k != "trin" or v is not None} for row in found]

    def _drawings(self, symbol: str) -> list[dict]:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT id, kind, data FROM drawing WHERE symbol = ? ORDER BY rowid",
                (symbol,),
            ).fetchall()
        return [{"id": i, "kind": kind, **json.loads(data)} for i, kind, data in found]

    def _save_drawing(self, symbol: str, drawing: dict):
        data = {k: v for k, v in drawing.items() if k not in ("id", "kind")}
        with closing(self._connect()) as db, db:
            # An upsert, not a replace, keeps its rowid: its place among them.
            # A drawing is its ticker's, so the same id under another ticker
            # is another drawing, as deleting one is by both
            db.execute(
                "INSERT INTO drawing VALUES (?, ?, ?, ?) ON CONFLICT (symbol, id) DO UPDATE SET"
                " kind = excluded.kind, data = excluded.data",
                (symbol, drawing["id"], drawing["kind"], json.dumps(data, separators=(",", ":"))),
            )

    def _delete_drawings(self, symbol: str, drawing_id: str | None):
        with closing(self._connect()) as db, db:
            if drawing_id is None:
                db.execute("DELETE FROM drawing WHERE symbol = ?", (symbol,))
            else:
                db.execute(
                    "DELETE FROM drawing WHERE symbol = ? AND id = ?", (symbol, drawing_id)
                )

    def _executions(self, session: str) -> list[dict]:
        with closing(self._connect()) as db:
            db.row_factory = sqlite3.Row
            found = db.execute(
                "SELECT symbol, sec_type, expiry, strike, opt_right AS right, action,"
                " SUM(shares * price) / SUM(shares) AS price, MAX(time) AS time"
                " FROM fill WHERE session_date = ? GROUP BY order_key, con_id, action"
                " HAVING SUM(shares) > 0 ORDER BY MAX(time), order_key",
                (session,),
            ).fetchall()
        return [dict(row) for row in found]

    def _record_recommendations(self, rows: list[dict]) -> list[int]:
        with closing(self._connect()) as db, db:
            return [
                db.execute(
                    f"INSERT INTO recommendation ({', '.join(row)})"
                    f" VALUES ({', '.join('?' * len(row))})",
                    tuple(row.values()),
                ).lastrowid
                for row in rows
            ]

    def _recommendations(self, where: str, values: tuple) -> list[dict]:
        with closing(self._connect()) as db:
            db.row_factory = sqlite3.Row
            found = db.execute(
                f"SELECT * FROM recommendation WHERE {where} ORDER BY time DESC, id DESC", values
            ).fetchall()
        return [dict(row) for row in found]

    def _update_recommendation(self, recommendation_id: int, values: dict) -> bool:
        with closing(self._connect()) as db, db:
            updated = db.execute(
                f"UPDATE recommendation SET {', '.join(f'{name} = ?' for name in values)}"
                " WHERE id = ?",
                (*values.values(), recommendation_id),
            )
            return updated.rowcount > 0

    def _record_call(self, row: dict) -> int:
        with closing(self._connect()) as db, db:
            return db.execute(
                f"INSERT INTO companion_call ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})",
                tuple(row.values()),
            ).lastrowid

    def _update_call(self, call_id: int, values: dict):
        with closing(self._connect()) as db, db:
            db.execute(
                f"UPDATE companion_call SET {', '.join(f'{name} = ?' for name in values)} WHERE id = ?",
                (*values.values(), call_id),
            )

    def _calls(self, session: str) -> list[dict]:
        with closing(self._connect()) as db:
            db.row_factory = sqlite3.Row
            found = db.execute(
                "SELECT * FROM companion_call WHERE session_date = ? AND NOT bench ORDER BY time DESC, id DESC",
                (session,),
            ).fetchall()
        return [dict(row) for row in found]

    def _automatic_calls(self, session: str) -> int:
        with closing(self._connect()) as db:
            return db.execute(
                "SELECT COUNT(*) FROM companion_call WHERE session_date = ? AND NOT asked", (session,)
            ).fetchone()[0]

    def _trails(self) -> list[dict]:
        with closing(self._connect()) as db:
            db.row_factory = sqlite3.Row
            found = db.execute("SELECT * FROM managed_trail").fetchall()
        return [
            dict(row) | {"below": bool(row["below"]), "path": json.loads(row["path"])}
            for row in found
        ]

    def _save_trail(self, row: dict):
        row = row | {"path": json.dumps(row["path"])}
        with closing(self._connect()) as db, db:
            db.execute(
                f"INSERT OR REPLACE INTO managed_trail ({', '.join(row)})"
                f" VALUES ({', '.join('?' * len(row))})",
                tuple(row.values()),
            )

    def _delete_trail(self, account: str, con_id: int):
        with closing(self._connect()) as db, db:
            db.execute(
                "DELETE FROM managed_trail WHERE account = ? AND con_id = ?", (account, con_id)
            )

    def _kept_state(self) -> dict[str, object]:
        with closing(self._connect()) as db:
            found = db.execute("SELECT key, value FROM kept_state").fetchall()
        return {key: json.loads(value) for key, value in found}

    def _save_kept_state(self, key: str, value: str):
        with closing(self._connect()) as db, db:
            db.execute(
                "INSERT INTO kept_state (key, value, updated_at) VALUES (?, ?, ?)"
                " ON CONFLICT (key) DO UPDATE SET"
                " value = excluded.value, updated_at = excluded.updated_at",
                (key, value, iso_utc(datetime.now(UTC))),
            )

    def _delete_kept_state(self, key: str):
        with closing(self._connect()) as db, db:
            db.execute("DELETE FROM kept_state WHERE key = ?", (key,))

    def _watchlist(self) -> list[str]:
        with closing(self._connect()) as db:
            found = db.execute("SELECT symbol FROM watchlist ORDER BY position").fetchall()
        return [symbol for (symbol,) in found]

    def _add_watchlist(self, symbol: str):
        with closing(self._connect()) as db, db:
            db.execute(
                "INSERT OR IGNORE INTO watchlist"
                " SELECT ?, COALESCE(MAX(position) + 1, 0) FROM watchlist",
                (symbol,),
            )

    def _move_watchlist(self, symbol: str, position: int):
        with closing(self._connect()) as db, db:
            symbols = [s for (s,) in db.execute("SELECT symbol FROM watchlist ORDER BY position")]
            if symbol not in symbols:
                return
            symbols.remove(symbol)
            symbols.insert(position, symbol)
            db.executemany(
                "UPDATE watchlist SET position = ? WHERE symbol = ?",
                [(i, s) for i, s in enumerate(symbols)],
            )

    def _remove_watchlist(self, symbol: str):
        with closing(self._connect()) as db, db:
            db.execute("DELETE FROM watchlist WHERE symbol = ?", (symbol,))

    def _snapshots_of(self, symbol: str, session: date) -> list[tuple[int, datetime]]:
        with closing(self._connect()) as db:
            found = db.execute(
                "SELECT id, ts FROM snapshot WHERE symbol = ? AND session_date = ?"
                " ORDER BY ts, id",
                (symbol, session.isoformat()),
            ).fetchall()
        return [(snapshot_id, datetime.fromisoformat(ts)) for snapshot_id, ts in found]

    def _connect(self) -> sqlite3.Connection:
        with self._init:
            if not self._ready:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with closing(sqlite3.connect(self.path)) as db:
                    # Readers don't wait for a write
                    db.execute("PRAGMA journal_mode=WAL")
                    db.executescript(SCHEMA)
                    if "trin" not in {row[1] for row in db.execute("PRAGMA table_info(internal_minute)")}:
                        db.execute("ALTER TABLE internal_minute ADD COLUMN trin REAL")
                        db.commit()
                    # A database from before the pre-market candles (spec 30)
                    columns = {row[1] for row in db.execute("PRAGMA table_info(candle)")}
                    if "premarket" not in columns:
                        db.execute(
                            "ALTER TABLE candle ADD COLUMN premarket INTEGER NOT NULL DEFAULT 0"
                        )
                        db.commit()
                    # A database from before the fills knew their order's ref (an Open's)
                    if "order_ref" not in {row[1] for row in db.execute("PRAGMA table_info(fill)")}:
                        db.execute("ALTER TABLE fill ADD COLUMN order_ref TEXT")
                        db.commit()
                    # ... or what an option's underlying was worth at the fill
                    if "underlying_price" not in {row[1] for row in db.execute("PRAGMA table_info(fill)")}:
                        db.execute("ALTER TABLE fill ADD COLUMN underlying_price REAL")
                        db.commit()
                    # ... or the stop and the target of the underlying it had then
                    for column in ("underlying_stop", "underlying_target"):
                        if column not in {row[1] for row in db.execute("PRAGMA table_info(fill)")}:
                            db.execute(f"ALTER TABLE fill ADD COLUMN {column} REAL")
                            db.commit()
                    # A database from before the recommendations knew their call (spec 70)
                    if "call_id" not in {row[1] for row in db.execute("PRAGMA table_info(recommendation)")}:
                        db.execute("ALTER TABLE recommendation ADD COLUMN call_id INTEGER")
                    said = {row[1] for row in db.execute("PRAGMA table_info(recommendation)")}
                    for column in ("holding TEXT", "times INTEGER NOT NULL DEFAULT 1", "last_time INTEGER"):
                        if column.split()[0] not in said:
                            db.execute(f"ALTER TABLE recommendation ADD COLUMN {column}")
                    if "repeated" not in {row[1] for row in db.execute("PRAGMA table_info(companion_call)")}:
                        db.execute("ALTER TABLE companion_call ADD COLUMN repeated TEXT NOT NULL DEFAULT '[]'")
                        db.commit()
                    if "bench" not in {row[1] for row in db.execute("PRAGMA table_info(companion_call)")}:
                        db.execute("ALTER TABLE companion_call ADD COLUMN bench INTEGER NOT NULL DEFAULT 0")
                        db.commit()
                    # A trading journal from before it told the orders apart (spec 80)
                    if "perm_id" not in {row[1] for row in db.execute("PRAGMA table_info(journal_execution)")}:
                        db.execute("ALTER TABLE journal_execution ADD COLUMN perm_id INTEGER")
                        db.commit()
                    # A journal from before it measured the management (spec 70)
                    columns = {row[1] for row in db.execute("PRAGMA table_info(recommendation)")}
                    for name, kind in MANAGEMENT_COLUMNS.items():
                        if name not in columns:
                            db.execute(f"ALTER TABLE recommendation ADD COLUMN {name} {kind}")
                            db.commit()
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


def _quarter_hour(ts: datetime) -> datetime:
    """The latest :00, :15, :30 or :45 (ET) at or before ts."""
    local = ts.astimezone(ET)
    return local.replace(minute=local.minute // 15 * 15, second=0, microsecond=0)


def _profile(label: str, snapshot_id: int, ts: datetime) -> dict:
    return {"id": snapshot_id, "label": label, "ts": iso_utc(ts)}


def _pack_levels(sample: dict) -> bytes:
    """A sample's bids and asks as compressed JSON."""
    levels = {"bids": sample["bids"], "asks": sample["asks"]}
    return zlib.compress(json.dumps(levels, separators=(",", ":")).encode())


def _unpack_levels(levels: bytes) -> dict:
    return json.loads(zlib.decompress(levels))
