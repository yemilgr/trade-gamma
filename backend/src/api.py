"""The HTTP and WebSocket API the frontend talks to."""

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager, suppress
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import FastAPI, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, FiniteFloat

from . import gex
from .account import AccountStream
from .bench import Run as BenchRun
from .candles import INTERVALS, CandleCache, Interval, NoCandles
from .chain import Chain, NoSpot
from .claude_engine import ClaudeEngine
from .closing import Closer
from .companion import (
    BenchQuestion,
    Briefing,
    Companion,
    Playbook,
    Engine,
    EngineError,
    Question,
    UnreadableAnswer,
    Wakes,
)
from .companion_journal import Journal, Mark
from .config import Config
from .contracts import INDICES, Contracts, NoHours, UnknownTicker
from .futures import decimals, is_continuous
from .ib_conn import IbStatus, IBConnection
from .kept_state import BACKEND_KEYS, KEPT_STATE_KEYS, MAX_KEPT_STATE_BYTES, KeptStateBackup
from .models import ET, iso_utc
from .managed_trail import Mode
from .orders import (
    BreakEvenRequest,
    CloseRequest,
    OpenRequest,
    Orders,
    PriceRequest,
    QuantityRequest,
    BracketRequest,
    ProtectRequest,
    TrailEditRequest,
    TrailRequest,
)
from .refused import Refused, RefusedButSent, Unconfirmed
from .fills import Fills, price_at
from .frontend_version import SOURCE, frontend_version
from .rejections import Rejections
from .loaded import KINDS, Loaded
from .logbuffer import LogBuffer
from .market_session import MarketClock
from .scheduler import MARKET_CLOCK, Market, NotLoaded, Scheduler
from .search import Search
from .spot import NotSubscribed
from .store import Store
from .streams import Listener
from .trade_journal import Capital, CapitalRefused, SetupChoice, TradeJournal
from .subscriptions import Subscriptions
from .trail_candles import TrailCandles
from .trail_engine import TrailEngine
from .settings import SettingError, Settings, overrides_of, usable
from .chain_quotes import ChainQuotes
from .entry_quote import EntryQuotes
from .brake import TradingBrake
from .entry_watch import EntryWatch
from .internals import Internals
from .watchlist import WatchlistQuotes

log = logging.getLogger(__name__)


class BuiltFrontend(StaticFiles):
    """The built frontend's files. Vite names each of assets/ by a hash of its
    content, so the browser keeps them for good without asking again; the
    rest (index.html, which names them) it asks for each time, so a new build
    is picked up on the next load."""

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            immutable = path.startswith("assets/")
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable" if immutable else "no-cache"
            )
        return response


# The colors a line, trend line or rectangle can be given (the frontend's
# drawingPalette.ts); none is the theme's
DrawingColor = Literal["blue", "cyan", "green", "yellow", "orange", "red", "purple", "gray"]


# What a line, trend line or rectangle shares: how it looks (none is the
# default: the theme's color, 1 px, solid) and whether it is locked
class LineStyle(BaseModel):
    color: DrawingColor | None = None
    width: Literal[1, 2, 3, 4] | None = None
    style: Literal["solid", "dashed", "dotted"] | None = None
    locked: bool | None = None


# A drawing (spec 15) as the browser sends it, by its kind; its id is the
# path's. Each kind of drawing is one more member of Drawing
class HorizontalLine(LineStyle):
    kind: Literal["hline"]
    price: FiniteFloat


# A point of the chart: an instant (Unix seconds) and a price
class DrawingPoint(BaseModel):
    time: int
    price: FiniteFloat


class TrendLine(LineStyle):
    kind: Literal["trend"]
    points: Annotated[list[DrawingPoint], Field(min_length=2, max_length=2)]
    # Carried on to both edges of the pane (a double click), the points kept
    extended: bool = False


# A rectangle between two opposite corners, as drawn
class Rectangle(LineStyle):
    kind: Literal["rect"]
    points: Annotated[list[DrawingPoint], Field(min_length=2, max_length=2)]
    # Stretched across the whole pane (a double click), the points kept
    extended: bool = False


# A position, long or short, planned rather than an order: its entry, stop
# and target (prices) from its start to its end (instants)
class Position(BaseModel):
    locked: bool | None = None
    entry: FiniteFloat
    stop: FiniteFloat
    target: FiniteFloat
    start: int
    end: int
    # Placed by a fill: its start is drawn on the candle it falls in
    onCandle: bool | None = None


class LongPosition(Position):
    kind: Literal["long"]


class ShortPosition(Position):
    kind: Literal["short"]


Drawing = Annotated[
    HorizontalLine | TrendLine | Rectangle | LongPosition | ShortPosition,
    Field(discriminator="kind"),
]


def drawing_key(drawing_id: str) -> str:
    """A drawing's id as saved: a UUID in its one spelling, as PUT takes it;
    anything else as it is, which no drawing has."""
    try:
        return str(UUID(drawing_id))
    except ValueError:
        return drawing_id


# The most (ticker, interval)s a client is subscribed to: a layout's charts
# (MAX_CHARTS in frontend/src/layout.ts)
MAX_SUBSCRIPTIONS = 6
# Symbols the watchlist holds (spec 23)
MAX_WATCHLIST = 30


class KeptStateWrite(BaseModel):
    """What a client keeps under a key: the JSON value, and who it is, so the
    other clients can be told and not it."""

    value: Any
    client_id: str | None = None


# Latest `before` taken (Unix seconds, 9999-12-31): more overflows a date
MAX_BEFORE = 253402300799


def status_message(ib_status: IbStatus, market: Market) -> dict:
    return {"type": "status", "ib": ib_status, "market": market}


def wanted_subscriptions(message: dict) -> tuple[list[tuple[str, Interval]], list[int]] | None:
    """The (ticker, interval)s and the contracts (by con_id, spec 31) a
    subscribe message asks for: each once, at most MAX_SUBSCRIPTIONS in all,
    an invalid one ignored with a WARNING. None, with a WARNING, if it has no
    list of them."""
    entries = message.get("subscriptions")
    if not isinstance(entries, list):
        log.warning("Ignoring an invalid subscribe message: %s", message)
        return None
    # Each one asked for, in the message's order: a contract as its con_id,
    # a ticker as (symbol, interval)
    asked: list[tuple[str, Interval] | int] = []
    for entry in entries:
        if isinstance(entry, dict) and "con_id" in entry:
            con_id = entry["con_id"]
            if not isinstance(con_id, int) or isinstance(con_id, bool) or con_id <= 0:
                log.warning("Ignoring an invalid subscription: %s", entry)
            elif con_id not in asked:
                asked.append(con_id)
            continue
        symbol = entry.get("symbol") if isinstance(entry, dict) else None
        interval = entry.get("interval") if isinstance(entry, dict) else None
        # A blank one is a chart with no ticker yet (the page never sends it)
        if not isinstance(symbol, str) or not symbol.strip() or interval not in INTERVALS:
            log.warning("Ignoring an invalid subscription: %s", entry)
            continue
        # As Contracts.underlying reads it, so spy and SPY count once
        ticker = (symbol.strip().upper(), interval)
        if ticker not in asked:
            asked.append(ticker)
    if len(asked) > MAX_SUBSCRIPTIONS:
        log.warning(
            "Subscribing to only the first %d of %d: %s", MAX_SUBSCRIPTIONS, len(asked), asked
        )
        # The first ones in the message's order
        asked = asked[:MAX_SUBSCRIPTIONS]
    contracts = [one for one in asked if isinstance(one, int)]
    wanted = [one for one in asked if not isinstance(one, int)]
    return wanted, contracts


