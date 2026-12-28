"""The Managed Trails (spec 74, ADR 0034): a stop that rests at IB, whose price
this moves behind the live one, only in the holding's favour, with no page
open. A trail belongs to its holding (account and conId), not to an order id,
and is kept in the store. Its orders go through `Closer`."""

import asyncio
import logging
import sqlite3
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, fields
from datetime import UTC, datetime, timedelta
from functools import partial

from ib_async import IB, Contract, Ticker

from .candles import candle_end
from .closing import Closer, routable
from .level1 import line_key
from .managed_trail import (
    ATR_PERIOD,
    DEFAULT_VALUES,
    clicked_value,
    hand_refusal,
    handed_over,
    mode_level,
    most_protective,
    next_stop,
    trailed_distance,
    wilder_atr,
)
from .market_session import SHARE_TICK, Session
from .options import on_tick
from .protective import underlying_price_of
from .refused import Refused
from .store import Store
from .futures import ticker_of
from .subscriptions import Subscriptions
from .ticks import tick_rule
from .trail_candles import CandlesUnavailable, Key, TrailCandles

log = logging.getLogger(__name__)

# How often the trails are looked at. A value no other stream sleeps: the
# tests' clock tells a poll from a wait by it
CHECK_SECONDS = 0.21
# The least between two changes of a stop
CHANGE_SECONDS = 1.0
# How many changes IB may turn down in a row before the trail pauses
MAX_FAILURES = 3
# The points kept of the stop's path
MAX_PATH = 2000


@dataclass
class Trail:
    """A trail as the store keeps it, and what is only known while it runs."""

    account: str
    con_id: int
    symbol: str
    source: str  # share, premium or underlying
    below: bool  # the stop is under the price followed, else over it
    mode: str
    value: float
    interval: str
    move: str
    start_price: float | None
    state: str  # waiting, trailing or paused
    pause_reason: str | None
    last_sent: float
    path: list
    created_ms: int
    # A dragged `atr` or `candles` trail: its level moves it only once past this
    held_level: float | None = None
    # Not kept
    price: float | None = field(default=None, metadata={"live": True})
    # The line's quote, which no stop is sent at or past
    bid: float | None = field(default=None, metadata={"live": True})
    ask: float | None = field(default=None, metadata={"live": True})
    wanted: float | None = field(default=None, metadata={"live": True})
    # The best price seen at or past the start of a waiting one
    reached: float | None = field(default=None, metadata={"live": True})
    # Where the user last put the stop (placing, dragging or moving it in
    # TWS): the app's own moves are not theirs, for the companion
    user_stop: float | None = None
    lost: bool = field(default=False, metadata={"live": True})  # told as lost
    sent_at: datetime | None = field(default=None, metadata={"live": True})
    failures: int = field(default=0, metadata={"live": True})
    moving: bool = field(default=False, metadata={"live": True})
    # An underlying's: the market was closed, and no price has come since it
    # opened. What traded after hours is no price to move an option's stop by
    closed: bool = field(default=False, metadata={"live": True})
    stale: bool = field(default=False, metadata={"live": True})
    quantity: int = field(default=0, metadata={"live": True})  # the stops' own
    # When it started trailing; None: when it was placed
    since: datetime | None = field(default=None, metadata={"live": True})

    @property
    def stop(self) -> float:
        """The stop's price as IB last showed it."""
        return self.path[-1][1]

    def kept(self) -> dict:
        return {f.name: getattr(self, f.name) for f in fields(self) if not f.metadata.get("live")}

    def forget_price(self):
        """No price is known, nor anything worked out from one."""
        self.price = self.bid = self.ask = self.wanted = self.reached = None

    @property
    def market(self) -> float | None:
        """The price a stop must stay short of: the bid for one that sells, the
        ask for one that buys, else the price followed."""
        return (self.bid if self.below else self.ask) or self.price

    def reaches(self, price: float) -> bool:
        """Whether `price` is at or past the start of a waiting trail."""
        if self.start_price is None:
            return False
        return price >= self.start_price if self.below else price <= self.start_price

    @property
    def by_candles(self) -> bool:
        """Whether its level comes from closed candles."""
        return _by_candles(self.mode, self.move)

    def past(self, level: float, held: float) -> bool:
        """Whether `level` is more protective than `held`."""
        return level != held and self.better(held, level) == level

    def better(self, a: float | None, b: float) -> float:
        """The more protective of two levels."""
        return b if a is None else most_protective([a, b], self.below)


