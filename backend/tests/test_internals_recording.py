"""The recording of ADD and VOLD (spec 65): what IB has no history of, kept by
minute while the market is open, whoever watches."""

import asyncio
import sqlite3
from datetime import date, datetime

import pytest
from conftest import errors, until, warnings
from test_internals import HOURS, NOTHING, at, closes

from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import Internals
from src.market_session import MarketClock
from src.models import ET
from src.store import Store
from src.subscriptions import Subscriptions

# The clock starts at 14:00 ET of Thursday 2026-10-22
THURSDAY = date(2026, 10, 22)
LINES = ["AD-NASD", "AD-NYSE", "TRIN-NASD", "TRIN-NYSE", "VOL-NASD", "VOL-NYSE"]


def et(text: str, day: str = "2026-10-22") -> datetime:
    return datetime.fromisoformat(f"{day}T{text}").replace(tzinfo=ET)


@pytest.fixture(autouse=True)
def hours(ib):
    ib.liquid_hours["SPY"] = HOURS


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "internals.sqlite")


@pytest.fixture
def subscriptions(ib, clock, store):
    contracts = Contracts(ib, 3, 2, now=clock.now)
    return Subscriptions(ib, contracts, CandleCache(ib, store, contracts, history_sessions=20))


@pytest.fixture
def started(subscriptions, store, clock):
    """Start the internals of a backend; another is its next run."""
    all_of_them = []

    def started() -> Internals:
        market = MarketClock(subscriptions.contracts, "SPY", clock.now)
        internals = Internals(subscriptions, market, store, now=clock.now, sleep=clock.sleep)
        internals.start()
        all_of_them.append(internals)
        return internals

    yield started
    for internals in all_of_them:
        internals.stop()


@pytest.fixture
async def internals(started, ib):
    """The internals of a backend that records, its four lines open."""
    internals = started()
    await until(lambda: len(ib.market_data) == 6)
    return internals


def row(market: str, time: int, **values) -> dict:
    nothing = dict.fromkeys(("adv", "dec", "up_vol", "down_vol"))
    return {"market": market, "time": time} | nothing | values


async def until_recorded(store: Store, rows: int):
    async with asyncio.timeout(2):
        while len(await store.internal_minutes(THURSDAY)) < rows:
            await asyncio.sleep(0.005)


async def looked():
    """The recorder has looked at the clock, and written what it had to."""
    await asyncio.sleep(0.06)


async def test_add_and_vold_are_in_the_minutes_with_nobody_watching(internals, ib):
    assert sorted(ib.market_data) == LINES

    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    ib.tick("AD-NASD", bid=2160.0, ask=2935.0)
    ib.tick("VOL-NYSE", bid=808e6, ask=1305.6e6)
    ib.tick("VOL-NASD", bid=3325e6, ask=2045e6)
    answer = await internals.session()

    assert answer["minutes"] == [
        {
            "time": at("14:00"),
            "NYSE": NOTHING | {"adv": 844, "dec": 1896, "up_vol": 808e6, "down_vol": 1305.6e6},
            "NASDAQ": NOTHING | {"adv": 2160, "dec": 2935, "up_vol": 3325e6, "down_vol": 2045e6},
        }
    ]
    assert answer["recorded_from"] == at("14:00")


async def test_it_keeps_a_row_a_minute_of_each_market_every_5_seconds(
    internals, ib, store, clock
):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.advance(5)
    await until_recorded(store, 1)
    ib.tick("AD-NYSE", bid=850.0, ask=1890.0)
    ib.tick("VOL-NYSE", bid=808e6, ask=1305e6)
    clock.advance(4.9)
    await looked()
    assert [m["adv"] for m in await store.internal_minutes(THURSDAY)] == [844]

    clock.advance(0.1)
    await looked()
    assert await store.internal_minutes(THURSDAY) == [
        row("NYSE", at("14:00"), adv=850, dec=1890, up_vol=808e6, down_vol=1305e6)
    ]

    ib.tick("AD-NASD", bid=2160.0, ask=2935.0)
    clock.advance(60)
    ib.tick("AD-NYSE", bid=900.0, ask=1840.0)
    await until_recorded(store, 3)
    assert await store.internal_minutes(THURSDAY) == [
        row("NASDAQ", at("14:00"), adv=2160, dec=2935),
        row("NYSE", at("14:00"), adv=850, dec=1890, up_vol=808e6, down_vol=1305e6),
        row("NYSE", at("14:01"), adv=900, dec=1840),
    ]


