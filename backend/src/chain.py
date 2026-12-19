"""A snapshot of a ticker's options, from their market data in IB."""

import asyncio
import math
from collections.abc import Awaitable, Callable
from dataclasses import replace
from datetime import UTC, date, datetime

from ib_async import IB, Contract, OptionComputation, Ticker

from .config import Config
from .contracts import Contracts, am_settled, expiration_of
from .gex import black_scholes_gamma, expected_move
from .level1 import Level1Lines
from .models import ContractRow, DataMode, GammaSource, Snapshot
from .spot import current_spot

# IB's market data types
LIVE, FROZEN = 1, 2


class NoSpot(LookupError):
    """IB sent no price for the underlying, so there's no strike window."""


def _or_zero(value: float) -> float:
    # A volume or open interest IB didn't send counts as 0
    return 0.0 if math.isnan(value) else value


def _gamma(ticker: Ticker) -> float | None:
    # IB's model can come without a gamma at first (it sends −2)
    return ticker.modelGreeks.gamma if ticker.modelGreeks else None


def _implied_vol(greeks: OptionComputation | None) -> float | None:
    # An IV of 0 is none: Black-Scholes would give no gamma from it
    return greeks.impliedVol if greeks and greeks.impliedVol else None


def _iv(ticker: Ticker) -> float | None:
    """IB's model's implied volatility, or else the mean of those at the bid
    and the ask that IB worked out."""
    model = _implied_vol(ticker.modelGreeks)
    if model is not None:
        return model
    quoted = [
        iv for iv in map(_implied_vol, (ticker.bidGreeks, ticker.askGreeks)) if iv is not None
    ]
    return sum(quoted) / len(quoted) if quoted else None


def _open_interest(ticker: Ticker) -> float:
    # IB sends both, the other one as 0
    if ticker.contract.right == "C":
        return ticker.callOpenInterest
    return ticker.putOpenInterest


def _forget(ticker: Ticker):
    """Clear what ticker holds from an earlier line on its contract: ib_async
    keeps one Ticker per contract, and IB may not send it all again."""
    ticker.modelGreeks = ticker.bidGreeks = ticker.askGreeks = None
    ticker.volume = ticker.callOpenInterest = ticker.putOpenInterest = math.nan
    ticker.marketDataType = LIVE


def _fields_sent(ticker: Ticker) -> int:
    """How many of a row's 3 fields IB has sent for ticker: gamma, volume
    and open interest."""
    return (
        (_gamma(ticker) is not None)
        + (not math.isnan(ticker.volume))
        + (not math.isnan(_open_interest(ticker)))
    )


def _row(ticker: Ticker, spot: float, ts: datetime) -> ContractRow:
    """ticker's data as a snapshot's row, with spot the underlying's price at
    ts."""
    contract = ticker.contract
    expiration = expiration_of(contract)
    gamma, iv = _gamma(ticker), _iv(ticker)
    source: GammaSource | None = "ib" if gamma is not None else None
    # Without IB's gamma, Black-Scholes works one out from the IV
    if gamma is None and iv is not None:
        am = am_settled(contract)
        gamma = black_scholes_gamma(spot, contract.strike, iv, expiration, ts, am=am)
        source = "bs"
    return ContractRow(
        expiration=expiration,
        strike=contract.strike,
        right=contract.right,
        trading_class=contract.tradingClass,
        multiplier=int(contract.multiplier),
        gamma=gamma,
        gamma_source=source,
        iv=iv,
        volume=_or_zero(ticker.volume),
        oi=_or_zero(_open_interest(ticker)),
    )


# A contract, as the open interest kept for a session knows it: its
# expiration, strike, right and trading class
OIKey = tuple[date, float, str, str]


def _oi_key(row: ContractRow) -> OIKey:
    return (row.expiration, row.strike, row.right, row.trading_class)