class TrailEngine:
    def __init__(
        self,
        ib: IB,
        closer: Closer,
        store: Store,
        account,
        subscriptions: Subscriptions,
        session: Callable[[], Awaitable[Session]],
        candles: TrailCandles,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
    ):
        self.ib = ib
        self.closer = closer
        self.store = store
        self.account = account
        self.subscriptions = subscriptions
        self.session = session
        self.candles = candles
        self.now = now
        self.sleep = sleep
        self._trails: dict[tuple[str, int], Trail] = {}
        # The market data line each trail holds, by account and conId
        self._lines: dict[tuple[str, int], tuple[Contract, Ticker, Callable]] = {}
        self._listeners: set[Callable[[dict], None]] = set()
        # The trails' own stops by order id, to tell their fills by: one can
        # come after its trail has ended
        self._stops: dict[int, tuple[str, int]] = {}
        self._published: list = []
        # The account last connected: ib_async lists none while IB is gone,
        # and its trails are still drawn then
        self._connected_account = ""
        # The moves under way, and the writes to the store
        self._tasks: set[asyncio.Task] = set()
        self._writes: set[asyncio.Task] = set()
        self._loop: asyncio.Task | None = None
        # One write at a time, each of the trail as it is by then
        self._writing = asyncio.Lock()
        subscriptions.on_reopen.append(self._reopen)

    async def start(self):
        try:
            for row in await self.store.trails():
                trail = Trail(**row)
                self._trails[trail.account, trail.con_id] = trail
        except (OSError, sqlite3.Error) as error:
            log.warning("The stored trails were not read: %s", error)
        self._loop = asyncio.create_task(self._run())

    async def stop(self):
        """Stop following; the stops stay at IB and the trails in the store."""
        tasks = [*self._tasks, *([self._loop] if self._loop else [])]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, *self._writes, return_exceptions=True)
        await self.candles.stop()
        for key in list(self._lines):
            self._release(key)
        self._listeners.clear()

    def interrupt(self):
        """IB is gone: no price is known until it sends one again."""
        account = self._account()
        for trail in self._trails.values():
            if trail.account == account:
                self._lose(trail)
            trail.forget_price()
        self.candles.reload()
        self._publish()

    # --- The pages ------------------------------------------------------------

    def add(self, listener: Callable[[dict], None]):
        self._listeners.add(listener)
        listener({"type": "trails", "trails": self.rows()})

    def remove(self, listener: Callable[[dict], None]):
        self._listeners.discard(listener)

    def rows(self) -> list[dict]:
        """The connected account's trails, as the pages see them."""
        account = self._account()
        rows = []
        for trail in self._trails.values():
            if trail.account != account:
                continue
            item = self._item(trail.con_id)
            tick = _tick(trail.source, item.contract, trail.stop) if item else SHARE_TICK
            candles = []
            if item and trail.mode == "atr":
                candles = self.candles.closed(
                    self._candle_key(item, trail.interval, trail.source)
                )
            rows.append(
                {
                    "con_id": trail.con_id,
                    "symbol": trail.symbol,
                    "source": trail.source,
                    "below": trail.below,
                    "mode": trail.mode,
                    "value": trail.value,
                    "interval": trail.interval,
                    "move": trail.move,
                    "start_price": trail.start_price,
                    "state": trail.state,
                    "pause_reason": trail.pause_reason,
                    # No price to follow: drawn as paused, resumes by itself
                    "lost": trail.price is None,
                    "stop": trail.stop,
                    "distance": _distance(
                        trail.mode, trail.value, trail.stop, trail.below, tick, candles
                    ),
                    "quantity": trail.quantity,
                    "path": trail.path,
                    "user_stop": trail.user_stop,
                }
            )
        return rows

    def _publish(self):
        rows = self.rows()
        if rows == self._published:
            return
        # The path is changed in place
        self._published = [row | {"path": list(row["path"])} for row in rows]
        for listener in list(self._listeners):
            listener({"type": "trails", "trails": rows})

    # --- Notices ----------------------------------------------------------------

    def trailed(self, order_id: int) -> bool:
        """Whether an order is, or was until it ended, a trail's stop."""
        return order_id in self._stops

    def _watch(self, trail: Trail, stops):
        for trade in stops:
            if trade.order.orderId:
                self._stops[trade.order.orderId] = (trail.account, trail.con_id)

    def _unwatch(self, key: tuple[str, int]):
        """The trail was taken away: what fills of its stop is not its doing."""
        self._stops = {i: of for i, of in self._stops.items() if of != key}

    def _tell(self, trail: Trail, event: str, text: str):
        """A notice of what matters in a trail; its moves are none."""
        item = self._item(trail.con_id)
        name = trail.symbol
        if item is not None and item.contract.secType == "OPT":
            name += f" {item.contract.strike:g} {item.contract.right}"
        message = {
            "type": "trail_notice",
            "con_id": trail.con_id,
            "symbol": trail.symbol,
            "event": event,
            "text": f"Trail on {name}{text}",
        }
        for listener in list(self._listeners):
            listener(message)

    def _paused(self, trail: Trail):
        stays = f"Its stop stays at {trail.stop:,.2f}"
        why = {
            "user": f" paused by you. {stays}",
            "moved": f" paused: its stop was moved. It is at {trail.stop:,.2f}",
            "rejected": f" paused: IB turned down {MAX_FAILURES} changes. {stays}",
        }
        self._tell(trail, "paused", why[trail.pause_reason])

    def _lose(self, trail: Trail):
        """The price it follows is gone; told once, and not of a paused one."""
        if trail.price is None or trail.state == "paused":
            return
        trail.lost = True
        self._tell(trail, "lost", f": price lost. Its stop stays at {trail.stop:,.2f}")

    # --- What the user asks -----------------------------------------------------

    def has(self, con_id: int) -> bool:
        return (self._account(), con_id) in self._trails

    def follows_underlying(self, con_id: int) -> bool:
        """Whether the holding's trail moves its Underlying stops."""
        return self._trail(con_id).source == "underlying"

    async def preview(
        self,
        con_id: int,
        source: str | None,
        price: float,
        mode: str,
        value: float | None,
        start_price: float | None = None,
        interval: str = "5m",
        move: str = "live",
    ) -> dict:
        kind = "underlying_stop" if source == "underlying" else "stop"
        preview = await self.closer.protect_preview(con_id, kind, price)
        item = self._item(con_id)
        candles = []
        try:
            source = self._check_source(item, source)
            if preview["eligible"]:
                if source == "underlying":
                    preview["last"] = await self._spot(item, source)
                value = self._value(
                    mode, value, preview["price"], preview["last"], item.contract, source
                )
                interval, move = _interval_of(interval), _move_of(mode, move)
                candles = await self._enough(item, source, mode, value, interval, move)
                if start_price is not None:
                    start_price = await self._start(item, source, start_price)
        except Refused as refused:
            preview |= {"eligible": False, "reason": str(refused)}
        distance = None
        if preview["eligible"]:
            tick = _tick(source, item.contract, preview["price"])
            distance = _distance(
                mode, value, preview["price"], _below(item, source), tick, candles
            )
        return preview | {"value": value, "distance": distance, "start_price": start_price}

    async def place(self, con_id: int, asked) -> dict:
        async with self.closer.working(con_id):
            item = self._item(con_id)
            if item is None:
                raise Refused("The holding is no longer held; nothing was sent")
            source = self._check_source(item, asked.source)
            # A typed value is checked before the stop is sent; without one the
            # click's is read once it is, a tick from the market at least
            if asked.value is not None:
                self._check_value(asked.mode, asked.value)
            start = None
            if asked.start_price is not None:
                start = await self._start(item, source, asked.start_price)
            interval, move = _interval_of(asked.interval), _move_of(asked.mode, asked.move)
            value = DEFAULT_VALUES.get(asked.mode) if asked.value is None else asked.value
            candles = await self._enough(item, source, asked.mode, value, interval, move)
            underlying = source == "underlying"
            # Nothing is asked of IB once the stop is sent: a failure then would
            # leave it with no trail
            last = None
            if asked.value is None:
                last = await self._spot(item, source)
                clicked = on_tick(asked.price, _tick(source, item.contract, asked.price))
                self._value(asked.mode, None, clicked, last, item.contract, source)
            done = await self.closer.place_trail_stop(
                con_id, asked.price, asked.quantity, underlying
            )
            price = done["price"]
            trail = await self._begin(
                item,
                price,
                source=source,
                mode=asked.mode,
                value=self._value(asked.mode, asked.value, price, last, item.contract, source),
                interval=interval,
                move=move,
                start_price=start,
            )
        self._publish()
        tick = _tick(source, item.contract, price)
        distance = _distance(trail.mode, trail.value, price, trail.below, tick, candles)
        behind = (
            f"{int(trail.value)} candles behind" if distance is None else f"{distance:,.2f} behind"
        )
        # What the stop's own notice adds: the take profit sent again, the session
        if underlying:
            at = f"{trail.symbol} {'≤' if trail.below else '≥'} {price:,.2f}"
            placed = f"Underlying stop at {at}"
        else:
            at, placed = f"{price:,.2f}", f"Stop at {price:,.2f}"
        rest = done["notice"].removeprefix(placed)
        if start is None:
            notice = f"Trailing from {at}, {behind}"
        else:
            notice = f"Stop at {at}; trails {behind} once the price reaches {start:,.2f}"
        return done | {"distance": distance, "notice": notice + rest}

    async def follow(self, con_id: int, price: float, distance: float):
        """BE Trail: a `$` trail, `distance` behind, on the stop just put at
        `price`. Within `closer.working`."""
        item = self._item(con_id)
        await self._begin(
            item,
            price,
            source=self._check_source(item, None),
            mode="$",
            value=distance,
            interval="5m",
            move="live",
            start_price=None,
        )
        self._publish()

    async def _begin(self, item, price: float, **how) -> Trail:
        """Keep a new trail on the holding, whose stop was just put at `price`."""
        con_id = item.contract.conId
        trail = Trail(
            account=self._account(),
            con_id=con_id,
            symbol=item.contract.symbol,
            below=_below(item, how["source"]),
            state="trailing" if how["start_price"] is None else "waiting",
            pause_reason=None,
            last_sent=price,
            user_stop=price,
            path=[[int(self.now().timestamp()), price]],
            created_ms=int(self.now().timestamp() * 1000),
            quantity=self._size(
                self.closer.trail_stops(con_id, how["source"] == "underlying")
            ),
            **how,
        )
        self._trails[trail.account, con_id] = trail
        self._watch(trail, self.closer.trail_stops(con_id, how["source"] == "underlying"))
        # Kept first: the loop attaches it too
        await self._save(trail.account, con_id)
        await self._attach(trail)
        return trail

    async def edit(self, con_id: int, asked) -> dict:
        async with self.closer.working(con_id):
            trail = self._trail(con_id)
            mode = asked.mode or trail.mode
            value = trail.value if asked.value is None else asked.value
            if mode != trail.mode and asked.value is None and asked.stop is None:
                raise Refused("A new mode needs its value")
            if asked.value is not None:
                self._check_value(mode, value)
            interval = _interval_of(asked.interval or trail.interval)
            move = _move_of(mode, asked.move or trail.move)
            how = (mode, value, interval, move)
            changed = how != (trail.mode, trail.value, trail.interval, trail.move)
            # A drag alone changes a distance only, never what the candles must be
            if changed and (asked.value is not None or asked.stop is None):
                await self._enough(self._item(con_id), trail.source, *how)
            start = trail.start_price
            if "start_price" in asked.model_fields_set:
                if asked.start_price is None:
                    start = None
                elif start is None:
                    raise Refused("The trail has already started")
                else:
                    start = await self._start(
                        self._item(con_id), trail.source, asked.start_price
                    )
            if asked.stop is not None:
                how = (mode, asked.value, interval, move)
                await self._drag(trail, asked.stop, asked.quantity, *how)
            else:
                self.closer.check_held(con_id, asked.quantity)
                trail.mode, trail.value = mode, value
                trail.interval, trail.move = interval, move
                if changed:
                    trail.held_level = None
            if start != trail.start_price:
                trail.start_price, trail.reached = start, None
                if trail.state == "waiting" and start is None:
                    trail.state = "trailing"
            trail.wanted = None
            await self._save(trail.account, con_id)
        self._publish()
        return {
            "stop": trail.stop,
            "mode": trail.mode,
            "value": trail.value,
            "start_price": trail.start_price,
        }

    async def drag(self, con_id: int, price: float) -> float:
        """The stop's line dragged as any order's is: the same as an edit."""
        async with self.closer.working(con_id):
            trail = self._trail(con_id)
            how = (trail.mode, None, trail.interval, trail.move)
            price = await self._drag(trail, price, None, *how)
            trail.wanted = None
            await self._save(trail.account, con_id)
        self._publish()
        return price

    async def _drag(
        self,
        trail: Trail,
        price: float,
        quantity: float | None,
        mode: str,
        value: float | None,
        interval: str,
        move: str,
    ) -> float:
        """Put the stops where the user drags them, the trail so set; with no
        `value` the drag says it. The price on the tick."""
        price = await self.closer.drag_trail_stop(
            trail.con_id, price, quantity, trail.source == "underlying"
        )
        if value is None:
            value = await self._dragged_value(trail, mode, price)
        trail.mode, trail.value = mode, value
        trail.interval, trail.move = interval, move
        before, trail.user_stop = trail.stop, price
        self._moved_to(trail, price)
        self._hold(trail, before)
        return price

    async def pause(self, con_id: int) -> dict:
        trail = self._trail(con_id)
        if trail.state != "paused":
            trail.state, trail.pause_reason = "paused", "user"
            trail.wanted = trail.reached = None
            self._paused(trail)
            await self._save(trail.account, con_id)
            self._publish()
        return {"state": trail.state}

    async def resume(self, con_id: int) -> dict:
        async with self.closer.working(con_id):
            trail = self._trail(con_id)
            underlying = trail.source == "underlying"
            stops = self.closer.trail_stops(con_id, underlying)
            if not stops:
                raise Refused("The holding has no stop to trail")
            prices = [_stop_price(trail, t) for t in stops]
            price = most_protective(prices, trail.below)
            # Stops left at different prices go to the most protective one
            if len(set(prices)) > 1:
                price = await self.closer.drag_trail_stop(con_id, price, None, underlying)
            self._moved_to(trail, price)
            was_paused = trail.state == "paused"
            trail.state = "trailing" if trail.start_price is None else "waiting"
            # Trailing again from a stop moved elsewhere: no drag holds it
            if trail.pause_reason == "moved":
                trail.held_level = None
            trail.pause_reason = None
            trail.failures, trail.wanted = 0, None
            if was_paused:
                self._tell(trail, "resumed", " resumed")
            await self._save(trail.account, con_id)
        self._publish()
        return {"state": trail.state}

    async def hand_to_ib(self, con_id: int, quantity: float) -> dict:
        """Turn the trail into IB's `TRAIL`, which trails with the app closed
        too; it is over once IB has it."""
        async with self.closer.working(con_id):
            trail = self._trail(con_id)
            if reason := hand_refusal(trail.source, trail.start_price):
                raise Refused(reason)
            return await self.closer.hand_trail_to_ib(
                con_id, quantity, partial(handed_over, trail.mode, trail.value)
            )

    async def end(self, con_id: int):
        trail = self._trail(con_id)
        self._unwatch((trail.account, con_id))
        await self._end(trail.account, con_id)

    def replaced(self, con_id: int):
        """Another protection took the trail's stop's place: it is over."""
        key = (self._account(), con_id)
        if self._trails.pop(key, None) is None:
            return
        self._unwatch(key)
        self._release(key)
        self._spawn(self._save(*key), self._writes)
        self._publish()

    # --- Following --------------------------------------------------------------

    async def _run(self):
        while True:
            try:
                self._want_candles()
                for trail in list(self._trails.values()):
                    try:
                        await self._look(trail)
                    except Exception:  # noqa: BLE001 - nor the other trails
                        log.exception("Looking at the trail on %s failed", trail.symbol)
                self._publish()
            except Exception:  # noqa: BLE001 - one bad look doesn't end the trails
                log.exception("Looking at the trails failed")
            await self.sleep(CHECK_SECONDS)

    def _want_candles(self):
        """Keep up the candles the connected account's trails work from."""
        if not self.ib.isConnected():
            return
        keys = set()
        account = self._account()
        for trail in self._trails.values():
            item = self._item(trail.con_id) if trail.account == account else None
            if item is not None and trail.by_candles:
                keys.add(self._candle_key(item, trail.interval, trail.source))
        self.candles.want(keys)

    async def _look(self, trail: Trail):
        """Where the trail stands now: over, paused, or with a stop to move."""
        key = (trail.account, trail.con_id)
        # Ended or replaced while another was being looked at
        if self._trails.get(key) is not trail:
            return
        if trail.account != self._account():
            self._release(key)
            trail.forget_price()
            return
        if not self.ib.isConnected() or not getattr(self.ib, "upstream_available", True):
            self._lose(trail)
            trail.forget_price()
            return
        # Nothing is concluded from an account not yet heard whole, nor while
        # an action is between a cancel and a send
        if not self.account.downloaded or self.account.held() is None:
            return
        # Attached first: an underlying's contract may be asked of IB, and an
        # action can start meanwhile
        await self._attach(trail)
        if self._trails.get(key) is not trail:
            return
        if trail.moving or self.closer.busy(trail.con_id):
            return
        item = self._item(trail.con_id)
        underlying = trail.source == "underlying"
        stops = self.closer.trail_stops(trail.con_id, underlying) if item else []
        if not stops:
            # Gone only once IB has listed the open orders on this connection
            if self.account.orders_downloaded:
                await self._end(*key)
            return
        trail.quantity = self._size(stops)
        self._watch(trail, stops)
        if trail.lost and trail.price is not None:
            trail.lost = False
            if trail.state != "paused":
                self._tell(trail, "resumed", ": following the price again")
        if await self._follow_stop(trail, [_stop_price(trail, t) for t in stops]):
            return
        if underlying and await self._asleep(trail):
            return
        if trail.state == "waiting" and trail.reached is not None:
            await self._start_trailing(trail, item.contract)
        if trail.state != "trailing" or trail.price is None:
            trail.wanted = None
            return
        if not trail.stale:
            self._aim(trail)
        if trail.sent_at and (self.now() - trail.sent_at).total_seconds() < CHANGE_SECONDS:
            return
        target = self._target(trail, item.contract)
        if target is None:
            trail.wanted = None
            return
        trail.moving = True
        self._spawn(self._move(trail, item.contract, target), self._tasks)

    async def _asleep(self, trail: Trail) -> bool:
        """Whether the options' market is closed, so an underlying's trail
        holds still; back open, it waits for a price of then."""
        if await self.session() != "open":
            trail.closed, trail.wanted, trail.reached = True, None, None
            return True
        if trail.closed:
            trail.closed, trail.stale, trail.wanted, trail.reached = False, True, None, None
        return False

    async def _follow_stop(self, trail: Trail, prices: list[float]) -> bool:
        """Take in a stop that is not where the trail left it; whether there
        was one. Moved elsewhere, it pauses the trail; a paused one's line
        follows the most protective of its stops."""
        others = [p for p in prices if p != trail.stop]
        if not others:
            return False
        moved = False
        if trail.state == "paused":
            price = most_protective(prices, trail.below)
            if price == trail.stop:
                return False
        else:
            price = others[0]
            # IB can take a change after it was given up on: the app's still
            if any(p != trail.last_sent for p in others):
                moved = True
                trail.state, trail.pause_reason = "paused", "moved"
                log.info("Trail on %s paused: its stop was moved to %s", trail.symbol, price)
        if price != trail.last_sent:
            trail.user_stop = price
        self._moved_to(trail, price)
        if moved:
            self._paused(trail)
        trail.wanted = None
        await self._save(trail.account, trail.con_id)
        return True

    async def _start_trailing(self, trail: Trail, contract: Contract):
        """The price got to where a waiting trail starts: it trails from now on,
        and never waits again."""
        # An option's price outside regular hours is not one to start at
        if contract.secType == "OPT" and await self.session() != "open":
            trail.reached = None
            return
        if trail.state != "waiting" or trail.reached is None:
            return
        trail.since, trail.held_level = self.now(), None
        self._tell(trail, "started", f" started: the price reached {trail.start_price:,.2f}")
        # One that moves at the close waits for the next
        trail.wanted = self._level(trail, trail.reached) if trail.move == "live" else None
        trail.state, trail.start_price, trail.reached = "trailing", None, None
        await self._save(trail.account, trail.con_id)

    def _aim(self, trail: Trail):
        level = self._level(trail, trail.price)
        if level is None:
            return
        if trail.held_level is not None and not trail.past(level, trail.held_level):
            return
        trail.wanted = trail.better(trail.wanted, level)

    def _level(self, trail: Trail, price: float | None) -> float | None:
        """The mode's level now, from `price` or the last candle's close; None
        with nothing to work it out from."""
        item = self._item(trail.con_id)
        if item is None:
            return None
        candles = []
        if trail.by_candles:
            candles = self.candles.closed(
                self._candle_key(item, trail.interval, trail.source)
            )
            if not candles:
                return None
        if trail.move == "close":
            last = candles[-1]
            price = last["close"]
            # Only a close after it started counts, but the candles' own level
            since = trail.since or datetime.fromtimestamp(trail.created_ms / 1000, UTC)
            start = datetime.fromtimestamp(last["time"], UTC)
            if trail.mode != "candles" and candle_end(start, trail.interval) <= since:
                return None
        if price is None:
            return None
        tick = _tick(trail.source, item.contract, trail.stop)
        return mode_level(trail.mode, trail.value, price, candles, tick, trail.below)

    def _hold(self, trail: Trail, before: float):
        """After a drag from `before`: the stop stays where it was put until
        the level is better than it has been (`$` and `%` moving live need
        nothing, their distance being the drag's)."""
        if trail.mode not in ("atr", "candles") and trail.move == "live":
            trail.held_level = None
            return
        trail.held_level = None
        level = self._level(trail, trail.price)
        if trail.mode in ("atr", "candles"):
            trail.held_level = before if level is None else trail.better(level, before)
        else:
            trail.held_level = level

    def _candle_key(self, item, interval: str, source: str) -> Key:
        """An option's premium has its contract's candles; a share and an
        option's underlying their ticker's."""
        contract = item.contract
        of = contract.conId if source == "premium" else ticker_of(contract)
        return Key(of, interval)

    async def _enough(
        self, item, source: str, mode: str, value: float, interval: str, move: str
    ) -> list[dict]:
        """The candles a trail so set starts from; refused with too few."""
        if not _by_candles(mode, move):
            return []
        name = item.contract.localSymbol if source == "premium" else item.contract.symbol
        needed = {"atr": ATR_PERIOD + 1, "candles": int(value)}.get(mode, 1)
        try:
            candles = await self.candles.load(self._candle_key(item, interval, source))
        except CandlesUnavailable as error:
            raise Refused(f"No {interval} candles of {name}: {error}") from error
        if len(candles) < needed:
            raise Refused(
                f"The trail needs {needed} closed {interval} candles of {name}; "
                f"there are {len(candles)}"
            )
        return candles

    def _target(self, trail: Trail, contract: Contract) -> float | None:
        if trail.wanted is None or trail.price is None:
            return None
        tick = _tick(trail.source, contract, trail.wanted)
        return next_stop(trail.stop, trail.wanted, trail.market, tick, trail.below)

    @staticmethod
    def _target_is_short(trail: Trail, contract: Contract, price: float) -> bool:
        """Whether `price` is still a tick short of the market."""
        if trail.market is None:
            return False
        tick = _tick(trail.source, contract, price)
        return next_stop(trail.stop, price, trail.market, tick, trail.below) is not None

    async def _move(self, trail: Trail, contract: Contract, price: float):
        key = (trail.account, trail.con_id)
        stop = trail.stop

        def still() -> bool:
            """Whether nothing has ended, paused or moved it since it was aimed,
            nor the market got to where it goes."""
            return (
                self._trails.get(key) is trail
                and trail.state == "trailing"
                and trail.stop == stop
                and self._target_is_short(trail, contract, price)
            )

        try:
            # An option only trails in regular hours, when its price is one
            if contract.secType == "OPT" and await self.session() != "open":
                trail.wanted = None
                return
            if not still():
                return
            trail.sent_at = self.now()
            trail.last_sent = price
            # Kept before it is sent: a stop found there later is the app's
            await self._save(*key)
            quiet = trail.failures < MAX_FAILURES - 1
            underlying = trail.source == "underlying"
            if not still() or not await self.closer.move_trail_stop(
                trail.con_id, price, quiet, underlying
            ):
                return
            trail.failures = 0
            self._moved_to(trail, price)
            await self._save(*key)
        except Refused as refused:
            trail.failures += 1
            trail.wanted = None
            log.warning("Trail on %s: %s", trail.symbol, refused)
            if trail.failures >= MAX_FAILURES:
                trail.state, trail.pause_reason = "paused", "rejected"
                self._paused(trail)
                await self._save(*key)
        except ConnectionError as error:
            log.warning("Trail on %s: %s", trail.symbol, error)
        finally:
            trail.moving = False
            self._publish()

    def _moved_to(self, trail: Trail, price: float):
        trail.last_sent = price
        if price == trail.stop:
            return
        at = int(self.now().timestamp())
        if trail.path[-1][0] == at and len(trail.path) > 1:
            trail.path[-1] = [at, price]
        else:
            trail.path.append([at, price])
        if len(trail.path) > MAX_PATH:
            # The older half is thinned out, its first point kept
            half = MAX_PATH // 2
            trail.path = trail.path[:-half:2] + trail.path[-half:]

    # --- Prices -----------------------------------------------------------------

    async def _attach(self, trail: Trail):
        """Hold the line of the price the trail follows."""
        key = (trail.account, trail.con_id)
        item = self._item(trail.con_id)
        if key in self._lines or item is None or not self.ib.isConnected():
            return
        if trail.source == "underlying":
            contract = await self.closer.underlying(item.contract.symbol)
            if key in self._lines or self._trails.get(key) is not trail:
                return
        else:
            contract = routable(item.contract)
        ticker = self.subscriptions.hold_level_1(contract)

        def on_update(ticker: Ticker):
            self._on_price(key, ticker)

        ticker.updateEvent += on_update
        self._lines[key] = (contract, ticker, on_update)
        on_update(ticker)

    def _release(self, key: tuple[str, int]):
        if key in self._lines:
            contract, ticker, on_update = self._lines.pop(key)
            ticker.updateEvent -= on_update
            self.subscriptions.release_level_1(contract)

    def _reopen(self):
        """Listen to the lines' new tickers: they have been requested again."""
        for key, (contract, ticker, on_update) in list(self._lines.items()):
            ticker.updateEvent -= on_update
            new = self.subscriptions.lines.ticker(line_key(contract))
            new.updateEvent += on_update
            self._lines[key] = (contract, new, on_update)

    def _on_price(self, key: tuple[str, int], ticker: Ticker):
        trail = self._trails.get(key)
        if trail is None:
            return
        price = _live_price(ticker)
        if price is None:
            return
        trail.price, trail.stale = price, False
        trail.bid, trail.ask = _quote(ticker)
        if trail.closed:
            return
        # Every price counts, though the stop changes once a second
        if trail.state == "trailing":
            self._aim(trail)
        elif trail.state == "waiting" and trail.reaches(price):
            trail.reached = trail.better(trail.reached, price)

    # --- Helpers ----------------------------------------------------------------

    def _account(self) -> str:
        accounts = self.ib.managedAccounts()
        if accounts:
            self._connected_account = accounts[0]
        return self._connected_account

    def _item(self, con_id: int):
        items = self.ib.portfolio(self._account())
        return next((i for i in items if i.contract.conId == con_id and i.position), None)

    @staticmethod
    def _size(stops) -> int:
        """How many the trail's stops are for."""
        return sum(int(t.order.totalQuantity) for t in stops)

    def _trail(self, con_id: int) -> Trail:
        trail = self._trails.get((self._account(), con_id))
        if trail is None:
            raise Refused("There is no trail on that holding")
        return trail

    async def _end(self, account: str, con_id: int):
        self._trails.pop((account, con_id), None)
        self._release((account, con_id))
        await self._save(account, con_id)
        self._publish()

    async def _save(self, account: str, con_id: int):
        async with self._writing:
            trail = self._trails.get((account, con_id))
            try:
                if trail is None:
                    await self.store.delete_trail(account, con_id)
                else:
                    await self.store.save_trail(trail.kept())
            except (OSError, sqlite3.Error) as error:
                # It goes on in memory; a restart would not know of it
                log.warning("The trail of %s was not stored: %s", con_id, error)

    @staticmethod
    def _spawn(coroutine, among: set):
        task = asyncio.create_task(coroutine)
        among.add(task)
        task.add_done_callback(among.discard)

    @staticmethod
    def _check_source(item, source: str | None) -> str:
        sources = {"STK": ("share",), "OPT": ("premium", "underlying")}
        if item is None:
            raise Refused("The holding is no longer held; nothing was sent")
        found = sources.get(item.contract.secType)
        if found is None:
            raise Refused("Only shares and options are trailed here")
        if source not in (None, *found):
            raise Refused(f"A trail of this holding follows its {found[0]} price")
        return source or found[0]

    async def _spot(self, item, source: str) -> float:
        """The price followed now, as a stop is checked against it."""
        if source == "underlying":
            return await self.closer.underlying_price(item.contract.symbol)
        return self.closer.last_price(item)

    @staticmethod
    def _check_value(mode: str, value: float):
        if mode == "candles" and (value < 1 or value != int(value)):
            raise Refused("The trail's value must be a whole number of candles, 1 or more")
        if value <= 0 or (mode == "%" and value >= 100):
            top = " and under 100" if mode == "%" else ""
            raise Refused(f"The trail's value must be above zero{top}")

    async def _start(self, item, source: str, price: float) -> float:
        """The price a waiting trail starts at, on the tick: a tick at least on
        the profit side of the market."""
        last = await self._spot(item, source)
        if not last or last <= 0:
            raise Refused(f"No market price for {item.contract.symbol} yet")
        tick = _tick(source, item.contract, price)
        start = on_tick(price, tick)
        side = 1 if _below(item, source) else -1
        if start <= 0 or round((start - last) * side / tick, 6) < 1:
            where = "above" if side > 0 else "below"
            raise Refused(f"The trail's start must be {where} the market ({last:,.2f})")
        return start

    def _value(
        self, mode: str, value: float | None, stop: float, last: float, contract, source: str
    ) -> float:
        if value is None:
            value = DEFAULT_VALUES.get(mode) or clicked_value(
                mode, stop, last, _tick(source, contract, stop)
            )
        self._check_value(mode, value)
        return value

    async def _dragged_value(self, trail: Trail, mode: str, stop: float) -> float:
        # An atr's multiple and a number of candles are not distances
        if mode in ("atr", "candles"):
            return trail.value
        item = self._item(trail.con_id)
        last = await self._spot(item, trail.source)
        return self._value(mode, None, stop, last, item.contract, trail.source)


