"""Recorded snapshots in SQLite: raw contract data in, the same snapshot out;
and the candles cache (docs/SPEC.md §7.6)."""

from dataclasses import replace
from datetime import UTC, date, datetime

import pytest
from test_gex import FIRST, SECOND, SESSION, row

from src.gex import profile
from src.models import ET, Snapshot
from src.store import Cover, Store


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "data" / "tradegamma.sqlite")


def snapshot_of(
    symbol: str = "SPY",
    ts: datetime | None = None,
    session_date: date = SESSION,
) -> Snapshot:
    return Snapshot(
        symbol=symbol,
        session_date=session_date,
        ts=ts or datetime(2026, 10, 22, 19, 44, tzinfo=UTC),
        spot=763.53,
        data_mode="live",
        expirations=[FIRST, SECOND],
        rows=[
            row("C", 765, 0.02, volume=182340, oi=51200, iv=0.118),
            row("P", 765, 0.021, volume=40211, oi=33870, iv=0.124),
            row("C", 770, 0.01, volume=5, oi=7, expiration=SECOND, trading_class="SPYW"),
            # Neither IB's gamma nor an IV: discarded
            row("P", 770, None, volume=3, oi=9, expiration=SECOND),
        ],
    )


async def test_a_recorded_snapshot_reads_back_the_same(store):
    original = snapshot_of()

    snapshot_id = await store.save(original)

    assert await store.load("SPY", snapshot_id) == replace(original, id=snapshot_id)


async def test_the_profile_of_a_recorded_snapshot_is_the_live_one_with_its_id(store):
    original = snapshot_of()

    snapshot_id = await store.save(original)
    recorded = await store.load("SPY", snapshot_id)

    assert recorded is not None
    assert profile(recorded) == {**profile(original), "snapshot_id": snapshot_id}
    assert snapshot_id is not None


async def test_a_recorded_snapshots_profile_has_each_expirations_expected_move(store):
    # Worked out when read, so snapshots recorded before it existed have it
    snapshot_id = await store.save(snapshot_of())
    recorded = await store.load("SPY", snapshot_id)

    assert recorded is not None
    # The 1st's: 763.53 × 12.1% (its 765's call and put) × √(6.5 h); the
    # 2nd has no IV
    assert [e["expected_move"] for e in profile(recorded)["expirations"]] == [
        pytest.approx(2.516611, rel=1e-5),
        None,
    ]


async def test_latest_is_the_symbols_newest_snapshot(store):
    await store.save(snapshot_of(ts=datetime(2026, 10, 22, 19, 45, tzinfo=UTC)))
    newest = await store.save(snapshot_of(ts=datetime(2026, 10, 22, 19, 46, tzinfo=UTC)))
    await store.save(snapshot_of("QQQ", ts=datetime(2026, 10, 22, 19, 50, tzinfo=UTC)))
    await store.save(snapshot_of(ts=datetime(2026, 10, 22, 19, 44, tzinfo=UTC)))

    latest = await store.load("SPY", "latest")

    assert latest is not None and latest.id == newest


async def test_there_is_no_snapshot_of_a_symbol_with_none_recorded_or_of_another(store):
    snapshot_id = await store.save(snapshot_of("QQQ"))

    assert await store.load("SPY", "latest") is None
    assert await store.load("SPY", snapshot_id) is None
    assert await store.load("QQQ", snapshot_id + 1) is None


async def test_sessions_are_the_symbols_dates_with_recordings_oldest_first(store):
    for symbol, day in [("SPY", 22), ("SPY", 20), ("SPY", 22), ("QQQ", 21)]:
        await store.save(snapshot_of(symbol, session_date=date(2026, 10, day)))

    assert await store.sessions("SPY") == ["2026-10-20", "2026-10-22"]
    assert await store.sessions("IWM") == []


async def test_the_database_folder_is_created_if_it_does_not_exist(tmp_path):
    path = tmp_path / "a" / "b" / "tradegamma.sqlite"

    await Store(path).save(snapshot_of())

    assert path.exists()


async def record_at(store, *times: str, symbol: str = "SPY", session_date: date = SESSION):
    """Record a snapshot at each time (ET, HH:MM:SS) of session_date; their ids."""
    ids = []
    for at in times:
        ts = datetime.fromisoformat(f"{session_date}T{at}").replace(tzinfo=ET)
        ids.append(await store.save(snapshot_of(symbol, ts=ts, session_date=session_date)))
    return ids