def _with_kept_open_interest(
    rows: list[ContractRow], kept: dict[OIKey, float]
) -> list[ContractRow]:
    """rows, with the open interest of those IB sent none for (or 0) the one
    kept of the session, and kept brought up to date with those it sent.
    The open interest is the last close's, the same all session, so a 0
    after one that arrived is IB not sending it before the batch timeout,
    not the open interest."""
    filled = [
        replace(row, oi=kept[_oi_key(row)]) if row.oi == 0 and _oi_key(row) in kept else row
        for row in rows
    ]
    kept.update((_oi_key(row), row.oi) for row in rows if row.oi > 0)
    return filled


# A batch's requests go out in steps of this many lines, paced to at most
# GEX_REQUESTS_PER_SECOND lines a second: a share of the client's 45 messages a
# second, so that a slot is nearly always free for an order (spec 52, ticket 02)
GEX_REQUEST_STEP = 10
GEX_REQUESTS_PER_SECOND = 30


class Chain:
    """Snapshots of tickers' options in the strike window, from IB's market
    data on the option chain: batch by batch, one batch at a time."""

    def __init__(
        self,
        ib: IB,
        contracts: Contracts,
        batch_size: int,
        batch_timeout: float,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], Awaitable] = asyncio.sleep,
        lines: Level1Lines | None = None,
    ):
        self.ib = ib
        # The lines' one owner, shared with the spots, charts and quotes:
        # a line of theirs is read, not requested again
        self.lines = lines or Level1Lines(ib)
        self._sleep = sleep
        self.contracts = contracts
        self.batch_size = batch_size
        self.batch_timeout = batch_timeout
        self._now = now
        # One batch at a time, whatever the ticker: IB's market data lines
        # are shared with TWS and other API clients
        self._batch_lock = asyncio.Lock()
        # The snapshots being taken, by the underlying's conId
        self._taking: dict[int, asyncio.Task[Snapshot]] = {}
        # By the underlying's conId, the expected move of each expiration in
        # its last snapshot, as a fraction of the spot: the next one's strike
        # windows
        self._relative_moves: dict[int, dict[date, float]] = {}
        # By the underlying's conId, its session and the last open interest
        # IB sent of each contract in it: what a snapshot's contract IB sends
        # none for gets
        self._open_interests: dict[int, tuple[date, dict[OIKey, float]]] = {}

    def apply(self, config: Config):
        """Batch by config's size and timeout from the next batch."""
        self.batch_size = config.gex_batch_size
        self.batch_timeout = config.gex_batch_timeout

    def forget(self):
        """Forget the expected moves remembered: the next snapshot of each
        ticker starts from the widest strike window."""
        self._relative_moves.clear()

    async def snapshot(self, symbol: str) -> Snapshot:
        """The market data of symbol's options in the strike window, now;
        one of the ticker already being taken is shared. Raises UnknownTicker
        for a ticker IB lists no options on, NotSubscribed if IB refuses its
        price to the account, NoSpot if IB sends none, and NoHours if it answers
        the request for its trading hours with an error, and ConnectionError if IB
        disconnects meanwhile."""
        underlying = await self.contracts.underlying(symbol)
        con_id = underlying.conId
        if con_id not in self._taking:
            self._taking[con_id] = asyncio.create_task(self._take(underlying))
            self._taking[con_id].add_done_callback(lambda _: self._taking.pop(con_id))
        taking = self._taking[con_id]
        try:
            # A caller that gives up mustn't cancel it for the others
            return await asyncio.shield(taking)
        except asyncio.CancelledError:
            # Cancelled by abort, not the caller being cancelled too
            if taking.cancelled() and not asyncio.current_task().cancelling():
                raise ConnectionError("IB disconnected while taking the snapshot") from None
            raise

    def abort(self):
        """Give up the snapshots being taken, as IB went away: they'd wait
        for answers that never come, and hold up the next ones."""
        for taking in list(self._taking.values()):
            taking.cancel()

    async def _take(self, underlying: Contract) -> Snapshot:
        ts = self._now()
        spot = await current_spot(self.ib, underlying)
        if spot is None:
            raise NoSpot(f"IB sent no price for {underlying.symbol}")
        session = await self.contracts.session(underlying, ts)
        window = await self.contracts.options(
            underlying, spot, session, self._relative_moves.get(underlying.conId)
        )
        options = window.contracts
        rows = []
        frozen = False
        for start in range(0, len(options), self.batch_size):
            async with self._batch_lock:
                batch, batch_frozen = await self._batch(
                    options[start : start + self.batch_size], spot, ts
                )
            rows += batch
            frozen = frozen or batch_frozen
        kept_session, kept = self._open_interests.get(underlying.conId, (session, {}))
        if kept_session != session:
            kept = {}
        self._open_interests[underlying.conId] = (session, kept)
        rows = _with_kept_open_interest(rows, kept)
        data_mode: DataMode = "frozen" if frozen else "live"
        snapshot = Snapshot(
            underlying.symbol, session, ts, spot, data_mode, window.expirations, rows
        )
        # Each expiration's expected move, as a fraction of the spot, for the
        # next snapshot's strike windows. None of an expiration with no IV at
        # the money, nor of a frozen snapshot (its data is the close's): the
        # next one then gets ±GEX_STRIKE_WINDOW_PCT, like the first after the
        # backend starts
        relative_moves: dict[date, float] = {}
        if not frozen:
            for expiration in snapshot.expirations:
                move = expected_move(snapshot, expiration)
                if move is not None:
                    relative_moves[expiration] = move / spot
        self._relative_moves[underlying.conId] = relative_moves
        return snapshot

    async def _batch(
        self, options: list[Contract], spot: float, ts: datetime
    ) -> tuple[list[ContractRow], bool]:
        """The options' data once it's complete, or as it is once the batch
        timeout passes with none of it arriving, with spot the underlying's
        price at ts; and whether IB sent any of it frozen, as at the close.
        Their lines are all released before this returns: cancelled, but
        for those someone else holds."""
        # Frozen data is live during regular hours, and the data at the
        # close outside them, when live lines bring no greeks (nor frozen
        # ones the open interest)
        self.ib.reqMarketDataType(FROZEN)
        fields: dict[Ticker, int] = {}
        missing = 3 * len(options)
        progress = asyncio.Event()

        def on_update(ticker: Ticker):
            nonlocal missing
            # Updates of a field already sent, such as the greeks during
            # the session, aren't new data
            sent = _fields_sent(ticker)
            if sent > fields[ticker]:
                missing -= sent - fields[ticker]
                fields[ticker] = sent
                progress.set()

        tickers: list[Ticker] = []
        held: list[Contract] = []
        try:
            for start in range(0, len(options), GEX_REQUEST_STEP):
                if start:
                    await self._sleep(GEX_REQUEST_STEP / GEX_REQUESTS_PER_SECOND)
                for option in options[start : start + GEX_REQUEST_STEP]:
                    # A line someone else holds (a chart, a dialog's quotes)
                    # is read as it is: its ticker has what IB sent, the open
                    # interest too (Level1Lines asks every option's for tick 101)
                    shared = self.lines.holds(option)
                    ticker = self.lines.hold(option)
                    held.append(option)
                    tickers.append(ticker)
                    if shared:
                        fields[ticker] = _fields_sent(ticker)
                        missing -= fields[ticker]
                    else:
                        # Nothing IB sends can arrive before this returns to
                        # the event loop, but a later step lets it
                        _forget(ticker)
                        fields[ticker] = 0
                    ticker.updateEvent += on_update
            # ib_async sends 45 requests a second at most, so the last of a
            # batch can go out seconds after the first: the wait is from
            # the last field that arrived, not from the request
            while missing:
                progress.clear()
                try:
                    await asyncio.wait_for(progress.wait(), self.batch_timeout)
                except TimeoutError:
                    break
            frozen = any(ticker.marketDataType == FROZEN for ticker in tickers)
            return [_row(ticker, spot, ts) for ticker in tickers], frozen
        finally:
            for ticker in tickers:
                ticker.updateEvent -= on_update
            # Cancelled unless someone else holds one; not if the connection
            # ended, as IB forgot its lines
            for option in held:
                self.lines.release(option)
            # The spot and candles stay on live data
            if self.ib.isConnected():
                self.ib.reqMarketDataType(LIVE)
