"""The market internals (spec 65): TICK and TRIN of the NYSE and NASDAQ by
minute, from IB's history and live, through the API and /ws."""

import asyncio
from datetime import datetime

import pytest
from conftest import bar, until, warnings

from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import Internals
from src.market_session import MarketClock
from src.models import ET
from src.store import Store
from src.subscriptions import Subscriptions

# The clock starts at 14:00 ET of Thursday 2026-10-22, with Friday a half day
HOURS = "20261022:0930-20261022:1600;20261023:0930-20261023:1300;20261024:CLOSED"
NOTHING = dict.fromkeys(("tick", "trin", "adv", "dec", "up_vol", "down_vol"))


def at(text: str, day: str = "2026-10-22") -> int:
    """The Unix seconds of a New York time of the day."""
    return int(datetime.fromisoformat(f"{day}T{text}").replace(tzinfo=ET).timestamp())


def closes(values: dict[str, float], day: str = "2026-10-22"):
    """1-minute bars that close at these values, by the New York time they start."""
    bars = []
    for text, value in values.items():
        start = datetime.fromisoformat(f"{day}T{text}").replace(tzinfo=ET)
        bars.append(bar(start.isoformat(), 0, value + 5, value - 5, value))
    return bars


@pytest.fixture(autouse=True)
def hours(ib):
    ib.liquid_hours["SPY"] = HOURS


@pytest.fixture
def api(serve, ports):
    with serve(ports.listen()) as client:
        yield client


@pytest.fixture
def subscriptions(ib, clock, tmp_path):
    contracts = Contracts(ib, 3, 2, now=clock.now)
    cache = CandleCache(ib, Store(tmp_path / "internals.sqlite"), contracts, history_sessions=20)
    return Subscriptions(ib, contracts, cache)


@pytest.fixture
def internals(subscriptions, clock):
    market = MarketClock(subscriptions.contracts, "SPY", clock.now)
    internals = Internals(
        subscriptions, market, subscriptions.candle_cache.store, now=clock.now, sleep=clock.sleep
    )
    yield internals
    internals.stop()


# The history


def test_a_session_is_the_closes_of_the_1_minute_bars_of_each_market(api, ib):
    ib.index_bars = {
        "TICK-NYSE": closes({"09:30": 412, "09:31": -147}),
        "TRIN-NYSE": closes({"09:30": 0.83, "09:31": 0.9}),
        "TICK-NASD": closes({"09:30": -296, "09:31": 18}),
        "TRIN-NASD": closes({"09:30": 0.53, "09:31": 1.2}),
    }

    answer = api.get("/api/internals").json()

    assert answer == {
        "session": "2026-10-22",
        "open": at("09:30"),
        "close": at("16:00"),
        "minutes": [
            {
                "time": at("09:30"),
                "NYSE": NOTHING | {"tick": 412, "trin": 0.83},
                "NASDAQ": NOTHING | {"tick": -296, "trin": 0.53},
            },
            {
                "time": at("09:31"),
                "NYSE": NOTHING | {"tick": -147, "trin": 0.9},
                "NASDAQ": NOTHING | {"tick": 18, "trin": 1.2},
            },
        ],
        "recorded_from": None,
        "notice": None,
    }
    asked = {r.contract.symbol: r for r in ib.historical_requests}
    assert sorted(asked) == ["TICK-NASD", "TICK-NYSE", "TRIN-NASD", "TRIN-NYSE"]
    assert {s: r.contract.exchange for s, r in asked.items()} == {
        "TICK-NASD": "NASDAQ",
        "TICK-NYSE": "NYSE",
        "TRIN-NASD": "NASDAQ",
        "TRIN-NYSE": "NYSE",
    }
    one = asked["TICK-NYSE"]
    assert (one.durationStr, one.barSizeSetting, one.whatToShow, one.useRTH) == (
        "1 D",
        "1 min",
        "TRADES",
        True,
    )


def times(answer: dict) -> list[int]:
    return [minute["time"] for minute in answer["minutes"]]


def test_nothing_outside_the_regular_session(api, ib):
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 1, "15:59": 2})
    # IB's own, whatever it was asked for
    ib._regular = lambda _: True
    ib.index_bars["TICK-NYSE"] += closes({"09:29": -2, "16:00": -2})

    assert times(api.get("/api/internals").json()) == [at("09:30"), at("15:59")]


def test_a_value_that_is_none_is_null_and_a_tick_of_minus_one_is_one(api, ib):
    ib.index_bars["TICK-NYSE"] = closes({"09:30": -1, "09:31": 0})
    ib.index_bars["TRIN-NYSE"] = closes({"09:30": 0, "09:31": -1})

    minutes = api.get("/api/internals").json()["minutes"]

    assert [m["NYSE"]["tick"] for m in minutes] == [-1, 0]
    assert [m["NYSE"]["trin"] for m in minutes] == [None, None]


def test_a_past_session_is_asked_up_to_its_close(api, ib):
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7, "15:59": 9}, day="2026-10-20")

    answer = api.get("/api/internals?session=2026-10-20").json()

    assert (answer["session"], answer["close"]) == ("2026-10-20", at("16:00", "2026-10-20"))
    assert times(answer) == [at("09:30", "2026-10-20"), at("15:59", "2026-10-20")]
    assert ib.historical_requests[0].endDateTime == "20261020-20:00:00"