async def test_profiles_are_the_latest_and_the_last_snapshot_at_or_before_each_quarter_hour(
    store,
):
    _, b, c, d = await record_at(store, "10:01:00", "10:14:30", "10:15:30", "10:44:00")

    profiles = await store.profiles("SPY", SESSION)

    # Nothing is at or before 10:00, and 10:45 is after the last snapshot
    assert [(p["id"], p["label"]) for p in profiles] == [
        (d, "último"),
        (b, "10:15"),
        (c, "10:30"),
    ]
    assert profiles[0]["ts"] == "2026-10-22T14:44:00Z"


async def test_the_profiles_of_a_session_are_only_its_own_symbols_snapshots(store):
    [mine] = await record_at(store, "10:05:00")
    await record_at(store, "10:05:00", symbol="QQQ")
    await record_at(store, "10:05:00", session_date=date(2026, 10, 21))

    profiles = await store.profiles("SPY", SESSION)

    assert [p["id"] for p in profiles] == [mine]
    assert await store.profiles("IWM", SESSION) == []


def candle_at(at: str, close: float = 760.0, volume: float | None = 1000) -> dict:
    """A candle as candle() gives it, starting at an ISO-8601 UTC time."""
    return {
        "time": int(datetime.fromisoformat(at).timestamp()),
        "open": 759.0,
        "high": 761.0,
        "low": 758.0,
        "close": close,
        "volume": volume,
    }


def day_of(candle: dict) -> str:
    return datetime.fromtimestamp(candle["time"], ET).date().isoformat()


async def cache(
    store,
    candles: list[dict],
    symbol: str = "SPY",
    interval: str = "5m",
    through: datetime = datetime(2026, 10, 22, 20, tzinfo=UTC),
):
    """Cache candles, as IB sent them up to through."""
    await store.save_candles(symbol, interval, candles, through=through)


async def test_cached_candles_are_the_last_sessions_up_to_a_date_in_time_order(store):
    # 09:30 and 15:55 ET of four sessions, saved out of order
    days = ["2026-10-19", "2026-10-21", "2026-10-20", "2026-10-22"]
    await cache(store, [candle_at(f"{d}T{t}Z") for d in days for t in ("19:55:00", "13:30:00")])

    last_two = await store.candles("SPY", "5m", 2)
    up_to_the_21st = await store.candles("SPY", "5m", 2, until=date(2026, 10, 21))

    assert [day_of(c) for c in last_two] == ["2026-10-21"] * 2 + ["2026-10-22"] * 2
    assert [c["time"] for c in last_two] == sorted(c["time"] for c in last_two)
    assert [day_of(c) for c in up_to_the_21st] == ["2026-10-20"] * 2 + ["2026-10-21"] * 2


async def test_a_session_is_the_candles_date_in_new_york(store):
    # 19:55 ET on the 21st is already the 22nd in UTC
    await cache(store, [candle_at("2026-10-21T23:55:00Z"), candle_at("2026-10-22T13:30:00Z")])

    assert [day_of(c) for c in await store.candles("SPY", "5m", 1)] == ["2026-10-22"]


async def test_a_cached_candle_reads_back_as_it_was_saved_with_no_volume_as_none(store):
    candles = [candle_at("2026-10-22T13:30:00Z", volume=None), candle_at("2026-10-22T13:35:00Z")]
    await cache(store, candles, symbol="SPX")

    assert await store.candles("SPX", "5m", 20) == candles


async def test_a_candle_saved_again_replaces_the_one_cached(store):
    # The one in progress when the history was asked for, then closed
    await cache(store, [candle_at("2026-10-22T13:30:00Z", close=760.1)])
    await cache(store, [candle_at("2026-10-22T13:30:00Z", close=760.9)])

    assert [c["close"] for c in await store.candles("SPY", "5m", 20)] == [760.9]