async def test_the_last_value_of_a_minute_is_the_one_kept(internals, ib, store, clock):
    clock.at = et("14:00:58")
    await looked()
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.at = et("14:00:59.9")
    ib.tick("AD-NYSE", bid=850.0, ask=1890.0)
    clock.at = et("14:01:03")
    await until_recorded(store, 1)

    assert await store.internal_minutes(THURSDAY) == [row("NYSE", at("14:00"), adv=850, dec=1890)]


def ad_nyse(answer: dict) -> list[tuple]:
    return [(m["time"], m["NYSE"]["adv"], m["NYSE"]["dec"]) for m in answer["minutes"]]


async def test_a_past_session_recorded_is_read_later(started, internals, ib, clock):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.advance(60)
    await looked()
    ib.tick("AD-NYSE", bid=850.0, ask=1890.0)
    clock.advance(5)
    await looked()
    internals.stop()
    clock.at = et("14:00", "2026-10-23")
    tomorrow = started()
    await looked()

    answer = await tomorrow.session(THURSDAY)

    assert ad_nyse(answer) == [(at("14:00"), 844, 1896), (at("14:01"), 850, 1890)]
    assert (answer["close"], answer["recorded_from"]) == (at("16:00"), at("14:00"))
    today = await tomorrow.session()
    assert (today["minutes"], today["recorded_from"]) == ([], None)


async def test_after_a_restart_the_session_goes_on_from_what_was_recorded(
    started, internals, ib, clock
):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.advance(5)
    await looked()
    internals.stop()
    clock.at = et("14:20")
    again = started()
    heard = []
    again.watch(heard.append)
    await until(lambda: len(ib.market_data) == 8)
    ib.tick("AD-NYSE", bid=900.0, ask=1840.0)
    await until(lambda: heard)

    answer = await again.session()

    # Off in between: a gap, not a value carried over
    assert ad_nyse(answer) == [(at("14:00"), 844, 1896), (at("14:20"), 900, 1840)]
    assert answer["recorded_from"] == at("14:00")
    assert heard[-1]["recorded_from"] == at("14:00")


# What isn't recorded


@pytest.mark.parametrize(
    "sent",
    [{}, {"bid": -1.0, "ask": -1.0}, {"bid": 0.0, "ask": 0.0}, {"bid": 844.0}, {"ask": 1896.0}],
)
async def test_without_both_values_nothing_is_recorded(internals, ib, store, clock, sent):
    ib.tick("AD-NYSE", **sent)
    clock.advance(5)
    await looked()

    assert await store.internal_minutes(THURSDAY) == []
    answer = await internals.session()
    assert (answer["minutes"], answer["recorded_from"]) == ([], None)


async def test_one_side_at_zero_is_a_value(internals, ib):
    ib.tick("VOL-NYSE", bid=0.0, ask=1305e6)

    [minute] = (await internals.session())["minutes"]
    assert (minute["NYSE"]["up_vol"], minute["NYSE"]["down_vol"]) == (0, 1305e6)


async def test_a_value_lost_for_a_moment_leaves_the_last_pair(internals, ib):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    # What ib_async makes of the advancing with no issue unchanged
    ib.tick("AD-NYSE", bid=-1.0, ask=1890.0)

    assert ad_nyse(await internals.session()) == [(at("14:00"), 844, 1896)]