def test_a_past_holiday_has_no_minutes_and_not_those_of_the_day_before(api, ib):
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 7}, day="2026-10-19")

    answer = api.get("/api/internals?session=2026-10-20").json()

    assert (answer["session"], answer["minutes"]) == ("2026-10-20", [])


def test_a_half_day_closes_when_ib_lists_it(api, clock):
    clock.at = datetime(2026, 10, 23, 10, 0, tzinfo=ET)

    answer = api.get("/api/internals").json()

    assert (answer["session"], answer["close"]) == ("2026-10-23", at("13:00", "2026-10-23"))


def test_a_past_half_day_closes_with_its_last_bar(api, ib):
    # IB no longer lists the hours of a past day
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 1, "12:59": 2}, day="2026-10-20")

    answer = api.get("/api/internals?session=2026-10-20").json()

    assert answer["close"] == at("13:00", "2026-10-20")


def test_before_the_open_it_is_todays_session_still_empty(api, ib, clock):
    clock.at = datetime(2026, 10, 22, 8, 0, tzinfo=ET)
    ib.index_bars["TICK-NYSE"] = closes({"15:59": 2}, day="2026-10-21")

    answer = api.get("/api/internals").json()

    assert (answer["session"], answer["open"], answer["minutes"]) == (
        "2026-10-22",
        at("09:30"),
        [],
    )
    assert ib.historical_requests == []


def test_a_day_with_no_session_shows_the_last_one(api, ib, clock):
    clock.at = datetime(2026, 10, 24, 12, 0, tzinfo=ET)
    ib.liquid_hours["SPY"] = "20261024:CLOSED;20261026:0930-20261026:1600"
    # Friday a holiday: the last session is Thursday's
    ib.index_bars["TICK-NYSE"] = closes({"09:30": 1, "15:59": 2})

    answer = api.get("/api/internals").json()

    assert (answer["session"], answer["open"]) == ("2026-10-22", at("09:30"))
    assert times(answer) == [at("09:30"), at("15:59")]


def test_a_holiday_has_no_session_either(api, ib, clock):
    ib.liquid_hours["SPY"] = "20261022:CLOSED;20261023:0930-20261023:1600"
    ib.index_bars["TICK-NYSE"] = closes({"15:59": 2}, day="2026-10-21")

    assert api.get("/api/internals").json()["session"] == "2026-10-21"


def test_a_half_day_is_taken_for_a_whole_one_until_ib_tells_its_hours(api, ib, clock):
    clock.at = datetime(2026, 10, 23, 12, 59, tzinfo=ET)
    ib.index_bars = everywhere({"12:58": 1}, "2026-10-23")
    ib.contract_details_errors = 100

    answer = api.get("/api/internals").json()
    assert (answer["open"], answer["close"]) == (
        at("09:30", "2026-10-23"),
        at("16:00", "2026-10-23"),
    )
    assert times(answer) == [at("12:58", "2026-10-23")]

    ib.contract_details_errors = 0
    answer = api.get("/api/internals").json()
    assert answer["close"] == at("13:00", "2026-10-23")


def test_a_holiday_is_taken_for_a_session_with_nothing_until_ib_tells_its_hours(api, ib):
    ib.liquid_hours["SPY"] = "20261022:CLOSED;20261023:0930-20261023:1600"
    ib.index_bars = everywhere({"09:30": 1, "15:59": 2}, "2026-10-21")
    ib.contract_details_errors = 100

    answer = api.get("/api/internals").json()
    assert (answer["session"], answer["minutes"]) == ("2026-10-22", [])
    assert answer["open"] == at("09:30")

    ib.contract_details_errors = 0
    answer = api.get("/api/internals").json()
    assert answer["session"] == "2026-10-21"
    assert times(answer) == [at("09:30", "2026-10-21"), at("15:59", "2026-10-21")]


def test_a_session_to_come_asks_ib_nothing(api, ib):
    answer = api.get("/api/internals?session=2026-10-23").json()

    assert (answer["close"], answer["minutes"]) == (at("13:00", "2026-10-23"), [])
    assert ib.historical_requests == []


def test_a_session_on_a_weekend_is_empty(api):
    answer = api.get("/api/internals?session=2026-10-18").json()

    assert (answer["session"], answer["minutes"], answer["notice"]) == ("2026-10-18", [], None)


def asked(ib) -> list[str]:
    return [r.contract.symbol for r in ib.historical_requests]


ALL = ["TICK-NASD", "TICK-NYSE", "TRIN-NASD", "TRIN-NYSE"]


def everywhere(values: dict[str, float], day: str = "2026-10-22"):
    return {symbol: closes(values, day) for symbol in ALL}


def test_a_past_session_is_asked_of_ib_once(api, ib, clock):
    ib.index_bars = everywhere({"09:30": 1}, day="2026-10-20")
    first = api.get("/api/internals?session=2026-10-20").json()
    clock.advance(3600)

    assert api.get("/api/internals?session=2026-10-20").json() == first
    assert sorted(asked(ib)) == ALL