async def test_the_candles_of_each_ticker_and_interval_are_cached_apart(store):
    await cache(store, [candle_at("2026-10-22T13:30:00Z", close=1)])
    await cache(store, [candle_at("2026-10-22T13:30:00Z", close=2)], interval="1m")
    await cache(store, [candle_at("2026-10-22T13:30:00Z", close=3)], symbol="QQQ")

    assert [c["close"] for c in await store.candles("SPY", "5m", 20)] == [1]
    assert [c["close"] for c in await store.candles("SPY", "1m", 20)] == [2]
    assert await store.candles("IWM", "5m", 20) == []
    assert await store.cover("SPY", "15m") is None


async def test_the_cover_runs_from_the_first_cached_session_and_never_goes_back(store):
    await cache(
        store,
        [candle_at("2026-10-21T13:30:00Z"), candle_at("2026-10-22T13:30:00Z")],
        through=datetime(2026, 10, 22, 18, tzinfo=UTC),
    )
    # A past session's, ending before the cover
    await cache(
        store, [candle_at("2026-10-20T13:30:00Z")], through=datetime(2026, 10, 20, 20, tzinfo=UTC)
    )

    assert await store.cover("SPY", "5m") == Cover(
        first=date(2026, 10, 20), through=datetime(2026, 10, 22, 18, tzinfo=UTC)
    )

    await cache(
        store, [candle_at("2026-10-22T18:30:00Z")], through=datetime(2026, 10, 22, 19, tzinfo=UTC)
    )

    assert await store.cover("SPY", "5m") == Cover(
        first=date(2026, 10, 20), through=datetime(2026, 10, 22, 19, tzinfo=UTC)
    )


async def test_the_cached_sessions_are_counted_up_to_a_date(store):
    days = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22"]
    await cache(store, [candle_at(f"{d}T{t}Z") for d in days for t in ("13:30:00", "19:55:00")])

    assert await store.cached_sessions("SPY", "5m") == 4
    assert await store.cached_sessions("SPY", "5m", until=date(2026, 10, 20)) == 2
    assert await store.cached_sessions("SPY", "1m") == 0


def group(time: int, side="buy", venue="exchange", price=763.53, volume=100.0, prints=2) -> dict:
    return {
        "time": time,
        "side": side,
        "venue": venue,
        "price": price,
        "volume": volume,
        "prints": prints,
    }


async def test_the_trade_groups_of_a_session_are_read_as_they_were_saved(store):
    groups = [group(100), group(100, side=None, venue="off"), group(101, side="mid")]
    await store.save_trade_groups("SPY", SESSION, groups)
    await store.save_trade_groups("SPY", SESSION, [group(102, side="sell")])

    assert await store.trade_groups("SPY", SESSION) == [*groups, group(102, side="sell")]


async def test_the_trade_groups_of_another_ticker_or_session_are_not_mixed(store):
    await store.save_trade_groups("SPY", SESSION, [group(100)])
    await store.save_trade_groups("QQQ", SESSION, [group(200)])
    await store.save_trade_groups("SPY", date(2026, 10, 23), [group(300)])

    assert await store.trade_groups("SPY", SESSION) == [group(100)]
    assert await store.trade_groups("SPY", date(2026, 10, 21)) == []


def sample(time, bid=763.52):
    return {
        "time": time,
        "bids": [[bid, 1200], [round(bid - 0.01, 2), 3400]],
        "asks": [[round(bid + 0.01, 2), 800], [round(bid + 0.02, 2), 2100]],
    }


async def test_the_book_samples_of_a_session_are_read_as_they_were_saved_in_time_order(store):
    await store.save_book_samples("SPY", SESSION, [sample(100), sample(102)])
    await store.save_book_samples("SPY", SESSION, [sample(104)])

    assert await store.book_samples("SPY", SESSION) == [sample(100), sample(102), sample(104)]


async def test_the_book_samples_of_another_ticker_or_session_are_not_mixed(store):
    await store.save_book_samples("SPY", SESSION, [sample(100)])
    await store.save_book_samples("QQQ", SESSION, [sample(200)])
    await store.save_book_samples("SPY", date(2026, 10, 23), [sample(300)])

    assert await store.book_samples("SPY", SESSION) == [sample(100)]
    assert await store.book_samples("SPY", date(2026, 10, 21)) == []


# Drawings (spec 15): the user's own, each by the id the browser gave it


def hline(drawing_id: str, price: float) -> dict:
    return {"id": drawing_id, "kind": "hline", "price": price}