async def receive_requests(
    websocket: WebSocket,
    subscriptions: Subscriptions,
    client: Listener,
    account: AccountStream,
    quotes: WatchlistQuotes,
    entry_quotes: EntryQuotes,
    chain_quotes: ChainQuotes,
    internals: Internals,
    loaded_message: Callable[[], dict],
    trails: TrailEngine,
    brake: TradingBrake,
    logs: LogBuffer,
    on_subscribed: Callable[[list[str]], None] = lambda symbols: None,
):
    """Serve what client asks for until it closes: the list each of its
    subscribe messages asks for, and the account or the watchlist's quotes
    if it asks to watch them."""
    with suppress(WebSocketDisconnect):
        while True:
            message = await websocket.receive_json()
            kind = message.get("type") if isinstance(message, dict) else None
            if kind == "watch_account":
                account.add(client)
                trails.add(client)
                brake.add(client)
                continue
            if kind == "watch_loaded":
                client(loaded_message())
                continue
            if kind == "watch_logs":
                logs.watch(client)
                continue
            if kind == "unwatch_logs":
                logs.unwatch(client)
                continue
            if kind == "watch_watchlist":
                await quotes.watch(client)
                continue
            if kind == "unwatch_watchlist":
                quotes.unwatch(client)
                continue
            if kind == "watch_entry_quote":
                symbol, con_id = message.get("symbol"), message.get("con_id")
                if isinstance(symbol, str) and (
                    con_id is None or (isinstance(con_id, int) and not isinstance(con_id, bool))
                ):
                    await entry_quotes.watch(client, symbol, con_id)
                continue
            if kind == "unwatch_entry_quote":
                entry_quotes.unwatch(client)
                continue
            if kind == "watch_chain_quotes":
                symbol, con_ids = message.get("symbol"), message.get("con_ids")
                if (
                    isinstance(symbol, str)
                    and isinstance(con_ids, list)
                    and all(isinstance(c, int) and not isinstance(c, bool) for c in con_ids)
                ):
                    await chain_quotes.watch(client, symbol, con_ids)
                continue
            if kind == "unwatch_chain_quotes":
                chain_quotes.unwatch(client)
                continue
            if kind == "watch_internals":
                internals.watch(client)
                continue
            if kind == "unwatch_internals":
                internals.unwatch(client)
                continue
            if kind != "subscribe":
                continue
            asked = wanted_subscriptions(message)
            if asked is None:
                continue
            wanted, contracts = asked
            try:
                await subscriptions.subscribe(client, wanted, contracts)
            except ConnectionError as error:
                log.warning("Not subscribing to %s, contracts %s: %s", wanted, contracts, error)
            else:
                on_subscribed(list(dict.fromkeys(symbol for symbol, _ in wanted)))


def premarket_headers(candles) -> dict[str, str]:
    """X-Premarket-Error, if IB failed to give the pre-market candles asked
    for (the CandleCache's Candles say so)."""
    error = getattr(candles, "premarket_error", None)
    if not error:
        return {}
    # A header is one line of latin-1
    return {"X-Premarket-Error": " ".join(error.split()).encode("latin-1", "replace").decode()}


# The settings that start a GEX cycle when they change, and those whose
# change shows on the charts: pages reload
GEX_FIELDS = {
    "gex_watchlist",
    "gex_cycle_seconds",
    "gex_batch_size",
    "gex_batch_timeout",
    "gex_strike_window_pct",
    "gex_em_multiple",
}
VISIBLE_FIELDS = GEX_FIELDS | {
    "candle_history_sessions",
    "premarket_candles",
    "liq_watchlist",
    "liq_depth_rows",
    "liq_sample_seconds",
}