def test_the_session_in_progress_is_brought_up_to_now(api, ib, clock):
    ib.index_bars = everywhere({"13:59": 1})
    api.get("/api/internals")
    clock.advance(10)
    api.get("/api/internals")
    # IB refuses the same request within 15 s
    assert sorted(asked(ib)) == ALL

    clock.advance(120)
    ib.index_bars = everywhere({"13:59": 1, "14:01": 2})

    assert times(api.get("/api/internals").json()) == [at("13:59"), at("14:01")]
    assert len(asked(ib)) == 8


def test_a_session_asked_for_after_its_close_is_asked_once(api, ib, clock):
    clock.at = datetime(2026, 10, 22, 16, 5, tzinfo=ET)
    ib.index_bars = everywhere({"15:59": 1})
    api.get("/api/internals")
    clock.advance(3600)
    api.get("/api/internals")

    assert sorted(asked(ib)) == ALL


async def test_two_who_ask_at_once_share_the_request(internals, ib):
    ib.index_bars = everywhere({"09:30": 1})
    ib.history_answer = asyncio.Event()
    both = asyncio.gather(internals.session(), internals.session())
    await until(lambda: len(asked(ib)) >= 4)
    await asyncio.sleep(0.02)
    ib.history_answer.set()

    first, second = await both

    assert first == second and first["minutes"]
    assert sorted(asked(ib)) == ALL


# What IB doesn't give


@pytest.mark.parametrize(
    "refusal",
    [
        (162, "Historical Market Data Service error message:No market data permissions for NYSE IND"),
        (354, "Requested market data is not subscribed."),
        (10168, "Requested market data is not subscribed. Delayed market data is not enabled."),
    ],
)
def test_a_history_ib_refuses_is_the_notice_and_the_others_are_served(api, ib, refusal):
    ib.index_bars = everywhere({"09:30": 1})
    ib.history_refusals["TICK-NYSE"] = refusal

    response = api.get("/api/internals")

    assert response.status_code == 200
    answer = response.json()
    assert answer["notice"] == "subscription"
    [minute] = answer["minutes"]
    assert minute["NYSE"] == NOTHING | {"trin": 1}
    assert minute["NASDAQ"] == NOTHING | {"tick": 1, "trin": 1}


def test_market_data_taken_by_another_session_is_a_notice_of_its_own(api, ib, clock):
    ib.index_bars = everywhere({"09:30": 1})
    ib.history_refusals["TICK-NYSE"] = (
        162,
        "Historical Market Data Service error message:Trading TWS session is connected from a "
        "different IP address",
    )

    assert api.get("/api/internals").json()["notice"] == "other_session"

    ib.history_refusals.clear()
    clock.advance(20)
    assert api.get("/api/internals").json()["notice"] is None


def test_once_subscribed_the_notice_goes(api, ib, clock):
    ib.index_bars = everywhere({"09:30": 1})
    ib.history_refusals["TICK-NYSE"] = (162, "No market data permissions for NYSE IND")
    api.get("/api/internals")
    ib.history_refusals.clear()
    clock.advance(20)

    assert api.get("/api/internals").json()["notice"] is None


def test_no_data_is_not_a_missing_subscription(api, ib):
    ib.history_refusals["TICK-NYSE"] = (
        162,
        "Historical Market Data Service error message:HMDS query returned no data: TICK-NYSE",
    )

    assert api.get("/api/internals").json()["notice"] is None


def test_a_history_ib_doesnt_answer_is_told_and_asked_again_every_3_minutes_at_most(
    api, ib, clock, quick_answers, caplog
):
    ib.index_bars = everywhere({"09:30": 1}, day="2026-10-20")
    ib.unanswered_history.add("TRIN-NASD")
    past = "/api/internals?session=2026-10-20"

    response = api.get(past)

    assert response.status_code == 200
    assert response.json()["notice"] == "history"
    assert response.json()["minutes"][0]["NASDAQ"] == NOTHING | {"tick": 1}
    assert [w for w in warnings(caplog) if "TRIN-NASD" in w]

    # However many ask meanwhile
    ib.unanswered_history.clear()
    clock.advance(179)
    assert api.get(past).json()["notice"] == api.get(past).json()["notice"] == "history"
    assert sorted(asked(ib)) == ALL

    clock.advance(1)
    answer = api.get(past).json()
    assert (answer["notice"], answer["minutes"][0]["NASDAQ"]["trin"]) == (None, 1)
    # It alone
    assert asked(ib)[4:] == ["TRIN-NASD"]


def test_an_error_after_the_close_keeps_what_there_was_and_asks_again(api, ib, clock):
    ib.index_bars = everywhere({"13:59": 1})
    api.get("/api/internals")
    clock.at = datetime(2026, 10, 22, 16, 5, tzinfo=ET)
    ib.index_bars = everywhere({"13:59": 1, "15:59": 2})
    ib.history_refusals["TICK-NYSE"] = (162, "HMDS connection error")

    failed = api.get("/api/internals").json()
    ib.history_refusals.clear()
    clock.advance(180)
    again = api.get("/api/internals").json()

    assert [m["NYSE"]["tick"] for m in failed["minutes"]] == [1, None]
    assert [m["NYSE"]["tick"] for m in again["minutes"]] == [1, 2]
    assert (failed["notice"], again["notice"]) == ("history", None)


