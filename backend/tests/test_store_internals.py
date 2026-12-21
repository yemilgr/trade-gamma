"""The minutes of ADD and VOLD recorded in SQLite (spec 65)."""

import sqlite3
from contextlib import closing
from datetime import date, datetime

import pytest

from src.models import ET
from src.store import Store

THURSDAY = date(2026, 10, 22)
WEDNESDAY = date(2026, 10, 21)


def at(text: str, day: date = THURSDAY) -> int:
    return int(datetime.fromisoformat(f"{day}T{text}").replace(tzinfo=ET).timestamp())


def row(market: str, time: int, **values) -> dict:
    nothing = dict.fromkeys(("adv", "dec", "up_vol", "down_vol"))
    return {"market": market, "time": time} | nothing | values


@pytest.fixture
def path(tmp_path):
    return tmp_path / "data" / "tradegamma.sqlite"


async def test_the_minutes_of_a_session_come_back_in_time_order(path):
    later = row("NYSE", at("09:31"), adv=844, dec=1896, up_vol=808e6, down_vol=1305.6e6)
    first = row("NASDAQ", at("09:30"), adv=2160, dec=2935)
    before = row("NYSE", at("15:59", WEDNESDAY), adv=1, dec=2)
    await Store(path).save_internal_minutes([later, first, before])

    # They outlive the app
    store = Store(path)
    assert await store.internal_minutes(THURSDAY) == [first, later]
    assert await store.internal_minutes(WEDNESDAY) == [before]
    assert await store.internal_minutes(date(2026, 10, 20)) == []


async def test_a_minute_saved_again_keeps_the_last_of_each_value(path):
    store = Store(path)
    await store.save_internal_minutes([row("NYSE", at("09:30"), adv=1, dec=2, up_vol=3, down_vol=4)])
    # As after a restart, with the volume not heard yet
    await store.save_internal_minutes([row("NYSE", at("09:30"), adv=10, dec=20)])

    assert await store.internal_minutes(THURSDAY) == [
        row("NYSE", at("09:30"), adv=10, dec=20, up_vol=3, down_vol=4)
    ]


async def test_the_old_samples_are_still_dropped_and_these_arent(path):
    path.parent.mkdir()
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE internal_sample (value REAL)")
    await Store(path).save_internal_minutes([row("NYSE", at("09:30"), adv=1, dec=2)])

    await Store(path).sessions("SPY")

    with closing(sqlite3.connect(path)) as db:
        tables = {name for (name,) in db.execute("SELECT name FROM sqlite_master")}
    assert "internal_minute" in tables and "internal_sample" not in tables


async def test_trin_is_added_to_existing_database_without_losing_values(path):
    path.parent.mkdir()
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE internal_minute (market TEXT, session_date TEXT, time INTEGER, "
                   "adv REAL, dec REAL, up_vol REAL, down_vol REAL, PRIMARY KEY (market, time))")
        db.execute("INSERT INTO internal_minute VALUES (?, ?, ?, ?, ?, ?, ?)",
                   ("NYSE", THURSDAY.isoformat(), at("09:30"), 1, 2, 3, 4))
    store = Store(path)
    await store.save_internal_minutes([row("NYSE", at("09:30"), trin=1.2)])
    assert await store.internal_minutes(THURSDAY) == [
        row("NYSE", at("09:30"), adv=1, dec=2, up_vol=3, down_vol=4, trin=1.2)
    ]
