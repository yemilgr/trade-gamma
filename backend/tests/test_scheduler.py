"""The cycle: every period, during regular hours, a snapshot of each active
ticker, sent to its subscribers as a profile (docs/SPEC.md §7.4)."""

import asyncio
from datetime import date, datetime, timedelta

import pytest
from conftest import NOW, Clock, complete_data, option_chain, until, warnings
from test_api import weekday_bars
from test_chain import no_wait
from test_store import snapshot_of

from src.candles import CandleCache
from src.chain import Chain
from src.config import Config
from src.contracts import Contracts
from src.models import ET
from src.scheduler import NotLoaded, Scheduler
from src.store import Store
from src.subscriptions import Subscriptions


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


@pytest.fixture
def candle_cache(ib, contracts, store, clock):
    """The candles cache, the scheduler's and the subscriptions', as in the app."""
    return CandleCache(ib, store, contracts, history_sessions=20, now=clock.now)


@pytest.fixture
def subscriptions(ib, contracts, candle_cache):
    return Subscriptions(ib, contracts, candle_cache)


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradegamma.sqlite")


@pytest.fixture
def watchlist():
    """The tickers the scheduler records with no client; a test adds to it."""
    return []


@pytest.fixture
def scheduler(ib, contracts, subscriptions, clock, store, candle_cache, watchlist):
    chain = Chain(ib, contracts, batch_size=80, batch_timeout=0.05, now=clock.now, sleep=no_wait)
    return Scheduler(
        chain,
        contracts,
        subscriptions,
        store,
        candle_cache,
        watchlist,
        cycle_seconds=60,
        now=clock.now,
        sleep=clock.sleep,
    )


def trading(ib, symbol: str):
    """IB has a regular session on, a price and complete option data for symbol."""
    ib.liquid_hours[symbol] = "20261022:0930-20261022:1600;20261023:0930-20261023:1600"
    ib.snapshot_data[symbol] = {"last": 100.0}
    ib.option_chains[symbol] = [option_chain(symbol, ["20261022", "20261023"], [100])]
    for expiration in ("20261022", "20261023"):
        ib.option_data |= complete_data(symbol, expiration, [100])


def answering_spots_in(ib, clock: Clock, seconds: float) -> list[datetime]:
    """IB takes seconds on clock to answer each snapshot of a price; the
    times each was asked for, in order."""
    asked_at = []
    answer = ib.reqTickersAsync

    async def slowly(*contracts):
        asked_at.append(clock.now())
        clock.advance(seconds)
        return await answer(*contracts)

    ib.reqTickersAsync = slowly
    return asked_at


def requests(ib) -> tuple[int, ...]:
    """How many requests of each kind IB has had."""
    return (
        len(ib.qualify_requests),
        len(ib.contract_details_requests),
        len(ib.snapshot_requests),
        len(ib.market_data_requests),
        len(ib.historical_requests),
    )


def profiles(messages: list[dict]) -> list[str]:
    """The symbol of each profile message, in order."""
    return [m["profile"]["symbol"] for m in messages if m["type"] == "profile"]