# The session and the connection


async def test_the_lines_are_open_from_the_open_to_the_close(started, ib, store, clock):
    clock.at = et("09:29:50")
    started()
    await looked()
    assert ib.market_data_log == []

    clock.at = et("09:30:00")
    await until(lambda: len(ib.market_data) == 6)
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.at = et("15:59:58")
    await looked()
    ib.tick("AD-NYSE", bid=850.0, ask=1890.0)
    clock.at = et("16:00:00")
    # Before anybody looked at the clock
    ib.tick("AD-NYSE", bid=1.0, ask=2.0)
    await until(lambda: ib.market_data == {})
    clock.at = et("16:00:30")
    await looked()

    assert [(m["time"], m["adv"]) for m in await store.internal_minutes(THURSDAY)] == [
        (at("09:30"), 844),
        (at("15:59"), 850),
    ]


async def test_the_next_session_starts_with_nothing_of_the_last(internals, ib, store, clock):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.at = et("16:00")
    await until(lambda: ib.market_data == {})
    clock.at = et("09:30", "2026-10-23")
    await until(lambda: len(ib.market_data) == 6)
    # ib_async hands out the ticker of the day before, with its values
    ib.tick("AD-NYSE", bid=12.0)
    await looked()
    assert (await internals.session())["minutes"] == []

    ib.tick("AD-NYSE", bid=12.0, ask=15.0)
    answer = await internals.session()
    assert answer["recorded_from"] == at("09:30", "2026-10-23")
    # A half day, as IB lists it
    clock.at = et("13:00", "2026-10-23")
    await until(lambda: ib.market_data == {})


async def test_nothing_is_recorded_on_a_holiday(started, ib):
    ib.liquid_hours["SPY"] = "20261022:CLOSED;20261023:0930-20261023:1600"
    started()
    await looked()

    assert ib.market_data_log == []


async def test_ib_down_is_a_gap(internals, subscriptions, ib, store, clock):
    heard = []
    internals.watch(heard.append)
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    await until(lambda: heard)
    clock.at = et("14:00:20")
    ib.drop()
    internals.interrupt()
    clock.at = et("14:01:00")
    await until(lambda: heard[-1]["closed"])
    clock.at = et("14:01:01")
    await until(lambda: not heard[-1]["closed"])
    # Nor is what there was carried over
    assert heard[-1]["minute"]["NYSE"]["adv"] is None
    clock.at = et("14:03:10")
    await looked()

    ib.connected = True
    await subscriptions.resubscribe()
    await looked()
    assert ad_nyse(await internals.session()) == [(at("14:00"), 844, 1896)]
    ib.tick("AD-NYSE", bid=900.0, ask=1840.0)
    clock.at = et("14:03:20")
    await looked()

    recorded = [(m["time"], m["adv"]) for m in await store.internal_minutes(THURSDAY)]
    assert recorded == [(at("14:00"), 844), (at("14:03"), 900)]
    answer = await internals.session()
    assert [time for time, adv, _ in ad_nyse(answer) if adv] == [at("14:00"), at("14:03")]


async def test_started_with_ib_down_it_records_once_its_back(
    started, subscriptions, ib
):
    ib.drop()
    started()
    await looked()
    assert ib.market_data_log == [] and ib.contract_details_requests == []

    ib.connected = True
    await subscriptions.resubscribe()
    await until(lambda: len(ib.market_data) == 6)


async def test_stopping_lets_go_of_the_lines(internals, ib):
    internals.stop()

    assert ib.market_data == {}


# What fails