async def test_a_failed_history_is_the_notice_of_its_session_alone_until_its_asked_again(
    internals, ib, heard, clock
):
    ib.index_bars = everywhere({"13:59": 1})
    ib.history_refusals["TRIN-NYSE"] = (162, "Historical data request pacing violation")
    await watching(internals, ib, heard.append)
    assert (await internals.session())["notice"] == "history"
    ib.tick("TRIN-NYSE", last=0.8)
    await until(lambda: heard)
    # Its live value doesn't bring the minutes before
    assert heard[-1]["notice"] == "history"
    ib.history_refusals.clear()
    other = await internals.session(datetime(2026, 10, 21).date())
    assert other["notice"] is None

    clock.advance(180)
    answer = await internals.session()
    assert (answer["notice"], answer["minutes"][0]["NYSE"]["trin"]) == (None, 1)
    ib.tick("TRIN-NYSE", last=0.9)
    await until(lambda: heard[-1]["notice"] is None)


async def test_a_failed_history_is_asked_again_at_once_when_ib_is_back(
    internals, subscriptions, ib
):
    ib.index_bars = everywhere({"13:59": 1})
    ib.history_refusals["TRIN-NYSE"] = (162, "HMDS connection error")
    await internals.session()
    ib.history_refusals.clear()

    ib.drop()
    internals.interrupt()
    ib.connected = True
    await subscriptions.resubscribe()

    answer = await internals.session()
    assert (answer["notice"], answer["minutes"][0]["NYSE"]["trin"]) == (None, 1)


def test_an_index_ib_doesnt_know_is_left_out(api, ib, caplog):
    ib.index_bars = everywhere({"09:30": 1})
    ib.unknown_symbols.add("TICK-NASD")

    answer = api.get("/api/internals").json()

    assert answer["minutes"][0]["NASDAQ"] == NOTHING | {"trin": 1}
    assert [w for w in warnings(caplog) if "TICK-NASD" in w]


def test_with_ib_down_what_is_held_is_served_with_the_notice(api, ib, ports):
    ib.index_bars = everywhere({"13:59": 1})
    api.get("/api/internals")
    for port in list(ports.sockets):
        ports.stop(port)
    api.portal.call(ib.drop)

    answer = api.get("/api/internals").json()

    assert answer["notice"] == "disconnected"
    assert times(answer) == [at("13:59")]
    # Of another session, nothing is held
    other = api.get("/api/internals?session=2026-10-20").json()
    assert (other["notice"], other["minutes"]) == ("disconnected", [])


def test_a_past_session_held_whole_needs_no_ib(api, ib, ports):
    ib.index_bars = everywhere({"09:30": 1}, day="2026-10-20")
    api.get("/api/internals?session=2026-10-20")
    for port in list(ports.sockets):
        ports.stop(port)
    api.portal.call(ib.drop)

    assert api.get("/api/internals?session=2026-10-20").json()["notice"] is None


# Live


@pytest.fixture
def heard():
    return []


def progress(heard) -> list[dict]:
    return [m for m in heard if not m["closed"]]


def ended(heard) -> list[dict]:
    return [m for m in heard if m["closed"]]


LINES = ["+TICK-NYSE", "+TRIN-NYSE", "+TICK-NASD", "+TRIN-NASD"]


async def watching(internals, ib, listener):
    """listener watches, with the four lines open."""
    internals.watch(listener)
    await until(lambda: len(ib.market_data) == 4)


async def test_the_first_to_watch_opens_the_lines_and_the_last_closes_them(internals, ib, heard):
    other = []
    await watching(internals, ib, heard.append)
    internals.watch(other.append)
    await asyncio.sleep(0.05)
    assert sorted(ib.market_data_log) == sorted(LINES)

    internals.unwatch(heard.append)
    assert len(ib.market_data) == 4

    internals.unwatch(other.append)
    assert ib.market_data == {}


async def test_the_minute_in_progress_has_the_shape_of_the_historys(internals, ib, heard):
    await watching(internals, ib, heard.append)

    ib.tick("TICK-NYSE", last=-147.0)
    ib.tick("TRIN-NYSE", last=0.83)
    ib.tick("TICK-NASD", last=-296.0)
    ib.tick("TRIN-NASD", last=0.53)
    await until(lambda: heard)

    assert heard == [
        {
            "type": "internals",
            "minute": {
                "time": at("14:00"),
                "NYSE": NOTHING | {"tick": -147, "trin": 0.83},
                "NASDAQ": NOTHING | {"tick": -296, "trin": 0.53},
            },
            "closed": False,
            "recorded_from": None,
            "notice": None,
        }
    ]