async def test_a_cycle_sends_each_active_tickers_profile_to_its_subscribers(
    ib, subscriptions, scheduler
):
    trading(ib, "SPY")
    trading(ib, "QQQ")
    spy_client, qqq_client = [], []
    await subscriptions.subscribe(spy_client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    await subscriptions.subscribe(qqq_client.append, [("QQQ", "5m")])
    scheduler.loaded.set("QQQ", "gex", True)

    await scheduler.cycle()

    assert profiles(spy_client) == ["SPY"]
    assert profiles(qqq_client) == ["QQQ"]
    [message] = [m for m in spy_client if m["type"] == "profile"]
    assert [bar["strike"] for bar in message["profile"]["metrics"]["VOL"]["bars"]] == [100]


CLOSED = [datetime(2026, 10, 22, 16, 30, tzinfo=ET), datetime(2026, 10, 24, 12, 0, tzinfo=ET)]
CLOSED_IDS = ["after-the-close", "saturday"]


@pytest.mark.parametrize("now", CLOSED, ids=CLOSED_IDS)
async def test_outside_regular_hours_a_ticker_with_a_recording_is_asked_of_ib_nothing(
    ib, subscriptions, scheduler, store, clock, now
):
    trading(ib, "SPY")
    # Recorded after the close, so there's nothing left to take
    await store.save(snapshot_of("SPY", ts=now))
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    clock.at = now
    # Which fetches its regular hours, once a session
    await scheduler.cycle()
    asked = requests(ib)

    await scheduler.cycle()

    assert profiles(client) == []
    assert ib.snapshot_requests == []
    assert [key for key in ib.market_data_requests if key != "SPY"] == []
    assert requests(ib) == asked
    assert await store.sessions("SPY") == ["2026-10-22"]


@pytest.mark.parametrize("now", CLOSED, ids=CLOSED_IDS)
async def test_outside_regular_hours_a_ticker_never_recorded_gets_one_frozen_snapshot(
    ib, subscriptions, scheduler, store, clock, now
):
    trading(ib, "SPY")
    # At the close, IB's live lines bring no greeks
    ib.market_open = False
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    clock.at = now

    await scheduler.cycle()
    await scheduler.cycle()

    [message] = [m for m in client if m["type"] == "profile"]
    assert message["profile"]["data_mode"] == "frozen"
    recorded = await store.load("SPY", "latest")
    assert (recorded.data_mode, message["profile"]["snapshot_id"]) == ("frozen", recorded.id)
    # Once: the second cycle finds the recording
    assert len(ib.snapshot_requests) == 1
    assert ib.market_data_type == 1


async def test_the_one_snapshot_of_a_ticker_never_recorded_is_also_taken_for_the_watchlist(
    ib, scheduler, store, watchlist, clock
):
    trading(ib, "SPY")
    watchlist.append("SPY")
    clock.at = datetime(2026, 10, 24, 12, 0, tzinfo=ET)

    await scheduler.cycle()

    assert (await store.load("SPY", "latest")).data_mode == "frozen"


async def test_a_ticker_is_in_the_cycle_until_it_is_let_go_of(ib, subscriptions, scheduler):
    trading(ib, "SPY")
    first, second = [], []
    await subscriptions.subscribe(first.append, [("SPY", "5m")])
    await subscriptions.subscribe(second.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    subscriptions.unsubscribe(first.append)
    await scheduler.cycle()
    asked = len(ib.market_data_requests)

    scheduler.loaded.set("SPY", "gex", False)
    await scheduler.cycle()

    assert profiles(second) == ["SPY"]
    assert len(ib.market_data_requests) == asked


async def test_the_cycle_stops_waiting_for_a_ticker_once_it_is_let_go_of(
    ib, subscriptions, scheduler
):
    trading(ib, "SPY")
    trading(ib, "QQQ")
    spy_client, qqq_client = [], []
    await subscriptions.subscribe(spy_client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    await subscriptions.subscribe(qqq_client.append, [("QQQ", "5m")])
    scheduler.loaded.set("QQQ", "gex", True)
    # From now on, IB answers nothing about SPY's contracts
    ib.unanswered.add("SPY")
    cycle = asyncio.create_task(scheduler.cycle())
    await asyncio.sleep(0.01)

    scheduler.loaded.set("SPY", "gex", False)

    async with asyncio.timeout(1):
        await cycle
    assert profiles(qqq_client) == ["QQQ"]


async def test_cycles_start_a_period_apart(ib, subscriptions, scheduler, clock, background):
    trading(ib, "SPY")
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    asked_at = answering_spots_in(ib, clock, 20)

    background(scheduler.run())
    await until(lambda: len(asked_at) >= 3)

    assert asked_at[:3] == [NOW, NOW + timedelta(seconds=60), NOW + timedelta(seconds=120)]
    assert clock.sleeps[:2] == [40, 40]


async def test_a_new_config_sets_the_period_and_the_tickers_from_the_next_cycle(
    ib, subscriptions, scheduler, clock, background
):
    trading(ib, "SPY")
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    scheduler.apply(Config(gex_cycle_seconds=30, gex_watchlist=("QQQ",)))

    background(scheduler.run())
    await until(lambda: len(clock.sleeps) >= 2)

    assert clock.sleeps[:2] == [30, 30]
    assert scheduler.watchlist == ("QQQ",)


async def test_a_cycle_longer_than_its_period_is_followed_at_once_with_a_warning(
    ib, subscriptions, scheduler, clock, background, caplog
):
    trading(ib, "SPY")
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    asked_at = answering_spots_in(ib, clock, 90)

    background(scheduler.run())
    await until(lambda: len(asked_at) >= 3)

    assert asked_at[:3] == [NOW, NOW + timedelta(seconds=90), NOW + timedelta(seconds=180)]
    assert clock.sleeps == []
    assert any("took 90 s, longer than its period of 60 s" in w for w in warnings(caplog))


async def test_a_ticker_ib_fails_for_leaves_the_others_in_the_cycle(
    ib, subscriptions, scheduler, caplog
):
    trading(ib, "SPY")
    trading(ib, "QQQ")
    # No price for SPY
    del ib.snapshot_data["SPY"]
    spy_client, qqq_client = [], []
    await subscriptions.subscribe(spy_client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    await subscriptions.subscribe(qqq_client.append, [("QQQ", "5m")])
    scheduler.loaded.set("QQQ", "gex", True)

    await scheduler.cycle()

    assert (profiles(spy_client), profiles(qqq_client)) == ([], ["QQQ"])
    assert any("SPY" in w and "IB sent no price" in w for w in warnings(caplog))


async def test_a_ticker_let_go_of_before_its_turn_is_not_waited_for(
    ib, subscriptions, scheduler
):
    trading(ib, "QQQ")
    trading(ib, "SPY")
    # QQQ's turn takes a moment
    for key in ib.option_data:
        ib.option_delays[key] = 0.05
    qqq_client, spy_client = [], []
    await subscriptions.subscribe(qqq_client.append, [("QQQ", "5m")])
    scheduler.loaded.set("QQQ", "gex", True)
    await subscriptions.subscribe(spy_client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    # From now on, IB answers nothing about SPY's contracts
    ib.unanswered.add("SPY")
    cycle = asyncio.create_task(scheduler.cycle())
    await until(lambda: any(key.startswith("QQQ ") for key in ib.market_data_requests))

    scheduler.loaded.set("SPY", "gex", False)

    async with asyncio.timeout(1):
        await cycle
    assert profiles(qqq_client) == ["QQQ"]


async def test_a_ticker_ib_sends_no_regular_hours_for_is_left_out_with_a_warning(
    ib, subscriptions, scheduler, caplog
):
    trading(ib, "SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    # IB answers the request for its hours with an error
    ib.contract_details_errors = 1

    await scheduler.cycle()

    assert profiles(client) == []
    assert any("SPY" in w and "no regular hours" in w for w in warnings(caplog))


async def test_the_market_is_as_it_was_while_ib_cant_tell(ib, scheduler, clock, caplog):
    trading(ib, "SPY")
    await scheduler.check_market()
    # The next session's hours, which IB answers with an error
    clock.advance(24 * 60 * 60)
    ib.contract_details_errors = 1

    await scheduler.check_market()

    assert scheduler.market == "open"
    assert any("Can't tell whether the market is open" in w for w in warnings(caplog))


async def test_an_unexpected_failure_telling_the_market_leaves_it_as_it_was(
    ib, contracts, scheduler, caplog, monkeypatch
):
    trading(ib, "SPY")
    await scheduler.check_market()

    async def timing_out(*_):
        raise TimeoutError

    monkeypatch.setattr(contracts, "in_regular_hours", timing_out)
    await scheduler.check_market()

    assert scheduler.market == "open"
    assert any("Can't tell whether the market is open" in r.getMessage() for r in caplog.records)


async def test_a_cycle_records_a_watchlist_ticker_with_no_client(
    ib, scheduler, store, watchlist
):
    trading(ib, "SPY")
    watchlist.append("SPY")

    await scheduler.cycle()

    recorded = await store.load("SPY", "latest")
    assert recorded is not None and recorded.spot == 100.0
    assert await store.sessions("SPY") == ["2026-10-22"]


async def test_a_cycle_records_an_active_ticker_and_sends_the_recorded_id(
    ib, subscriptions, scheduler, store
):
    trading(ib, "QQQ")
    client = []
    await subscriptions.subscribe(client.append, [("QQQ", "5m")])
    scheduler.loaded.set("QQQ", "gex", True)

    await scheduler.cycle()

    recorded = await store.load("QQQ", "latest")
    assert recorded is not None
    [message] = [m for m in client if m["type"] == "profile"]
    assert message["profile"]["snapshot_id"] == recorded.id


async def test_a_ticker_in_the_watchlist_and_active_is_recorded_once_a_cycle(
    ib, subscriptions, scheduler, store, watchlist
):
    trading(ib, "SPY")
    watchlist.append("SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)

    await scheduler.cycle()

    assert profiles(client) == ["SPY"]
    first = await store.load("SPY", "latest")
    assert first is not None and first.id == 1


async def test_a_watchlist_ticker_with_a_recording_is_not_recorded_outside_its_regular_hours(
    ib, scheduler, store, watchlist, clock
):
    trading(ib, "SPY")
    watchlist.append("SPY")
    await store.save(snapshot_of("SPY"))
    # Before the open
    clock.at = datetime(2026, 10, 22, 9, 0, tzinfo=ET)

    await scheduler.cycle()

    assert await store.sessions("SPY") == ["2026-10-22"]
    assert (await store.load("SPY", "latest")).id == 1


async def test_a_watchlist_ticker_ib_fails_for_leaves_the_others_recorded(
    ib, scheduler, store, watchlist
):
    trading(ib, "QQQ")
    # No price for SPY
    watchlist.extend(["SPY", "QQQ"])
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600"

    await scheduler.cycle()

    assert await store.sessions("SPY") == []
    assert await store.sessions("QQQ") == ["2026-10-22"]


async def test_a_snapshot_that_cannot_be_recorded_is_still_sent_with_a_warning(
    ib, subscriptions, scheduler, store, caplog, monkeypatch
):
    trading(ib, "SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)

    async def failing(snapshot):
        raise OSError("disk full")

    monkeypatch.setattr(store, "save", failing)

    await scheduler.cycle()

    [message] = [m for m in client if m["type"] == "profile"]
    assert message["profile"]["snapshot_id"] is None
    assert any("SPY" in w and "disk full" in w for w in warnings(caplog))


async def test_while_ib_is_down_the_cycle_asks_it_nothing_and_logs_no_errors_then_resumes(
    ib, subscriptions, scheduler, caplog
):
    trading(ib, "SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    ib.drop()
    asked = requests(ib)

    await scheduler.cycle()
    await scheduler.cycle()

    assert profiles(client) == [] and requests(ib) == asked
    assert warnings(caplog) == [] and not [r for r in caplog.records if r.levelname == "ERROR"]
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)
    await scheduler.cycle()
    assert profiles(client) == ["SPY"]


async def test_a_cycle_waiting_on_ib_when_it_drops_is_interrupted_and_the_next_one_runs(
    ib, subscriptions, scheduler, background, clock
):
    trading(ib, "SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    scheduler.loaded.set("SPY", "gex", True)
    # IB never answers for SPY's hours
    ib.unanswered.add("SPY")
    background(scheduler.run())
    await asyncio.sleep(0.01)

    ib.drop()
    scheduler.interrupt()
    ib.unanswered.clear()
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)

    await until(lambda: profiles(client))
    assert clock.sleeps[0] == 60


async def test_the_latest_recording_is_what_the_profile_is_while_ib_is_down(
    ib, scheduler, store
):
    await store.save(snapshot_of("SPY"))
    ib.drop()

    assert (await scheduler.snapshot_now("spy")).id == 1


async def test_a_profile_never_recorded_needs_ib(ib, scheduler):
    scheduler.loaded.set("SPY", "gex", True)
    ib.drop()

    with pytest.raises(ConnectionError):
        await scheduler.snapshot_now("SPY")


async def test_the_profile_of_a_ticker_not_loaded_is_its_latest_recording_asking_ib_nothing(
    ib, scheduler, store
):
    trading(ib, "SPY")
    await store.save(snapshot_of("SPY"))

    assert (await scheduler.snapshot_now("spy")).id == 1
    assert ib.market_data_requests == [] and ib.market_data_log == []


async def test_the_profile_of_a_ticker_not_loaded_nor_recorded_is_not_loaded(ib, scheduler):
    trading(ib, "SPY")

    with pytest.raises(NotLoaded):
        await scheduler.snapshot_now("SPY")
    assert ib.market_data_requests == [] and ib.market_data_log == []


async def test_a_ticker_is_in_the_cycle_only_if_it_is_in_the_watchlist_or_loaded(
    ib, subscriptions, scheduler
):
    trading(ib, "SPY")
    client = []
    # Opened by a client, but not loaded
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    await scheduler.cycle()
    assert profiles(client) == []

    scheduler.loaded.set("SPY", "gex", True)
    await scheduler.cycle()
    assert profiles(client) == ["SPY"]


async def test_loading_a_ticker_takes_its_snapshot_at_once(ib, subscriptions, scheduler):
    trading(ib, "SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])

    scheduler.loaded.set("SPY", "gex", True)
    scheduler.load_now("SPY")

    await until(lambda: profiles(client))


def candles_asked(ib) -> list[tuple[str, str, str]]:
    """The (symbol, bar size, duration) of each historical request IB has had."""
    return [
        (r.contract.symbol, r.barSizeSetting, r.durationStr) for r in ib.historical_requests
    ]


# After the close on Thursday the 22nd
AFTER_THE_CLOSE = datetime(2026, 10, 22, 16, 30, tzinfo=ET)


async def test_after_the_close_a_cycle_brings_the_watchlists_candles_cache_up_to_date_once_at_1m_5m_and_15m(
    ib, scheduler, store, watchlist, clock
):
    trading(ib, "SPY")
    trading(ib, "QQQ")
    watchlist.extend(["SPY", "QQQ"])
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    clock.at = AFTER_THE_CLOSE

    await scheduler.cycle()
    asked = candles_asked(ib)
    clock.advance(60)
    await scheduler.cycle()

    assert sorted(asked) == sorted(
        (symbol, size, "20 D")
        for symbol in ("SPY", "QQQ")
        for size in ("1 min", "5 mins", "15 mins")
    )
    assert candles_asked(ib) == asked
    for symbol in ("SPY", "QQQ"):
        for interval in ("1m", "5m", "15m"):
            cached = await store.candles(symbol, interval, 20)
            assert datetime.fromtimestamp(cached[-1]["time"], ET).date() == date(2026, 10, 22)


async def test_in_regular_hours_the_watchlists_candles_cache_is_asked_of_ib_nothing(
    ib, scheduler, watchlist
):
    # The clock is at 14:00 on the 22nd
    trading(ib, "SPY")
    watchlist.append("SPY")
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)

    await scheduler.cycle()

    assert ib.snapshot_requests == ["SPY"]
    assert ib.historical_requests == []


async def test_the_watchlists_candles_cache_is_brought_up_to_date_after_each_sessions_close(
    ib, scheduler, watchlist, clock
):
    trading(ib, "SPY")
    watchlist.append("SPY")
    ib.session_bars = weekday_bars(date(2026, 10, 23), 30)
    clock.at = AFTER_THE_CLOSE
    await scheduler.cycle()
    # Before Friday's open, and after its close: a half day, closing at 13:00
    ib.liquid_hours["SPY"] = "20261023:0930-20261023:1300"
    clock.at = datetime(2026, 10, 23, 9, 0, tzinfo=ET)
    await scheduler.cycle()
    clock.at = datetime(2026, 10, 23, 13, 30, tzinfo=ET)
    await scheduler.cycle()
    clock.advance(60)
    await scheduler.cycle()

    # The session the cache ended in and Friday's, at each interval
    assert [duration for _, _, duration in candles_asked(ib)[3:]] == ["2 D"] * 3


async def test_the_cycles_snapshots_are_taken_before_the_candles_cache_is_brought_up_to_date(
    ib, scheduler, watchlist, clock
):
    trading(ib, "SPY")
    trading(ib, "QQQ")
    watchlist.extend(["SPY", "QQQ"])
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    # Neither has a recording yet, so each gets a frozen snapshot
    clock.at = AFTER_THE_CLOSE

    await scheduler.cycle()

    assert ib.request_log == [
        "snapshot SPY",
        "snapshot QQQ",
        *(f"history {s} {size}" for s in ("SPY", "QQQ") for size in ("1 min", "5 mins", "15 mins")),
    ]


async def test_a_watchlist_ticker_ib_fails_for_leaves_the_others_candles_cached_with_a_warning(
    ib, scheduler, store, watchlist, clock, caplog
):
    trading(ib, "SPY")
    trading(ib, "QQQ")
    watchlist.extend(["SPY", "QQQ"])
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    clock.at = AFTER_THE_CLOSE
    answer = ib.reqHistoricalDataAsync

    async def failing_for_spy(contract, *args, **kwargs):
        if contract.symbol == "SPY":
            raise ConnectionError("IB went quiet")
        return await answer(contract, *args, **kwargs)

    ib.reqHistoricalDataAsync = failing_for_spy

    await scheduler.cycle()

    for interval in ("1m", "5m", "15m"):
        assert await store.cover("SPY", interval) is None
        assert await store.cover("QQQ", interval) is not None
    assert any("SPY" in w and "IB went quiet" in w for w in warnings(caplog))


async def test_a_watchlist_ticker_ib_has_no_hours_for_is_one_warning_for_its_candles(
    ib, scheduler, watchlist, clock, caplog
):
    trading(ib, "QQQ")
    watchlist.append("QQQ")
    clock.at = AFTER_THE_CLOSE
    # IB answers each request for its hours with an error
    ib.contract_details_errors = 10

    await scheduler.cycle()

    assert len([w for w in warnings(caplog) if "candles of QQQ" in w]) == 1
    assert ib.historical_requests == []


async def test_bringing_the_candles_cache_up_to_date_when_ib_drops_is_interrupted(
    ib, scheduler, store, watchlist, clock, background
):
    trading(ib, "SPY")
    watchlist.append("SPY")
    ib.session_bars = weekday_bars(date(2026, 10, 22), 30)
    clock.at = AFTER_THE_CLOSE
    # IB never answers this request for candles
    ib.history_answer = asyncio.Event()
    background(scheduler.run())
    await until(lambda: ib.historical_requests)

    ib.drop()
    scheduler.interrupt()
    ib.history_answer = None
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)

    async def cached() -> bool:
        return all([await store.cover("SPY", i) for i in ("1m", "5m", "15m")])

    async with asyncio.timeout(2):
        while not await cached():
            await asyncio.sleep(0.005)
    assert clock.sleeps[0] == 60


async def test_an_expiration_ib_never_finishes_listing_holds_up_no_ticker(
    ib, scheduler, store, watchlist, quick_answers, caplog
):
    # As TWS did with QQQ's options of 2 Nov on 30 Oct 2026
    trading(ib, "SPY")
    trading(ib, "QQQ")
    watchlist.extend(["QQQ", "SPY"])
    ib.unanswered_expirations.add(("QQQ", "20261023"))

    async with asyncio.timeout(1):
        await scheduler.cycle()

    qqq = await store.load("QQQ", "latest")
    assert qqq is not None and {row.expiration for row in qqq.rows} == {date(2026, 10, 22)}
    assert await store.load("SPY", "latest") is not None
    assert any("QQQ" in w and "20261023" in w for w in warnings(caplog))


async def test_loading_a_ticker_outside_hours_takes_a_frozen_snapshot_if_its_recording_predates_the_last_close(
    ib, subscriptions, scheduler, store, clock
):
    trading(ib, "SPY")
    client = []
    await subscriptions.subscribe(client.append, [("SPY", "5m")])
    # A recording from days before the Thursday close
    await scheduler.record("SPY", in_hours=True)
    clock.at = AFTER_THE_CLOSE + timedelta(days=3)

    scheduler.loaded.set("SPY", "gex", True)
    scheduler.load_now("SPY")

    await until(lambda: profiles(client))
    latest = await store.load("SPY", "latest")
    assert latest.data_mode == "frozen"


async def test_upstream_outage_skips_cycle_until_restored(ib, scheduler, watchlist):
    watchlist.append("SPY")
    trading(ib, "SPY")
    before = requests(ib)
    ib.upstream_available = False
    await scheduler._check_and_cycle()
    assert requests(ib) == before
    ib.upstream_available = True
    await scheduler._check_and_cycle()
    assert requests(ib) != before