def create_app(
    connection: IBConnection,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
    sleep: Callable[[float], Awaitable] = asyncio.sleep,
    frontend: Path | None = None,
    logs: LogBuffer | None = None,
    engine: Engine | None = None,
) -> FastAPI:
    """The API; with frontend, the folder of the built frontend
    (frontend/dist), also the page at /, from the same origin as /api and /ws
    (the desktop app, spec 16)."""
    config = connection.config
    # The backend's logs, for the logs panel (spec 47); main.py's is the one
    # attached to the loggers
    logs = logs or LogBuffer()
    logs.base_level = config.log_level
    # The page's overrides of config, in memory (spec 24)
    settings = Settings(config)
    contracts = Contracts(
        connection.ib, config.gex_strike_window_pct, config.gex_em_multiple, now=now
    )
    store = Store(config.db_path)
    kept_state_backup = KeptStateBackup(store, config.db_path.with_name("kept-state.json"))
    candle_cache = CandleCache(
        connection.ib,
        store,
        contracts,
        config.candle_history_sessions,
        now=now,
        premarket=config.premarket_candles,
    )
    subscriptions = Subscriptions(
        connection.ib,
        contracts,
        candle_cache,
        now=now,
        store=store,
        sleep=sleep,
        liq_watchlist=config.liq_watchlist,
        depth_rows=config.liq_depth_rows,
        sample_seconds=config.liq_sample_seconds,
    )
    chain = Chain(
        connection.ib,
        contracts,
        config.gex_batch_size,
        config.gex_batch_timeout,
        now=now,
        lines=subscriptions.lines,
    )
    search = Search(connection.ib)
    account = AccountStream(
        connection.ib,
        now=now,
        sleep=sleep,
        client_id=lambda: connection.config.ib_client_id,
        future=contracts.future_month,
        front=contracts.future,
        known_front=contracts.known_future,
    )
    journal = Journal(store, candle_cache, now=now)
    companion = Companion(
        engine or ClaudeEngine(config.db_path.with_name("companion")),
        config.db_path.with_name("playbook.md"),
        account.last,
        lambda: settings.effective,
        now,
        journal,
        # The engine is made below
        trails=lambda: trails.rows(),
    )
    market_clock = MarketClock(contracts, MARKET_CLOCK, now)

    def refuse_growing():
        orders.refuse_over_daily_loss()
        brake.refuse_growing()

    closer = Closer(
        connection.ib,
        lambda: connection.config.ib_client_id,
        now=now,
        sleep=sleep,
        reject=lambda trade, code, text: rejections.report(trade, code, text),
        live_unrealized=account.live_unrealized,
        refuse_open=refuse_growing,
        session=market_clock.session,
        price=lambda contract, action: orders.closing_price(contract, action),
        underlying_price=lambda symbol: orders.underlying_price(symbol),
        underlying=contracts.underlying,
        future=contracts.future_month,
        offset=lambda: settings.effective.order_outside_rth_offset_percent,
    )
    trails = TrailEngine(
        connection.ib,
        closer,
        store,
        account,
        subscriptions,
        market_clock.session,
        TrailCandles(subscriptions, candle_cache, now=now),
        now=now,
        sleep=sleep,
    )
    closer.trails = trails
    quotes = WatchlistQuotes(subscriptions, store, now=now, sleep=sleep)
    entry_quotes = EntryQuotes(subscriptions, now=now, sleep=sleep)
    chain_quotes = ChainQuotes(subscriptions, now=now, sleep=sleep)
    internals = Internals(subscriptions, market_clock, store, now=now, sleep=sleep)
    orders = Orders(
        connection.ib,
        contracts,
        account,
        lambda: settings.effective,
        now=now,
        level_1=subscriptions.level_1_of,
        session=market_clock.session,
        lines=subscriptions.lines,
        # The brake is made below, with the journal it reads
        brake=lambda: brake.refuse_open(),
    )
    loaded = Loaded(lambda: list(scheduler.watchlist), lambda: list(subscriptions.liq_watchlist))
    scheduler = Scheduler(
        chain,
        contracts,
        subscriptions,
        store,
        candle_cache,
        config.gex_watchlist,
        config.gex_cycle_seconds,
        now=now,
        loaded=loaded,
    )

    # Each part reads the effective config when its table row says (spec 24)
    settings.on_change += [
        scheduler.apply,
        chain.apply,
        contracts.apply,
        candle_cache.apply,
        subscriptions.apply,
        connection.apply,
        lambda config: logs.apply_levels(config.log_level),
    ]

    # Every /ws client's outbox, to tell each page a change was applied
    clients: set[Callable[[dict], None]] = set()

    async def refresh(changed: set[str]):
        """Bring each part that reads a changed setting up to date at once
        (spec 24): a new GEX cycle, the strike windows forgotten, the
        candles' cover dropped, the liquidity streams reopened; then tell
        every page, unless nothing visible changed (the log level, the IB
        connection, which reconnects by itself)."""
        if changed & GEX_FIELDS:
            scheduler.restart()
        if changed & {"gex_strike_window_pct", "gex_em_multiple"}:
            contracts.forget_bands()
            chain.forget()
        if "candle_history_sessions" in changed:
            await candle_cache.forget_cover()
        subscriptions.refresh_liquidity(changed)
        if "premarket_candles" in changed:
            subscriptions.reopen_candles()
        if changed & {"gex_watchlist", "liq_watchlist"}:
            notify_clients(loaded.message())
        if changed & VISIBLE_FIELDS:
            for send in list(clients):
                send({"type": "settings"})

    def notify_clients(message: dict):
        for send in list(clients):
            send(message)

    # The id each /ws client gave (?client_id=): a write of the kept state is
    # not told back to the client that made it
    client_ids: dict[Callable[[dict], None], str] = {}

    def current_frontend() -> str:
        return frontend_version(frontend if frontend is not None else SOURCE)

    def notify_kept_state(key: str, value: Any, writer: str | None):
        message = {"type": "kept_state", "key": key, "value": value, "frontend": current_frontend()}
        for send in list(clients):
            if writer is None or client_ids.get(send) != writer:
                send(message)

    def on_loaded(symbol: str, kind: str, on: bool):
        """A ticker was loaded or let go of (spec 26): its GEX or liquidity
        starts or stops, and every page is told."""
        if kind == "gex":
            if on:
                scheduler.load_now(symbol)
        else:
            subscriptions.load_liquidity(symbol, on)
        notify_clients(loaded.message())

    loaded.on_change.append(on_loaded)

    # The watch looks at the orders all the time: the pages are told from there
    def brake_spoils() -> tuple[str, str] | None:
        brake.refresh()
        return brake.spoils()

    entry_watch = EntryWatch(
        connection.ib,
        lambda: connection.config.ib_client_id,
        subscriptions,
        contracts.underlying,
        account,
        lambda: settings.effective,
        notify_clients,
        sleep=sleep,
        brake=brake_spoils,
    )

    rejections = Rejections(
        connection.ib,
        lambda: connection.config.ib_client_id,
        notify_clients,
        holds=lambda order_id, code: closer.holds_rejection(order_id, code)
        or orders.holds_rejection(order_id, code)
        or entry_watch.holds_rejection(order_id, code),
    )

    async def underlying_price(symbol: str, at: datetime) -> float | None:
        return await price_at(connection.ib, await contracts.underlying(symbol), at)

    fills = Fills(
        connection.ib,
        lambda: (connection.ib.managedAccounts() or [""])[0],
        notify_clients,
        now,
        sleep,
        store,
        account.held,
        underlying_price,
        contracts.future_info,
        # The engine is made below
        trailed=lambda order_id: trails.trailed(order_id),
    )

    async def option_delta(con_id: int) -> float | None:
        return await orders.delta(await contracts.by_con_id(con_id))

    trade_journal = TradeJournal(
        connection.ib,
        store,
        account.last,
        notify_clients,
        now,
        underlying_price,
        option_delta,
        orders.loss_sent,
        contracts.future_info,
    )

    brake = TradingBrake(
        connection.ib,
        trade_journal,
        store,
        lambda: settings.effective,
        now,
        kept_state_backup.changed,
    )
    settings.on_change.append(brake.apply)

    # The executions IB sends no event for (TWS's, another client's) are in its answers
    def on_executions():
        fills.catch_up()
        trade_journal.on_executions()

    account.on_executions = on_executions
    pruning: set[asyncio.Task] = set()

    # Each account message may show a position closed: its old marks go
    def prune_fills(message: dict):
        if message.get("type") == "account":
            try:
                task = asyncio.get_running_loop().create_task(fills.prune())
            except RuntimeError:  # not on the loop: the next message will do
                return
            pruning.add(task)
            task.add_done_callback(pruning.discard)

    account.listeners.add(prune_fills)
    # ... or a stop put on it
    account.listeners.add(lambda message: trade_journal.wake())

    resubscribing: set[asyncio.Task] = set()
    starting_account: set[asyncio.Task] = set()

    # What IB's old connection held is gone with it: its waits are given up,
    # and what clients watch is requested again from the new one
    def on_ib_status(status: IbStatus):
        if status == "disconnected":
            scheduler.interrupt()
            subscriptions.interrupt()
            account.interrupt()
            trade_journal.interrupt()
            quotes.interrupt()
            entry_quotes.interrupt()
            chain_quotes.interrupt()
            internals.interrupt()
            trails.interrupt()
            brake.refresh()
        else:
            task = asyncio.create_task(subscriptions.resubscribe())
            resubscribing.add(task)
            task.add_done_callback(resubscribing.discard)
            task = asyncio.create_task(account.start())
            starting_account.add(task)
            task.add_done_callback(starting_account.discard)

    def on_connectivity(available: bool):
        if available:
            account.resume()
        else:
            scheduler.interrupt()
            account.interrupt()
            trade_journal.interrupt()
            internals.pause()
            trails.interrupt()
        brake.refresh()
        notify_clients(status_message(ib_status(), scheduler.market))

    def ib_status() -> IbStatus:
        return connection.status if connection.ib.upstream_available else "disconnected"

    async def load_settings():
        """Apply the overrides kept in the kept state, before anything starts:
        no page needs to be open for them to be in force."""
        try:
            overrides = overrides_of((await store.kept_state()).get("settings"))
        except Exception as error:
            log.warning("Stored settings not read, the environment's apply: %s", error)
            return
        if overrides:
            settings.replace(usable(overrides))

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await kept_state_backup.restore()
        await load_settings()
        await brake.load()
        connection.on_status.append(on_ib_status)
        connection.on_connectivity.append(on_connectivity)
        rejections.start()
        fills.start()
        trade_journal.start()
        await connection.start()
        await trails.start()
        entry_watch.start()
        scheduler.on_market.append(subscriptions.on_market)
        await scheduler.start()
        watching_candles = asyncio.create_task(subscriptions.watch_candles())
        internals.start()
        yield
        watching_candles.cancel()
        journal.stop()
        await scheduler.stop()
        scheduler.on_market.remove(subscriptions.on_market)
        account.stop()
        quotes.stop()
        entry_quotes.stop()
        chain_quotes.stop()
        internals.stop()
        await trails.stop()
        await entry_watch.stop()
        await connection.stop()
        rejections.stop()
        fills.stop()
        trade_journal.stop()
        connection.on_status.remove(on_ib_status)
        connection.on_connectivity.remove(on_connectivity)
        for task in resubscribing | starting_account:
            task.cancel()
        await kept_state_backup.flush()

    app = FastAPI(title="TradeGamma", lifespan=lifespan)
    app.state.settings = settings
    app.state.loaded = loaded
    app.state.closer = closer
    app.state.trails = trails
    app.state.brake = brake
    app.state.rejections = rejections
    app.state.subscriptions = subscriptions
    # A day of liquidity is several MB of JSON
    app.add_middleware(GZipMiddleware, minimum_size=500)

    # What asks IB, while it's down, is a 503 rather than an answer never coming
    def require_ib():
        if connection.status != "connected" or not connection.ib.upstream_available:
            raise ConnectionError("IB is disconnected")

    @app.exception_handler(UnknownTicker)
    def unknown_ticker(request: Request, error: UnknownTicker):
        return JSONResponse({"error": str(error)}, status_code=404)

    @app.exception_handler(NoCandles)
    def no_candles(request: Request, error: NoCandles):
        return JSONResponse({"error": str(error)}, status_code=404)

    @app.exception_handler(NoSpot)
    def no_spot(request: Request, error: NoSpot):
        return JSONResponse({"error": str(error)}, status_code=503)

    @app.exception_handler(NoHours)
    @app.exception_handler(ConnectionError)
    def needs_ib(request: Request, error: Exception):
        sent = {"sent": True} if isinstance(error, Unconfirmed) else {}
        return JSONResponse({"error": str(error)} | sent, status_code=503)

    @app.exception_handler(Refused)
    def refused(request: Request, error: Refused):
        sent = {"sent": True} if isinstance(error, RefusedButSent) else {}
        return JSONResponse({"error": str(error)} | sent, status_code=409)

    @app.exception_handler(NotSubscribed)
    def not_subscribed(request: Request, error: NotSubscribed):
        return JSONResponse({"error": str(error)}, status_code=403)

    @app.get("/api/logs")
    async def get_logs(after: int = 0, level: str | None = None):
        """The kept backend logs after the id, from the level up: what a page
        missed while its socket was down."""
        return {"entries": logs.since(after, level)}

    @app.delete("/api/logs", status_code=204)
    async def delete_logs():
        logs.clear()

    @app.get("/api/health")
    def health():
        return {"ib": ib_status(), "market": scheduler.market}

    @app.get("/api/market-hours")
    async def market_hours():
        """SPY's regular and extended sessions, as IB lists them (Unix seconds
        of each one's start and end): the US market's, whatever ticker is open.
        The top bar's indicator tells pre-market, open and post-market by them."""
        require_ib()
        regular, extended = await contracts.market_hours(
            await contracts.underlying(MARKET_CLOCK), now()
        )

        def spans(sessions):
            return [
                {"start": int(session.start.timestamp()), "end": int(session.end.timestamp())}
                for session in sessions
            ]

        return {"regular": spans(regular), "extended": spans(extended)}

    @app.post("/api/ib/reconnect")
    async def reconnect_ib():
        """Try IB now instead of at the end of the wait; the status once the
        attempt has finished (connected already, nothing is done)."""
        await connection.reconnect_now()
        return {"ib": ib_status()}

    @app.post("/api/close/{con_id}")
    async def close_holding(con_id: int, body: CloseRequest):
        """Close the holding, or half of it (spec 25, ticket 06); `quantity` is
        the signed holding the trader confirmed. A 409 `{"error"}` when refused."""
        return await closer.close(con_id, body.quantity, body.half, body.percent)

    @app.get("/api/break-even-stop/{con_id}")
    async def break_even_preview(con_id: int):
        """What BE Stop would do to the holding now (spec 35): its break-even,
        quantity, `action` (`move` the stops, `replace` them or `create` one),
        `uncovered`, the prices of the underlying stops it replaces
        (`replaces_underlying`) and whether it is `eligible`, else the `reason`. Sends nothing."""
        return await closer.break_even_preview(con_id)

    @app.post("/api/break-even-stop/{con_id}")
    async def break_even_stop(con_id: int, body: BreakEvenRequest):
        """Move the holding's stop to its break-even, or create one (spec 35,
        ADR 0009); `quantity` is the signed holding the trader confirmed. A 409
        `{"error"}` when refused."""
        try:
            return await closer.break_even_stop(con_id, body.quantity)
        finally:
            account.refresh_orders_soon()

    @app.get("/api/break-even-trail/{con_id}")
    async def break_even_trail_preview(con_id: int):
        """What BE Trail would do to the holding now (spec 35): its break-even,
        quantity, the trail `distance` and whether the take profit is kept
        (`take_profit_kept`), the prices of the underlying stops it replaces
        (`replaces_underlying`), and whether it is `eligible`, else the `reason`.
        Sends nothing."""
        return await closer.break_even_trail_preview(con_id)

    @app.post("/api/break-even-trail/{con_id}")
    async def break_even_trail(con_id: int, body: BreakEvenRequest):
        """Replace the holding's stop with a trailing stop that starts at its
        break-even (spec 35, ADR 0009); `quantity` is the signed holding the
        trader confirmed. A 409 `{"error"}` when refused."""
        try:
            return await closer.break_even_trail(con_id, body.quantity)
        finally:
            account.refresh_orders_soon()

    @app.get("/api/protect/{con_id}")
    async def protect_preview(con_id: int, kind: str, price: float):
        """What a `kind` ('stop', 'take_profit', 'trail', or 'underlying_stop'
        or 'underlying_target' at a price of the option's underlying, specs 73
        and 76) at `price` would do
        to the holding now (spec 37): the snapped `price`, `action` (`move`,
        `replace` or `create`), the trail `distance`, the prices of the underlying
        stops it replaces (`replaces_underlying`), and whether it is `eligible`, else the `reason`. Sends nothing."""
        return await closer.protect_preview(con_id, kind, price)

    @app.post("/api/protect/{con_id}")
    async def protect(con_id: int, body: ProtectRequest):
        """Place a stop, a take profit, a trailing stop or an underlying stop
        for the whole holding (spec 37, ADR 0010; spec 73); `quantity` is the signed holding the trader
        confirmed. A 409 `{"error"}` when refused."""
        try:
            return await closer.protect(con_id, body.kind, body.price, body.quantity)
        finally:
            account.refresh_orders_soon()

    @app.get("/api/trails")
    async def get_trails():
        """The connected account's Managed Trails (spec 74)."""
        return {"trails": trails.rows()}

    @app.get("/api/trail/{con_id}")
    async def trail_preview(
        con_id: int,
        price: float,
        mode: Mode,
        source: Literal["share", "premium", "underlying"] | None = None,
        value: float | None = None,
        start_price: float | None = None,
        interval: Interval = "5m",
        move: Literal["live", "close"] = "live",
    ):
        """What placing a Managed Trail would do to the holding now: as a
        stop's preview, with the `value` and `distance` it would trail by.
        Sends nothing."""
        return await trails.preview(
            con_id, source, price, mode, value, start_price, interval, move
        )

    @app.post("/api/trail/{con_id}")
    async def place_trail(con_id: int, body: TrailRequest):
        """Place a Managed Trail (spec 74, ADR 0034): a stop at `price` that
        the backend then moves behind the market, only in the holding's favour.
        A 409 `{"error"}` when refused."""
        require_ib()
        try:
            return await trails.place(con_id, body)
        finally:
            account.refresh_orders_soon()

    @app.put("/api/trail/{con_id}")
    async def edit_trail(con_id: int, body: TrailEditRequest):
        """Change how a trail trails, drag its stop (`stop`), which in `$` and
        `%` changes the distance, or move a waiting one's `start_price`."""
        require_ib()
        try:
            return await trails.edit(con_id, body)
        finally:
            account.refresh_orders_soon()

    @app.post("/api/trail/{con_id}/pause")
    async def pause_trail(con_id: int):
        """The stop stays where it is until the trail is resumed."""
        return await trails.pause(con_id)

    @app.post("/api/trail/{con_id}/resume")
    async def resume_trail(con_id: int):
        """Trail again from the price now."""
        require_ib()
        try:
            return await trails.resume(con_id)
        finally:
            account.refresh_orders_soon()

    @app.post("/api/trail/{con_id}/hand-to-ib")
    async def hand_trail_to_ib(con_id: int, body: BreakEvenRequest):
        """Turn a trail into IB's `TRAIL`, from the level its stop is at now;
        `quantity` is the signed holding the trader saw. If IB turns it down
        the stop is put back and the trail goes on. A 409 `{"error"}` when
        refused."""
        try:
            return await trails.hand_to_ib(con_id, body.quantity)
        finally:
            account.refresh_orders_soon()

    @app.delete("/api/trail/{con_id}", status_code=204)
    async def end_trail(con_id: int):
        """End the trail; its stop stays."""
        await trails.end(con_id)

    @app.get("/api/bracket/{con_id}")
    async def bracket_preview(con_id: int):
        """What a holding's pending Bracket starts from (specs 45 and 55): its
        average and last price, tick, the stop and take profit it already has, and
        whether it is `eligible`, else the `reason`, and `stop_eligible`, for a stop
        alone. Sends nothing."""
        return await closer.bracket_preview(con_id)

    @app.post("/api/bracket/{con_id}")
    async def bracket(con_id: int, body: BracketRequest):
        """Put a stop and a take profit on the whole holding (spec 45, ADR
        0015); `quantity` is the signed holding the trader confirmed. A 409
        `{"error"}` when refused."""
        try:
            return await closer.bracket(con_id, body.stop, body.take_profit, body.quantity)
        finally:
            account.refresh_orders_soon()

    @app.delete("/api/orders/{order_id}")
    async def cancel_order(order_id: int, target: bool = False):
        """Cancel a live order of the account, whichever application placed it,
        with the rest of its Bracket (`order_id` is the row's `id`); a 409
        `{"error"}` when refused or IB doesn't confirm. With `target`, only the
        target of a held option's underlying stop goes (spec 75)."""
        require_ib()
        try:
            return await closer.cancel(order_id, target)
        finally:
            # Also when IB was slow to confirm: the order may be gone by now
            account.refresh_orders_soon()

    @app.put("/api/orders/{order_id}/price")
    async def change_order_price(order_id: int, body: PriceRequest):
        """Change the price of a live order (a limit's, a stop's trigger, the
        underlying's an Underlying stop waits for, or with `target` its
        target's) by resending it with only that changed (spec 32, ADR 0007);
        `order_id` is the row's `id`. The price is snapped to the tick, and the order's
        `price` returned; a 409 `{"error"}` when refused or IB doesn't confirm."""
        require_ib()
        try:
            return await closer.change_price(order_id, body.price, body.target)
        finally:
            account.refresh_orders_soon()

    @app.put("/api/orders/{order_id}/quantity")
    async def change_order_quantity(order_id: int, body: QuantityRequest):
        """Change what a live order, and the rest of its Bracket or OCA group,
        has left to fill (ADR 0019); `order_id` is the row's `id`. A 409
        `{"error"}` when refused or IB doesn't confirm."""
        require_ib()
        try:
            return await closer.change_quantity(order_id, body.quantity)
        finally:
            account.refresh_orders_soon()

    @app.get("/api/account")
    def get_account():
        """The account as last heard of IB; a 503 while nothing is known."""
        message = account.last()
        if message is None:
            return JSONResponse({"error": "no account data yet"}, status_code=503)
        return message

    @app.get("/api/fill-marks")
    async def get_fill_marks():
        """The executions of today's session, an order's together (spec 33,
        ADR 0008): what the charts mark."""
        return {"marks": await store.fill_marks(now().astimezone(ET).date())}

    @app.get("/api/trading-journal")
    async def get_trading_journal():
        """Every trade of the connected account, flat to flat (spec 77, ADR
        0038): `{mode, trades}`, `mode` null while no account is known."""
        return await trade_journal.told()

    @app.put("/api/trading-journal/{trade_id}/setup", status_code=204, response_model=None)
    async def set_trade_setup(trade_id: str, choice: SetupChoice):
        """A trade's setup: the user's, or with `detected` the page's."""
        if not await trade_journal.set_setup(trade_id, choice):
            return JSONResponse({"error": "No such trade"}, status_code=404)

    @app.get("/api/trading-journal/capital")
    async def get_journal_capital():
        """The capital the user entered for the connected account (spec 82,
        ADR 0041): `{mode, first_day, starting, movements, proposed}`,
        `starting` null with none entered."""
        return await trade_journal.capital()

    @app.put("/api/trading-journal/capital", status_code=204, response_model=None)
    async def set_journal_capital(capital: Capital):
        """Keep it, whole; 409 with the reason if it can't be."""
        try:
            await trade_journal.set_capital(capital)
        except CapitalRefused as error:
            return JSONResponse({"error": str(error)}, status_code=409)

    @app.post("/api/orders/preview")
    async def preview_order(request: OpenRequest):
        """What an Open of shares would send, or why it's refused (409);
        nothing is sent (spec 25)."""
        require_ib()
        return await orders.preview(request)

    @app.post("/api/orders/chain")
    async def order_chain(request: OpenRequest):
        """The contracts of a Buy Call / Buy Put to choose from when
        `OPT_SELECTION` is manual (`{"selection": "auto"}` otherwise); sends
        nothing (spec 25, ticket 05)."""
        require_ib()
        return await orders.chain(request)

    @app.post("/api/orders")
    async def place_order(request: OpenRequest):
        """Open shares with their Bracket once the rules allow it (409 with
        the reason if not); returns once IB has taken the order."""
        require_ib()
        return await orders.place(request)

    @app.get("/api/candles/contract/{con_id}")
    async def contract_candles(con_id: int, interval: Interval = "5m"):
        """The candles of the contract IB knows by con_id (an option
        position's id, spec 31), regular hours like a ticker's: from IB's
        TRADES, or its MIDPOINT (no volume) if it has no trades, which
        X-Candles-Source says. 404 with the reason if IB doesn't recognise it
        or has no candles of it. No pre-market, sessions or earlier stretch."""
        found, source = await candle_cache.contract_candles(con_id, interval)
        return JSONResponse(found, headers={"X-Candles-Source": source})

    @app.get("/api/candles/{symbol}")
    async def candles(
        symbol: str,
        interval: Interval = "5m",
        date: date | None = None,
        before: int | None = Query(None, ge=0, le=MAX_BEFORE),
    ):
        """The history of candles up to a past session, or up to the last one.
        With before (Unix seconds), date ignored, the earlier stretch: the 10
        sessions before the one it is in; X-Candles-End says whether IB has
        no more before them (false: unknown, or there may be). With the
        pre-market setting on, those of the intervals that have it come among
        them, marked "premarket": true; if IB failed to give them,
        X-Premarket-Error says why (spec 30)."""
        if before is None:
            candles = await candle_cache.candles(symbol, interval, date)
            return JSONResponse(candles, headers=premarket_headers(candles))
        earlier, end = await candle_cache.earlier(symbol, interval, before)
        return JSONResponse(
            earlier,
            headers={"X-Candles-End": "true" if end else "false"} | premarket_headers(earlier),
        )

    @app.get("/api/candles/{symbol}/daily")
    async def daily_candles(symbol: str, date: date | None = None):
        """The daily candles the indicators are worked out from: a stock's
        1d candles, and a future's made of its sessions' regular hours,
        9:30 to 16:00 ET (spec 71), which IB's daily bars of it are not."""
        return await candle_cache.daily(symbol, date)

    @app.get("/api/future/{symbol}")
    async def future(symbol: str):
        """What a continuous future's chart needs (spec 71): its front month,
        how it ticks (its minimum tick, and the decimals a price is written
        with), its multiplier, and its sessions from now on as IB lists them,
        in Unix seconds. 404 for a ticker that isn't one IB knows."""
        if not is_continuous(symbol):
            return JSONResponse({"error": f"{symbol} is not a future"}, status_code=404)
        require_ib()
        info = await contracts.future(symbol)
        at = now()
        return {
            "symbol": symbol.strip().upper(),
            "month": info.contract.localSymbol,
            "contract_month": info.contract_month,
            "name": info.name,
            "min_tick": info.min_tick,
            "decimals": decimals(info.min_tick),
            "multiplier": info.multiplier,
            "sessions": [
                {"start": int(s.start.timestamp()), "end": int(s.end.timestamp())}
                for s in info.sessions
                if s.end > at
            ],
        }

    @app.get("/api/search")
    async def search_tickers(q: str = ""):
        """The tickers that match q, by symbol or name, that can be profiled:
        none for nothing typed, IB up or not."""
        if not q.strip():
            return []
        require_ib()
        return await search.find(q)

    @app.get("/api/session/{symbol}")
    async def session(symbol: str) -> date:
        """The latest session to have opened: the one in progress, or outside
        regular hours the last one (Friday's on a weekend), as IB lists them."""
        require_ib()
        return await contracts.session(await contracts.underlying(symbol, future=True), now())

    @app.exception_handler(NotLoaded)
    async def not_loaded(_, error: NotLoaded):
        return JSONResponse({"error": str(error), "not_loaded": True}, status_code=404)

    @app.get("/api/loaded")
    async def loaded_now():
        """What's loaded and what's recorded, as /ws's watch_loaded tells it:
        for a client with no socket, the TradingView extension (spec 59)."""
        return loaded.message()

    @app.put("/api/loaded/{symbol}/{kind}", status_code=204, response_model=None)
    async def load(symbol: str, kind: str):
        """Load the ticker's GEX or liquidity (spec 26). With IB up it must
        know the ticker (404); with it down the choice is kept and applies
        once IB is back. An index has no liquidity (409)."""
        symbol = symbol.strip().upper()
        if kind not in KINDS:
            return JSONResponse({"error": f"Unknown kind: {kind}"}, status_code=422)
        if is_continuous(symbol):
            return JSONResponse(
                {"error": f"{symbol} is a future: no GEX nor liquidity"}, status_code=409
            )
        if kind == "liquidity" and symbol in INDICES:
            return JSONResponse({"error": f"{symbol} is an index: no liquidity"}, status_code=409)
        if ib_status() == "connected":
            await contracts.underlying(symbol)
        loaded.set(symbol, kind, True)  # type: ignore[arg-type]

    @app.delete("/api/loaded/{symbol}/{kind}", status_code=204, response_model=None)
    async def unload(symbol: str, kind: str):
        """Let go of the ticker's GEX or liquidity, if it was loaded."""
        if kind not in KINDS:
            return JSONResponse({"error": f"Unknown kind: {kind}"}, status_code=422)
        loaded.set(symbol.strip().upper(), kind, False)  # type: ignore[arg-type]

    @app.get("/api/profile/{symbol}")
    async def profile(symbol: str, snapshot: int | Literal["latest"] | None = None):
        """What to show now (a snapshot taken now, or outside regular hours
        the latest recorded), or a recorded one: the latest or by id. A
        ticker whose GEX isn't loaded shows its latest recorded, or 404."""
        if snapshot is None:
            return gex.profile(await scheduler.snapshot_now(symbol))
        symbol = symbol.strip().upper()
        recorded = await store.load(symbol, snapshot)
        if recorded is None:
            return JSONResponse(
                {"error": f"No recorded snapshot {snapshot} of {symbol}"}, status_code=404
            )
        return gex.profile(recorded)

    @app.get("/api/profiles/{symbol}")
    async def profiles(symbol: str, date: date | None = None):
        """The recorded profiles of a session (today's by default) to choose from."""
        return await store.profiles(symbol.strip().upper(), date or now().astimezone(ET).date())

    @app.get("/api/snapshots/{symbol}")
    async def snapshots(symbol: str, date: date | None = None):
        """Every snapshot recorded of a session (today's by default), its id
        and when it was taken, oldest first, asking IB nothing: the replay
        (spec 64) reads each with /api/profile as its clock reaches it."""
        session = date or now().astimezone(ET).date()
        found = await store.snapshots(symbol.strip().upper(), session)
        return [{"id": snapshot_id, "ts": iso_utc(ts)} for snapshot_id, ts in found]

    @app.get("/api/liquidity/{symbol}")
    async def liquidity(symbol: str, day: str | None = Query(None, alias="date")):
        """What was recorded of a session's liquidity (today's by default),
        asking IB nothing: the samples of the book and the groups of trades."""
        try:
            session = date.fromisoformat(day) if day else now().astimezone(ET).date()
        except ValueError:
            return JSONResponse({"error": f"Invalid date: {day}"}, status_code=400)
        symbol = symbol.strip().upper()
        return {
            "symbol": symbol,
            "session_date": session.isoformat(),
            "samples": await store.book_samples(symbol, session),
            "groups": await store.trade_groups(symbol, session),
        }

    @app.get("/api/bench/symbols")
    async def bench_symbols() -> list[str]:
        """The tickers with 1-minute candles recorded: what the test bench
        (spec 70) runs over with none given."""
        return await store.candle_symbols("1m")

    @app.get("/api/bench/candles/{symbol}")
    async def bench_candles(symbol: str):
        """Every 1-minute and daily candle recorded of a ticker, asking IB
        nothing, even connected: the pre-market's too while its setting is on,
        as the charts have them, and the sessions of history a chart loads."""
        symbol = symbol.strip().upper()
        every = 1_000_000
        minutes = await store.candles(
            symbol, "1m", every, premarket=candle_cache.premarket and not is_continuous(symbol)
        )
        return {
            "minutes": candle_cache.mark(symbol, "1m", minutes),
            "daily": candle_cache.mark(symbol, "1d", await store.candles(symbol, "1d", every)),
            "history_sessions": candle_cache.history_sessions,
        }

    @app.post("/api/bench/runs")
    async def bench_run(run: BenchRun):
        """Keep a run of the test bench and its setups: its id and theirs."""
        row = {
            "time": iso_utc(now()),
            "playbook": run.playbook,
            "variants": json.dumps(run.variants),
            "engine": run.engine,
            "tickers": json.dumps(run.tickers),
            "sessions": json.dumps(run.sessions),
            "missing": json.dumps(run.missing),
        }
        setups = [s.model_dump() | {"blocked": json.dumps(s.blocked)} for s in run.setups]
        run_id, setup_ids = await store.save_bench_run(row, setups)
        return {"id": run_id, "setups": setup_ids}

    @app.post("/api/bench/setups/{setup_id}/judge")
    async def bench_judge(setup_id: int, asked: BenchQuestion):
        """Ask the companion about a setup of a run and keep its answer (spec
        70, step 2): a call on the user's subscription."""
        # Looked for first: a call with nowhere to keep it would be wasted
        if not await store.has_bench_setup(setup_id):
            return JSONResponse({"error": "No such setup"}, status_code=404)
        reply = await companion.judge(asked)
        if reply.answer is not None:
            await store.save_bench_answer(setup_id, json.dumps(reply.answer), companion.engine.model)
        return reply

    @app.get("/api/internals")
    async def get_internals(session: date | None = None):
        """The market internals of a regular session by minute (spec 65),
        today's by default, or the last one's on a day with none: TICK and
        TRIN, ADD and VOLD where they were recorded (since `recorded_from`),
        and `notice` with why some are missing."""
        return await internals.session(session)

    @app.get("/api/sessions/{symbol}")
    async def sessions(symbol: str):
        return await store.sessions(symbol.strip().upper())

    @app.get("/api/settings")
    async def get_settings():
        """The environment's settings and the effective ones, the page's
        overrides laid over them (spec 24); needs no IB."""
        return settings.told()

    async def apply_overrides(overrides: dict, client_id: str | None):
        """Make these the whole set of overrides: validated, kept in the kept
        state, applied at once and told to the other pages. A 422
        {"error", "field"} keeps the previous set."""
        try:
            changed = settings.replace(overrides)
        except SettingError as error:
            return JSONResponse({"error": str(error), "field": error.field}, status_code=422)
        row = {"version": 1, "overrides": settings.overrides}
        await store.save_kept_state("settings", row)
        notify_kept_state("settings", row, client_id)
        kept_state_backup.changed()
        await brake.save()
        await refresh(changed)

    @app.put("/api/settings", status_code=204, response_model=None)
    async def put_settings(request: Request, client_id: str | None = None):
        """Replace the whole set of overrides (an empty one clears it); they
        are kept and applied at startup too."""
        try:
            body = await request.json()
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return JSONResponse({"error": "Expected an object", "field": None}, status_code=422)
        return await apply_overrides(body, client_id)

    @app.get("/api/kept-state")
    async def kept_state():
        """Every key of the kept state that is held, with its value (ADR 0013)."""
        kept = await store.kept_state()
        return {key: value for key, value in kept.items() if key not in BACKEND_KEYS}

    @app.put("/api/kept-state/{key}", status_code=204, response_model=None)
    async def keep_state(key: str, body: KeptStateWrite):
        """Keep the value under the key, whole. 404 for a key the kept state
        doesn't hold, 413 for a value over MAX_KEPT_STATE_BYTES of JSON."""
        if key not in KEPT_STATE_KEYS - BACKEND_KEYS:
            return JSONResponse({"error": "Unknown key"}, status_code=404)
        if len(json.dumps(body.value).encode()) > MAX_KEPT_STATE_BYTES:
            return JSONResponse({"error": "Value too large"}, status_code=413)
        if key == "settings":
            # The settings are applied, not just kept
            overrides = overrides_of(body.value)
            if overrides is None:
                return JSONResponse({"error": "Expected overrides", "field": None}, status_code=422)
            return await apply_overrides(overrides, body.client_id)
        await store.save_kept_state(key, body.value)
        notify_kept_state(key, body.value, body.client_id)
        kept_state_backup.changed()

    @app.delete("/api/kept-state/{key}", status_code=204, response_model=None)
    async def forget_state(key: str, client_id: str | None = None):
        """Forget the key, if it's kept; the other clients are told."""
        if key not in KEPT_STATE_KEYS - BACKEND_KEYS:
            return JSONResponse({"error": "Unknown key"}, status_code=404)
        if key == "settings":
            # No overrides: the environment's values again
            await apply_overrides({}, client_id)
            await store.delete_kept_state(key)
            notify_kept_state(key, None, client_id)
            return
        await store.delete_kept_state(key)
        notify_kept_state(key, None, client_id)
        kept_state_backup.changed()

    @app.exception_handler(EngineError)
    def no_engine(request: Request, error: EngineError):
        return JSONResponse({"error": str(error)}, status_code=503)

    @app.exception_handler(UnreadableAnswer)
    def unreadable_answer(request: Request, error: UnreadableAnswer):
        return JSONResponse({"error": str(error)}, status_code=502)

    @app.post("/api/companion/analyze")
    async def analyze(briefing: Briefing):
        """What the companion recommends of a ticker's briefing (spec 57)."""
        return await companion.analyze(briefing)

    @app.post("/api/companion/ask")
    async def ask_companion(asked: Question):
        """The answer to a question about a ticker."""
        return await companion.ask(asked)

    @app.post("/api/companion/premarket")
    async def premarket_brief(briefing: Briefing):
        """A ticker's key levels, gamma regime and plan, before the open."""
        return await companion.premarket(briefing)

    @app.post("/api/companion/wake")
    async def wake_companion(woken: Wakes):
        """What happened to a ticker, judged if the limits allow a call."""
        return await companion.wake(woken)

    @app.get("/api/companion/playbook")
    async def read_playbook():
        """The rules the companion judges by, made from the default if missing."""
        return Playbook.model_construct(text=companion.read_playbook())

    @app.put("/api/companion/playbook", status_code=204, response_model=None)
    async def save_playbook(playbook: Playbook):
        companion.write_playbook(playbook.text)

    @app.get("/api/companion/journal")
    async def companion_journal():
        """The day's recommendations; what the price did since is worked out
        after answering."""
        journal.settle_soon()
        return await journal.today()

    @app.put("/api/companion/journal/{recommendation_id}", status_code=204, response_model=None)
    async def mark_recommendation(recommendation_id: int, mark: Mark):
        """Whether the user found a recommendation useful; null unmarks it."""
        if not await journal.mark(recommendation_id, mark.useful):
            return JSONResponse({"error": "No such recommendation"}, status_code=404)

    @app.get("/api/companion/calls")
    async def companion_calls():
        """The day's calls, with a recommendation or without (spec 70)."""
        return await journal.calls()

    @app.get("/api/companion/status")
    async def companion_status():
        """The day's automatic calls and the subscription's usage."""
        return await companion.status()

    @app.get("/api/watchlist")
    async def watchlist():
        """The watchlist's symbols, in order (spec 23)."""
        return await store.watchlist()

    @app.put("/api/watchlist/{symbol}", status_code=204, response_model=None)
    async def add_to_watchlist(symbol: str, position: Annotated[int | None, Query(ge=0)] = None):
        """Add the symbol at the end if it isn't in the list, once IB knows it
        (404 if not, 503 if IB can't say) and the list has room (409); with a
        position, move it there."""
        symbol = symbol.strip().upper()
        symbols = await store.watchlist()
        if symbol not in symbols:
            if len(symbols) >= MAX_WATCHLIST:
                return JSONResponse({"error": "Watchlist full"}, status_code=409)
            # Only IB can tell whether it's a ticker: with it down or silent
            # (a 503) the list stays as it was
            require_ib()
            await contracts.underlying(symbol, future=True)
            await store.add_watchlist(symbol)
        if position is not None:
            await store.move_watchlist(symbol, position)
        await quotes.list_changed()

    @app.delete("/api/watchlist/{symbol}", status_code=204)
    async def remove_from_watchlist(symbol: str):
        """Remove the symbol, if it's in the list."""
        await store.remove_watchlist(symbol)
        await quotes.list_changed()

    @app.get("/api/drawings/{symbol}")
    async def drawings(symbol: str):
        """The ticker's drawings, in the order they were made."""
        return await store.drawings(symbol.strip().upper())

    @app.put("/api/drawings/{symbol}/{drawing_id}", status_code=204)
    async def save_drawing(symbol: str, drawing_id: UUID, drawing: Drawing):
        """Make the drawing with this id, or replace it."""
        await store.save_drawing(
            symbol.strip().upper(), {"id": str(drawing_id), **drawing.model_dump(exclude_none=True)}
        )

    @app.delete("/api/drawings/{symbol}/{drawing_id}", status_code=204)
    async def delete_drawing(symbol: str, drawing_id: str):
        """Delete the drawing with this id, if there is one: any id that isn't
        one, a UUID or not, has none to delete."""
        await store.delete_drawing(symbol.strip().upper(), drawing_key(drawing_id))

    @app.delete("/api/drawings/{symbol}", status_code=204)
    async def delete_drawings(symbol: str):
        """Delete all of the ticker's drawings."""
        await store.delete_drawings(symbol.strip().upper())

    @app.get("/api/frontend-version")
    async def get_frontend_version() -> dict:
        """The version of the frontend's code, the one each kept_state message
        carries too."""
        return {"version": current_frontend()}

    @app.websocket("/ws")
    async def ws(websocket: WebSocket, client_id: str | None = None):
        await websocket.accept()
        # Every message for this client: status changes, spot and candles
        outbox: asyncio.Queue[dict] = asyncio.Queue()
        send = outbox.put_nowait

        # A change of either IB's status or the market's
        def on_status(_: IbStatus | Market):
            send(status_message(ib_status(), scheduler.market))

        connection.on_status.append(on_status)
        scheduler.on_market.append(on_status)
        clients.add(send)
        if client_id:
            client_ids[send] = client_id
        on_status(connection.status)
        # Reading is also how a closed client is noticed while nothing is sent
        closed = asyncio.create_task(
            receive_requests(
                websocket,
                subscriptions,
                send,
                account,
                quotes,
                entry_quotes,
                chain_quotes,
                internals,
                loaded.message,
                trails,
                brake,
                logs,
                lambda symbols: [orders.warm(symbol) for symbol in symbols],
            )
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
            scheduler.on_market.remove(on_status)
            clients.discard(send)
            client_ids.pop(send, None)
            closed.cancel()
            account.remove(send)
            trails.remove(send)
            brake.remove(send)
            quotes.unwatch(send)
            entry_quotes.unwatch(send)
            chain_quotes.unwatch(send)
            internals.unwatch(send)
            logs.unwatch(send)
            subscriptions.unsubscribe(send)

    # Last, so /api and /ws are matched first
    if frontend is not None:
        app.mount("/", BuiltFrontend(directory=frontend, html=True), name="frontend")

    return app