def _below(item, source: str) -> bool:
    """Whether the stop is under the price followed: a put's underlying stop
    is over its underlying."""
    if source == "underlying":
        return item.contract.right[:1] != "P"
    return item.position > 0


def _tick(source: str, contract: Contract, price: float) -> float:
    """The tick of the price followed: an underlying's goes to the cent."""
    return SHARE_TICK if source == "underlying" else tick_rule(contract)(price)


def _stop_price(trail: Trail, stop) -> float:
    """The price a stop of the trail is at."""
    if trail.source == "underlying":
        return underlying_price_of(stop.order, stop.contract.right)
    return stop.order.auxPrice


def _by_candles(mode: str, move: str) -> bool:
    return mode in ("atr", "candles") or move == "close"


def _interval_of(interval: str) -> str:
    """The Candle ATR and candles are intraday's: a daily chart's is 5m."""
    return "5m" if interval == "1d" else interval


def _move_of(mode: str, move: str) -> str:
    return "close" if mode == "candles" else move


def _distance(
    mode: str, value: float, stop: float, below: bool, tick: float, candles: list[dict]
) -> float | None:
    """How far behind the price it trails; None where no distance is: candles,
    or an ATR not known yet."""
    if mode == "candles":
        return None
    if mode == "atr":
        atr = wilder_atr(candles)
        return None if atr is None else on_tick(value * atr, tick)
    return trailed_distance(mode, value, stop, below, tick)


def _quote(ticker: Ticker) -> tuple[float | None, float | None]:
    """The line's bid and ask, each None until IB sends it."""
    bid = ticker.bid if ticker.bid > 0 else None
    ask = ticker.ask if ticker.ask > 0 else None
    return bid, ask


def _live_price(ticker: Ticker) -> float | None:
    """The price a trail follows: the last, else the middle of the quote, never
    the close of another day. A last outside the quote is an old print (an
    option that has not traded for a while): the quote says where it is."""
    last = ticker.last if ticker.last > 0 else None
    bid, ask = _quote(ticker)
    if bid and ask:
        return last if last and bid <= last <= ask else (bid + ask) / 2
    if last and bid:
        return max(last, bid)
    if last and ask:
        return min(last, ask)
    return last