async def test_no_more_than_one_message_a_second(internals, ib, heard, clock):
    await watching(internals, ib, heard.append)
    sent = []

    for tenth in range(700):
        # 70 s of ticks, ten a second, through the end of a minute
        ib.tick("TICK-NYSE", last=float(tenth))
        before = len(heard)
        await internals.look()
        sent += [clock.at] * (len(heard) - before)
        clock.advance(0.1)

    gaps = [(b - a).total_seconds() for a, b in zip(sent, sent[1:])]
    assert len(sent) > 60 and min(gaps) >= 0.999
    assert len(ended(heard)) == 1


async def test_a_minute_that_ends_is_sent_once_with_its_last_value(internals, ib, heard, clock):
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=100.0)
    await until(lambda: heard)
    clock.at = clock.at.replace(second=59, microsecond=500000)
    ib.tick("TICK-NYSE", last=250.0)
    await asyncio.sleep(0.03)
    assert len(heard) == 1

    clock.at = clock.at.replace(minute=1, second=0, microsecond=0)
    # A tick of the next minute, before anybody looked at the clock
    ib.tick("TICK-NYSE", last=-900.0)
    await until(lambda: ended(heard))
    clock.advance(1)
    await until(lambda: len(progress(heard)) == 2)
    await asyncio.sleep(0.03)

    [end] = ended(heard)
    assert (end["minute"]["time"], end["minute"]["NYSE"]["tick"]) == (at("14:00"), 250)
    last = heard[-1]["minute"]
    assert (last["time"], last["NYSE"]["tick"]) == (at("14:01"), -900)


async def test_a_value_that_doesnt_change_goes_on_into_the_next_minute(internals, ib, heard, clock):
    await watching(internals, ib, heard.append)
    ib.tick("TRIN-NYSE", last=0.83)
    await until(lambda: heard)

    # The market's others go on
    clock.advance(30)
    ib.tick("TICK-NYSE", last=-147.0)
    clock.advance(30)
    await until(lambda: ended(heard))
    clock.advance(1)
    await until(lambda: len(progress(heard)) == 2)

    assert heard[-1]["minute"] == {
        "time": at("14:01"),
        "NYSE": NOTHING | {"tick": -147, "trin": 0.83},
        "NASDAQ": NOTHING,
    }


async def test_nothing_is_sent_outside_the_session(internals, ib, heard, clock):
    clock.at = datetime(2026, 10, 22, 9, 29, 50, tzinfo=ET)
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=-2.0)
    await asyncio.sleep(0.03)
    clock.at = datetime(2026, 10, 22, 9, 30, 1, tzinfo=ET)
    await asyncio.sleep(0.03)
    # The pre-market's value is not the session's
    assert heard == []

    ib.tick("TICK-NYSE", last=412.0)
    await until(lambda: heard)
    assert heard[0]["minute"]["time"] == at("09:30")

    clock.at = datetime(2026, 10, 22, 15, 59, 30, tzinfo=ET)
    await until(lambda: ended(heard))
    ib.tick("TICK-NYSE", last=413.0)
    clock.advance(1)
    await until(lambda: len(progress(heard)) == 2)
    heard.clear()
    clock.at = datetime(2026, 10, 22, 16, 0, tzinfo=ET)
    ib.tick("TICK-NYSE", last=-2.0)
    await until(lambda: heard)
    clock.advance(30)
    await asyncio.sleep(0.03)

    [end] = heard
    assert (end["closed"], end["minute"]["time"]) == (True, at("15:59"))
    assert end["minute"]["NYSE"]["tick"] == 413


async def test_a_half_day_ends_early(internals, ib, heard, clock):
    clock.at = datetime(2026, 10, 23, 12, 59, 30, tzinfo=ET)
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: heard)

    clock.at = datetime(2026, 10, 23, 13, 0, tzinfo=ET)
    ib.tick("TICK-NYSE", last=6.0)
    await until(lambda: ended(heard))
    clock.advance(5)
    await asyncio.sleep(0.03)

    assert heard[-1]["closed"] and heard[-1]["minute"]["NYSE"]["tick"] == 5


async def test_with_ibs_hours_unknown_it_goes_by_the_fixed_ones_until_it_tells_them(
    internals, ib, heard, clock
):
    clock.at = datetime(2026, 10, 23, 13, 5, 30, tzinfo=ET)
    ib.contract_details_errors = 1
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: heard)
    assert heard[0]["minute"]["time"] == at("13:05", "2026-10-23")

    # Asked for again with the next minute: it closed at 13:00
    clock.at = datetime(2026, 10, 23, 13, 6, 0, tzinfo=ET)
    await until(lambda: ended(heard))
    await asyncio.sleep(0.03)
    heard.clear()
    for _ in range(3):
        clock.advance(30)
        ib.tick("TICK-NYSE", last=6.0)
        await asyncio.sleep(0.03)

    assert [m for m in heard if m["minute"]["time"] > at("13:06", "2026-10-23")] == []
    answer = await internals.session()
    assert (answer["close"], answer["minutes"]) == (at("13:00", "2026-10-23"), [])


async def test_nothing_is_sent_on_a_holiday(internals, ib, heard):
    ib.liquid_hours["SPY"] = "20261022:CLOSED;20261023:0930-20261023:1600"
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=5.0)
    await asyncio.sleep(0.05)

    assert heard == []