async def test_a_saved_drawing_reads_back_the_same(store):
    await store.save_drawing("SPY", hline("a", 763.53))

    assert await store.drawings("SPY") == [hline("a", 763.53)]


async def test_a_tickers_drawings_are_listed_in_the_order_they_were_made(store):
    for drawing_id, price in (("c", 1.0), ("a", 2.0), ("b", 3.0)):
        await store.save_drawing("SPY", hline(drawing_id, price))

    assert [d["id"] for d in await store.drawings("SPY")] == ["c", "a", "b"]


async def test_a_drawing_saved_again_is_replaced_where_it_was(store):
    await store.save_drawing("SPY", hline("a", 1.0))
    await store.save_drawing("SPY", hline("b", 2.0))

    await store.save_drawing("SPY", hline("a", 1.5))

    assert await store.drawings("SPY") == [hline("a", 1.5), hline("b", 2.0)]


async def test_a_tickers_drawings_are_its_own(store):
    await store.save_drawing("SPY", hline("a", 763.53))
    await store.save_drawing("QQQ", hline("b", 640.0))

    assert await store.drawings("SPY") == [hline("a", 763.53)]
    assert await store.drawings("IWM") == []


async def test_a_drawing_is_deleted_alone(store):
    await store.save_drawing("SPY", hline("a", 1.0))
    await store.save_drawing("SPY", hline("b", 2.0))
    await store.save_drawing("QQQ", hline("c", 3.0))

    await store.delete_drawing("SPY", "a")
    # Not another ticker's, even by its id, and one that isn't is nothing
    await store.delete_drawing("SPY", "c")
    await store.delete_drawing("SPY", "never")

    assert await store.drawings("SPY") == [hline("b", 2.0)]
    assert await store.drawings("QQQ") == [hline("c", 3.0)]


async def test_all_of_a_tickers_drawings_are_deleted_and_no_others(store):
    await store.save_drawing("SPY", hline("a", 1.0))
    await store.save_drawing("SPY", hline("b", 2.0))
    await store.save_drawing("QQQ", hline("c", 3.0))

    await store.delete_drawings("SPY")

    assert await store.drawings("SPY") == []
    assert await store.drawings("QQQ") == [hline("c", 3.0)]


async def test_a_drawing_saved_under_another_ticker_leaves_the_first_ones_alone(store):
    # A drawing is its ticker's, as deleting it is: the same id under another
    # ticker is another drawing, not this one moved
    await store.save_drawing("SPY", hline("a", 1.0))

    await store.save_drawing("QQQ", hline("a", 2.0))

    assert await store.drawings("SPY") == [hline("a", 1.0)]
    assert await store.drawings("QQQ") == [hline("a", 2.0)]


# The watchlist (spec 23, ADR 0004): one ordered list of symbols


async def test_the_watchlist_starts_empty_and_keeps_the_order_symbols_were_added_in(store):
    assert await store.watchlist() == []

    for symbol in ("SPY", "QQQ", "AAPL"):
        await store.add_watchlist(symbol)

    assert await store.watchlist() == ["SPY", "QQQ", "AAPL"]


async def test_a_symbol_is_stripped_and_upper_cased_and_kept_once(store):
    await store.add_watchlist(" spy ")
    await store.add_watchlist("QQQ")
    await store.add_watchlist("SPY")

    assert await store.watchlist() == ["SPY", "QQQ"]


async def test_a_symbol_moves_to_a_position(store):
    for symbol in ("SPY", "QQQ", "AAPL"):
        await store.add_watchlist(symbol)

    await store.move_watchlist("AAPL", 0)
    assert await store.watchlist() == ["AAPL", "SPY", "QQQ"]

    await store.move_watchlist("AAPL", 99)
    assert await store.watchlist() == ["SPY", "QQQ", "AAPL"]


async def test_moving_a_symbol_not_in_the_list_does_nothing(store):
    await store.add_watchlist("SPY")

    await store.move_watchlist("QQQ", 0)

    assert await store.watchlist() == ["SPY"]


async def test_a_removed_symbol_leaves_the_rest_in_order(store):
    for symbol in ("SPY", "QQQ", "AAPL"):
        await store.add_watchlist(symbol)

    await store.remove_watchlist("qqq")
    await store.remove_watchlist("NVDA")

    assert await store.watchlist() == ["SPY", "AAPL"]