@pytest.mark.parametrize("error", [OSError("disk full"), sqlite3.OperationalError("locked")])
async def test_a_failure_of_the_store_is_a_warning_and_its_tried_again(
    internals, ib, store, clock, caplog, monkeypatch, error
):
    async def failing(minutes):
        raise error

    with monkeypatch.context() as patched:
        patched.setattr(store, "save_internal_minutes", failing)
        ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
        clock.advance(5)
        await until(lambda: warnings(caplog))
        assert str(error) in warnings(caplog)[0] and errors(caplog) == []
    clock.advance(60)
    await until_recorded(store, 1)

    assert await store.internal_minutes(THURSDAY) == [row("NYSE", at("14:00"), adv=844, dec=1896)]


async def test_with_a_store_that_cant_be_read_the_rest_is_served(
    internals, ib, store, caplog, monkeypatch
):
    async def failing(day):
        raise sqlite3.DatabaseError("malformed")

    monkeypatch.setattr(store, "internal_minutes", failing)
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7}, day="2026-10-20")

    answer = await internals.session(date(2026, 10, 20))

    assert answer["minutes"][0]["NYSE"] == NOTHING | {"tick": 7}
    assert [w for w in warnings(caplog) if "malformed" in w]


async def test_a_line_ib_refuses_is_the_notice_until_it_brings_a_value(started, ib, clock):
    ib.market_data_refusals["VOL-NYSE"] = (354, "Requested market data is not subscribed.")
    internals = started()
    await until(lambda: len(ib.market_data) == 6)

    assert (await internals.session())["notice"] == "subscription"

    ib.tick("VOL-NYSE", bid=808e6, ask=1305e6)
    assert (await internals.session())["notice"] is None


async def test_an_index_ib_doesnt_know_doesnt_stop_the_others(started, ib, clock, caplog):
    ib.unknown_symbols.add("AD-NASD")
    started()
    await until(lambda: len(ib.market_data) == 5)
    clock.advance(300)
    await looked()

    assert len([w for w in warnings(caplog) if "AD-NASD" in w]) == 1


# With TICK and TRIN


async def test_a_past_session_has_both(started, internals, ib, clock):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    clock.advance(5)
    await looked()
    internals.stop()
    clock.at = et("14:00", "2026-10-23")
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7, "14:00": 8, "15:59": 9})

    answer = await started().session(THURSDAY)

    assert [(m["time"], m["NYSE"]["tick"], m["NYSE"]["adv"]) for m in answer["minutes"]] == [
        (at("09:30"), 7, None),
        (at("14:00"), 8, 844),
        (at("15:59"), 9, None),
    ]
    assert answer["recorded_from"] == at("14:00")


async def test_a_past_half_day_has_both_up_to_its_close(started, store, ib):
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7, "12:59": 9}, day="2026-10-20")
    await store.save_internal_minutes(
        [
            row("NYSE", at("12:58", "2026-10-20"), adv=1, dec=2),
            row("NYSE", at("12:59", "2026-10-20"), adv=3, dec=4),
        ]
    )

    answer = await started().session(date(2026, 10, 20))

    assert (answer["close"], answer["recorded_from"]) == (
        at("13:00", "2026-10-20"),
        at("12:58", "2026-10-20"),
    )
    assert [(m["time"], m["NYSE"]["tick"], m["NYSE"]["adv"]) for m in answer["minutes"]] == [
        (at("09:30", "2026-10-20"), 7, None),
        (at("12:58", "2026-10-20"), None, 1),
        (at("12:59", "2026-10-20"), 9, 3),
    ]


async def test_a_past_session_never_recorded_has_tick_and_trin_alone(started, internals, ib):
    # Today's is being recorded: nothing of it is of another day
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7, "15:59": 9}, day="2026-10-20")
    ib.index_bars["TRIN-NYSE"] = closes({"09:30": 0.9, "15:59": 1.1}, day="2026-10-20")

    answer = await internals.session(date(2026, 10, 20))

    assert [m["NYSE"] for m in answer["minutes"]] == [
        dict.fromkeys(("adv", "dec", "up_vol", "down_vol")) | {"tick": tick, "trin": trin}
        for tick, trin in ((7, 0.9), (9, 1.1))
    ]
    assert (answer["recorded_from"], answer["notice"]) == (None, None)