async def test_one_who_comes_later_is_sent_the_minute_too(internals, ib, heard, clock):
    other = []
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: heard)

    internals.watch(other.append)
    clock.advance(1)
    await until(lambda: other)

    assert other[0]["minute"]["NYSE"]["tick"] == 5


async def test_the_session_is_its_history_and_then_the_live_minutes(internals, ib, heard, clock):
    ib.index_bars = everywhere({"13:58": 1, "13:59": 2, "14:00": 3})
    await watching(internals, ib, heard.append)
    await internals.session()
    ib.tick("TICK-NYSE", last=10.0)
    await until(lambda: heard)
    clock.advance(60)
    await until(lambda: ended(heard))
    ib.tick("TICK-NYSE", last=20.0)
    ib.tick("TRIN-NYSE", last=0.5)

    answer = await internals.session()

    assert [(m["time"], m["NYSE"]["tick"], m["NYSE"]["trin"]) for m in answer["minutes"]] == [
        (at("13:58"), 1, 1),
        (at("13:59"), 2, 2),
        # The live value is later than the bar's, then in progress
        (at("14:00"), 10, 3),
        (at("14:01"), 20, 0.5),
    ]
    # The live minutes follow on the history: IB isn't asked again
    assert sorted(asked(ib)) == ALL


async def test_a_minute_in_progress_has_the_historys_until_its_first_tick(
    internals, ib, heard, clock
):
    ib.index_bars = everywhere({"14:00": 3})
    await internals.session()
    await watching(internals, ib, heard.append)
    clock.advance(1)
    ib.tick("TICK-NYSE", last=10.0)
    await until(lambda: heard and heard[-1]["minute"]["NYSE"]["tick"] == 10)

    assert heard[-1]["minute"]["NYSE"]["trin"] == 3


async def test_the_minutes_missed_with_nobody_watching_are_asked_of_ib(
    internals, ib, heard, clock
):
    ib.index_bars = everywhere({"13:59": 1})
    await watching(internals, ib, heard.append)
    await internals.session()
    ib.tick("TICK-NYSE", last=10.0)
    await until(lambda: heard)
    internals.unwatch(heard.append)
    clock.advance(300)
    ib.index_bars = everywhere({"13:59": 1, "14:00": 12, "14:01": 13, "14:04": 14})
    await watching(internals, ib, heard.append)

    answer = await internals.session()

    # The live 14:00 was cut short: its bar is the whole minute's
    assert [m["NYSE"]["tick"] for m in answer["minutes"]] == [1, 12, 13, 14]
    assert len(asked(ib)) == 8


async def test_a_line_ib_refuses_is_the_notice_until_it_brings_a_value(
    internals, ib, heard, clock
):
    ib.market_data_refusals["TICK-NYSE"] = (
        10168,
        "Requested market data is not subscribed. Delayed market data is not enabled.",
    )
    await watching(internals, ib, heard.append)
    await until(lambda: heard)
    assert heard[0]["notice"] == "subscription"
    assert heard[0]["minute"] == {"time": at("14:00"), "NYSE": NOTHING, "NASDAQ": NOTHING}
    assert (await internals.session())["notice"] == "subscription"

    clock.advance(1)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: len(heard) == 2)
    assert heard[1]["notice"] is None


async def test_a_line_refused_for_another_session_is_asked_for_again_until_its_gone(
    internals, ib, heard, clock, caplog
):
    ib.market_data_refusals["TICK-NYSE"] = (
        10197,
        "No market data during competing live session",
    )
    await watching(internals, ib, heard.append)
    await until(lambda: heard)
    assert heard[0]["notice"] == "other_session"

    clock.advance(61)
    await until(lambda: ib.market_data_log.count("+TICK-NYSE") == 2)
    assert len([w for w in warnings(caplog) if "TICK-NYSE" in w]) == 1

    ib.market_data_refusals.clear()
    clock.advance(61)
    await until(lambda: ib.market_data_log.count("+TICK-NYSE") == 3)
    # One line at a time, and the others' left alone
    assert ib.market_data_log.count("-TICK-NYSE") == 2
    assert ib.market_data_log.count("+TRIN-NYSE") == 1
    ib.tick("TICK-NYSE", last=5.0)
    clock.advance(1)
    await until(lambda: progress(heard)[-1]["minute"]["NYSE"]["tick"] == 5)
    assert heard[-1]["notice"] is None


