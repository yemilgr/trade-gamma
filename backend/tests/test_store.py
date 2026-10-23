"""Recorded snapshots in SQLite: raw contract data in, the same snapshot out
(docs/SPEC.md §7.6)."""

from dataclasses import replace
from datetime import UTC, date, datetime

import pytest
from test_gex import FIRST, SECOND, SESSION, row

from src.gex import profile
from src.models import ET, Snapshot
from src.store import Store


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "data" / "gex.sqlite")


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
    path = tmp_path / "a" / "b" / "gex.sqlite"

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