async def test_a_session_recorded_only_in_the_morning_is_not_a_half_day(started, store, clock):
    await store.save_internal_minutes([row("NYSE", at("10:00", "2026-10-20"), adv=1, dec=2)])

    answer = await started().session(date(2026, 10, 20))

    assert (answer["close"], len(answer["minutes"])) == (at("16:00", "2026-10-20"), 1)


# Live


@pytest.fixture
async def heard(internals, ib):
    """The messages of somebody who watches, with the eight lines open."""
    heard = []
    internals.watch(heard.append)
    await until(lambda: len(ib.market_data) == 8)
    return heard


async def test_the_messages_have_them_and_since_when(heard, ib, clock):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    await until(lambda: heard)
    assert heard[-1]["minute"] == {
        "time": at("14:00"),
        "NYSE": NOTHING | {"adv": 844, "dec": 1896},
        "NASDAQ": NOTHING,
    }
    assert heard[-1]["recorded_from"] == at("14:00")
    heard.clear()

    ib.tick("AD-NYSE", bid=850.0, ask=1890.0)
    clock.at = et("14:01:00")
    ib.tick("AD-NYSE", bid=900.0, ask=1840.0)
    await until(lambda: heard)
    clock.at = et("14:01:01")
    await until(lambda: len(heard) == 2)

    closed, progress = heard
    assert (closed["closed"], closed["minute"]["NYSE"]["adv"]) == (True, 850)
    assert (progress["closed"], progress["minute"]["NYSE"]["adv"]) == (False, 900)
    assert progress["recorded_from"] == at("14:00")


async def test_a_minute_starts_with_the_last_values_but_records_only_its_own(
    heard, internals, ib, store, clock
):
    ib.tick("AD-NYSE", bid=844.0, ask=1896.0)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: heard)

    # Nothing of AD comes in the first second of the next minute, nor after
    clock.at = et("14:01:00")
    await until(lambda: heard[-1]["closed"])
    clock.at = et("14:01:01")
    await until(lambda: not heard[-1]["closed"])
    assert heard[-1]["minute"]["NYSE"]["adv"] == 844
    assert (await internals.session())["minutes"][-1]["NYSE"]["adv"] == 844

    clock.at = et("14:02:00")
    await until(lambda: heard[-1]["closed"])
    assert (heard[-1]["minute"]["time"], heard[-1]["minute"]["NYSE"]["adv"]) == (at("14:01"), None)
    clock.at = et("14:02:06")
    await looked()
    assert not heard[-1]["closed"] and heard[-1]["minute"]["NYSE"]["adv"] is None
    assert [m["time"] for m in await store.internal_minutes(THURSDAY)] == [at("14:00")]


# The backend


def test_the_backend_records_by_itself_and_lets_go_when_it_stops(serve, ports, ib, clock):
    with serve(ports.listen(), recording=True) as api:
        api.portal.call(until, lambda: len(ib.market_data) == 6)
        assert sorted(ib.market_data) == LINES
        api.portal.call(lambda: ib.tick("AD-NYSE", bid=844.0, ask=1896.0))
        clock.advance(5)
        api.portal.call(looked)
        assert ad_nyse(api.get("/api/internals").json()) == [(at("14:00"), 844, 1896)]

    assert sorted(ib.market_data_log[6:]) == [f"-{line}" for line in LINES]

    clock.at = et("14:00", "2026-10-23")
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7, "14:00": 8})
    with serve(ports.listen(), recording=True) as api:
        answer = api.get("/api/internals?session=2026-10-22").json()

    assert ad_nyse(answer) == [(at("09:30"), None, None), (at("14:00"), 844, 1896)]
    assert [m["NYSE"]["tick"] for m in answer["minutes"]] == [7, 8]
    assert answer["recorded_from"] == at("14:00")
    ends = {request.endDateTime for request in ib.historical_requests}
    assert "20261022-20:00:00" in ends