async def test_a_market_that_goes_quiet_with_ib_up_has_no_value_rather_than_its_last(
    internals, ib, heard, clock
):
    await watching(internals, ib, heard.append)
    clock.at = datetime(2026, 10, 22, 14, 0, 40, tzinfo=ET)
    for symbol, last in (("TICK-NYSE", 100.0), ("TRIN-NYSE", 0.8), ("TICK-NASD", 300.0)):
        ib.tick(symbol, last=last)
    await until(lambda: heard)

    clock.at = datetime(2026, 10, 22, 14, 1, 0, tzinfo=ET)
    await until(lambda: ended(heard))
    # The NASDAQ's go on; the last of the NYSE's is under a minute old
    clock.at = datetime(2026, 10, 22, 14, 1, 30, tzinfo=ET)
    ib.tick("TICK-NASD", last=310.0)
    await until(lambda: progress(heard)[-1]["minute"]["NASDAQ"]["tick"] == 310)
    assert progress(heard)[-1]["minute"]["NYSE"] == NOTHING | {"tick": 100, "trin": 0.8}

    clock.at = datetime(2026, 10, 22, 14, 1, 41, tzinfo=ET)
    await until(lambda: progress(heard)[-1]["minute"]["NYSE"] == NOTHING)
    assert heard[-1]["minute"]["NASDAQ"]["tick"] == 310

    clock.at = datetime(2026, 10, 22, 14, 2, 0, tzinfo=ET)
    await until(lambda: len(ended(heard)) == 2)
    assert [m["minute"]["NYSE"]["tick"] for m in ended(heard)] == [100, None]
    assert [m["NYSE"]["tick"] for m in (await internals.session())["minutes"]] == [100, None, None]

    # Both quiet: told too, and then it goes on from the first value that comes
    clock.at = datetime(2026, 10, 22, 14, 2, 35, tzinfo=ET)
    await until(lambda: progress(heard)[-1]["minute"]["NASDAQ"] == NOTHING)
    ib.tick("TICK-NYSE", last=-50.0)
    clock.advance(1)
    await until(lambda: progress(heard)[-1]["minute"]["NYSE"] == NOTHING | {"tick": -50})


async def test_the_minutes_the_feed_was_lost_with_ib_up_are_asked_of_ib(
    internals, ib, heard, clock
):
    ib.index_bars = everywhere({"13:59": 1})
    await watching(internals, ib, heard.append)
    await internals.session()

    async def streamed(value: float):
        await asyncio.sleep(0.03)
        for symbol in ALL:
            ib.tick(symbol, last=value)
        clock.advance(1)
        await until(lambda: heard and heard[-1]["minute"]["NYSE"]["tick"] == value)

    await streamed(10.0)
    assert heard[-1]["notice"] is None

    # TWS loses its data feed from 14:00:01 to 14:09
    clock.at = datetime(2026, 10, 22, 14, 5, 0, tzinfo=ET)
    await until(lambda: heard[-1]["notice"] == "history")
    clock.at = datetime(2026, 10, 22, 14, 9, 10, tzinfo=ET)
    await streamed(20.0)
    assert heard[-1]["notice"] == "history"
    ib.index_bars = everywhere({"13:59": 1, "14:00": 11, "14:04": 12, "14:08": 13})

    answer = await internals.session()

    assert [m["NYSE"]["tick"] for m in answer["minutes"]] == [1, 11, 12, 13, 20]
    assert answer["notice"] is None
    assert len(asked(ib)) == 8
    # And from there on it's followed
    await streamed(30.0)
    assert heard[-1]["notice"] is None
    clock.advance(20)
    await internals.session()
    assert len(asked(ib)) == 8


async def test_while_the_feed_is_lost_ib_is_asked_every_3_minutes_at_most(
    internals, ib, heard, clock
):
    ib.index_bars = everywhere({"13:59": 1})
    await watching(internals, ib, heard.append)
    await internals.session()
    for symbol in ALL:
        ib.tick(symbol, last=10.0)
    await until(lambda: heard)
    clock.at = datetime(2026, 10, 22, 14, 3, 0, tzinfo=ET)
    await until(lambda: heard[-1]["notice"] == "history")

    for _ in range(18):
        await asyncio.gather(internals.session(), internals.session())
        clock.advance(20)

    assert len(asked(ib)) == 4 + 2 * 4


async def test_a_trin_that_stays_as_it_was_is_one_until_half_an_hour_with_the_tick_going_on(
    internals, ib, heard, clock
):
    await watching(internals, ib, heard.append)
    ib.tick("TRIN-NASD", last=0.53)

    async def tick_goes_on(minutes: float):
        for value in range(int(minutes * 2)):
            clock.advance(30)
            ib.tick("TICK-NASD", last=float(value))
            await internals.look()

    ib.tick("TICK-NASD", last=1.0)
    await tick_goes_on(29.5)
    values = [m["minute"]["NASDAQ"]["trin"] for m in heard]
    assert len(values) > 29 and set(values) == {0.53}
    assert heard[-1]["notice"] is None

    await tick_goes_on(1.5)
    assert heard[-1]["minute"]["NASDAQ"]["trin"] is None
    assert heard[-1]["minute"]["NASDAQ"]["tick"] is not None
    # IB's bars are to replace what it only carried
    assert heard[-1]["notice"] == "history"
    ib.index_bars = everywhere({"14:00": 1, "14:20": 0.7})
    [late] = [m for m in (await internals.session())["minutes"] if m["time"] == at("14:20")]
    assert late["NASDAQ"]["trin"] == 0.7


async def test_a_tick_that_goes_quiet_alone_has_no_value_though_the_trin_goes_on(
    internals, ib, heard, clock
):
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=100.0)
    for value in (0.8, 0.81, 0.82):
        ib.tick("TRIN-NYSE", last=value)
        clock.advance(30)
        await internals.look()

    assert progress(heard)[-1]["minute"]["NYSE"] == NOTHING | {"trin": 0.82}


async def test_a_trin_alone_the_tick_refused_stays_too(internals, ib, heard, clock):
    ib.market_data_refusals["TICK-NASD"] = (354, "Requested market data is not subscribed.")
    await watching(internals, ib, heard.append)
    ib.tick("TRIN-NASD", last=0.53)
    for _ in range(10):
        clock.advance(60)
        await internals.look()

    assert heard[-1]["minute"]["NASDAQ"]["trin"] == 0.53


async def test_yesterday_is_asked_of_ib_again_once_its_live_minutes_are_gone(
    internals, ib, heard, clock
):
    ib.index_bars = everywhere({"13:59": 1})
    await watching(internals, ib, heard.append)
    await internals.session()
    clock.at = datetime(2026, 10, 22, 15, 59, 50, tzinfo=ET)
    ib.tick("TICK-NYSE", last=10.0)
    await until(lambda: heard)
    clock.at = datetime(2026, 10, 22, 16, 0, tzinfo=ET)
    await until(lambda: ended(heard) and ended(heard)[-1]["minute"]["time"] == at("15:59"))
    ib.index_bars = everywhere({"13:59": 1, "14:00": 11, "15:59": 12})

    # Left on overnight, with no cut
    clock.at = datetime(2026, 10, 23, 0, 5, tzinfo=ET)
    await asyncio.sleep(0.05)
    answer = await internals.session(datetime(2026, 10, 22).date())

    assert [m["NYSE"]["tick"] for m in answer["minutes"]] == [1, 11, 12]
    assert answer["notice"] is None


async def test_ib_down_is_the_notice_and_its_minutes_a_gap(internals, subscriptions, ib, heard, clock):
    await watching(internals, ib, heard.append)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: heard)
    clock.advance(1)

    ib.drop()
    internals.interrupt()
    await until(lambda: len(heard) == 2)
    assert (heard[1]["notice"], heard[1]["minute"]["NYSE"]["tick"]) == ("disconnected", 5)
    clock.at = clock.at.replace(minute=1, second=0)
    await until(lambda: ended(heard))
    clock.advance(1)
    await until(lambda: len(heard) == 4)
    assert heard[3]["minute"]["NYSE"]["tick"] is None

    ib.connected = True
    await subscriptions.resubscribe()
    clock.advance(1)
    ib.tick("TICK-NYSE", last=7.0)
    await until(lambda: len(heard) == 5)

    assert (heard[4]["notice"], heard[4]["minute"]["NYSE"]["tick"]) == (None, 7)
    # Each line once on each connection
    assert sorted(ib.market_data_log) == sorted(LINES * 2)


async def test_watching_with_ib_down_opens_the_lines_once_its_back(
    internals, subscriptions, ib, heard
):
    ib.drop()
    internals.interrupt()
    internals.watch(heard.append)
    await until(lambda: heard)
    assert heard[0]["notice"] == "disconnected"
    assert ib.market_data_log == []

    ib.connected = True
    await subscriptions.resubscribe()

    await until(lambda: len(ib.market_data) == 4)


async def test_an_index_ib_doesnt_place_is_tried_again(
    internals, ib, heard, clock, quick_answers
):
    ib.unanswered.add("TRIN-NASD")
    internals.watch(heard.append)
    await until(lambda: len(ib.market_data) == 3)
    ib.tick("TICK-NYSE", last=5.0)
    await until(lambda: heard)
    await asyncio.sleep(0.1)
    ib.unanswered.clear()
    assert len(ib.market_data) == 3

    clock.advance(61)

    await until(lambda: len(ib.market_data) == 4)


# The socket


def test_ws_streams_the_internals_while_the_client_watches(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "watch_internals"})
        api.portal.call(until, lambda: len(ib.market_data) == 4)
        api.portal.call(lambda: ib.tick("TICK-NYSE", last=5.0))

        message = ws.receive_json()
        assert (message["type"], message["closed"]) == ("internals", False)
        assert message["minute"]["NYSE"]["tick"] == 5

        ws.send_json({"type": "unwatch_internals"})
        api.portal.call(until, lambda: not ib.market_data)


def test_a_closed_socket_lets_go_of_the_lines(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json({"type": "watch_internals"})
        api.portal.call(until, lambda: len(ib.market_data) == 4)

    api.portal.call(until, lambda: not ib.market_data)


def test_with_nobody_watching_neither_tick_nor_trin_is_followed(api, ib):
    api.get("/api/internals")

    assert ib.market_data_log == []


async def test_no_data_history_backs_off_and_retries(internals, ib, clock):
    ib.history_refusals["TRIN-NYSE"] = (162, "HMDS query returned no data")
    def requests():
        return sum(r.contract.symbol == "TRIN-NYSE" for r in ib.historical_requests)

    await internals.session()
    assert requests() == 1
    clock.advance(180)
    await internals.session()
    assert requests() == 2
    clock.advance(180)
    await internals.session()
    assert requests() == 2
    clock.advance(180)
    ib.history_refusals.clear()
    await internals.session()
    assert requests() == 3