async def test_trin_recorded_without_watchers_survives_restart(internals, ib, clock, store, started):
    ib.tick("TRIN-NYSE", last=1.25)
    clock.advance(60)
    await until_recorded(store, 1)
    internals.stop()
    restarted = started()
    ib.history_refusals["TRIN-NYSE"] = (162, "HMDS query returned no data")
    answer = await restarted.session()
    minute = next(m for m in answer["minutes"] if m["time"] == at("14:00"))
    assert minute["NYSE"]["trin"] == 1.25


async def test_watching_trin_shares_the_recorders_line(internals, ib):
    ib.tick("TRIN-NYSE", last=1.25)
    listener = lambda _: None
    internals.watch(listener)
    await until(lambda: len(ib.market_data) == 8)
    assert ib.market_data_log.count("+TRIN-NYSE") == 1
    assert ib.market_data["TRIN-NYSE"].last == 1.25
    internals.unwatch(listener)
    assert "TRIN-NYSE" in ib.market_data


# What IB sends nothing of, with no error


async def ticking(internals: Internals, ib, clock, minutes: float, **others):
    """The TICK of both markets comes every 30 s, and `others` with it: the
    values of each index by its symbol's kind."""
    for value in range(int(minutes * 2)):
        clock.advance(30)
        for suffix in ("NYSE", "NASD"):
            ib.tick(f"TICK-{suffix}", last=float(value))
            for kind, sent in others.items():
                ib.tick(f"{kind}-{suffix}", **sent)
        await internals.look()


async def test_nothing_of_add_vold_and_trin_while_the_tick_comes_is_a_notice(
    internals, ib, clock, caplog
):
    heard = []
    internals.watch(heard.append)
    await until(lambda: len(ib.market_data) == 8)

    await ticking(internals, ib, clock, 4.5)
    assert heard[-1]["notice"] is None

    await ticking(internals, ib, clock, 1.5)
    assert heard[-1]["notice"] == "silent"
    assert (await internals.session())["notice"] == "silent"
    [warning] = [w for w in warnings(caplog) if "IB is sending no" in w]
    assert "AD-NYSE" in warning and "VOL-NASD" in warning and "TRIN-NYSE" in warning

    both = {"bid": 844.0, "ask": 1896.0}
    await ticking(internals, ib, clock, 1, AD=both, VOL=both, TRIN={"last": 0.9})
    assert heard[-1]["notice"] is None


async def test_one_that_stops_coming_is_the_notice_too(internals, ib, clock):
    heard = []
    internals.watch(heard.append)
    await until(lambda: len(ib.market_data) == 8)
    both = {"bid": 844.0, "ask": 1896.0}
    await ticking(internals, ib, clock, 1, AD=both, VOL=both, TRIN={"last": 0.9})

    # A TRIN can stay as it was far longer than an ADD or a VOLD
    await ticking(internals, ib, clock, 7, VOL=both)

    assert heard[-1]["notice"] == "silent"


async def test_a_trin_that_stays_as_it_was_is_not_one_that_isnt_sent(internals, ib, clock):
    heard = []
    internals.watch(heard.append)
    await until(lambda: len(ib.market_data) == 8)
    both = {"bid": 844.0, "ask": 1896.0}
    await ticking(internals, ib, clock, 1, AD=both, VOL=both, TRIN={"last": 0.9})

    await ticking(internals, ib, clock, 10, AD=both, VOL=both)

    assert heard[-1]["notice"] is None


async def test_with_no_tick_either_it_is_not_said_of_the_others(internals, ib, clock):
    heard = []
    internals.watch(heard.append)
    await until(lambda: len(ib.market_data) == 8)

    for _ in range(12):
        clock.advance(30)
        await internals.look()

    assert internals._notice(THURSDAY) is None
