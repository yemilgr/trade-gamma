"""The companion's journal (spec 57, ADR 0024): each recommendation recorded,
what the price did next, and whether the user found it useful."""

import sqlite3
import time
from datetime import datetime, timedelta

import pytest
from conftest import NOW, bar, make_trade
from ib_async import BarDataList, Option, Stock
from test_companion import BRIEFING, CROSS, TAKE_PARTIAL, FakeEngine, answer_with, wake

from src.protective import underlying_stop_order

# At 14:00 ET, SPY at 599.9
OPEN_LONG = {**TAKE_PARTIAL, "action": "Open Long", "entry": 600.0, "stop": 599.0, "target": 601.0, "rule": "E1"}
OPEN_SHORT = {**OPEN_LONG, "action": "Open Short", "stop": 601.0, "target": 599.0}


@pytest.fixture
def app(serve, ports, clock):
    """A client of an app connected to IB, and its engine."""
    clients = []

    def app(*answers, **config):
        engine = FakeEngine(*answers)
        client = serve(ports.listen(), engine=engine, **config)
        client.__enter__()
        clients.append(client)
        for _ in range(200):
            if client.get("/api/account").status_code == 200:
                return client, engine
            time.sleep(0.01)
        raise AssertionError("not connected")

    yield app
    for client in clients:
        client.__exit__(None, None, None)


def minutes(*ohlc, start: datetime = NOW) -> list:
    """1-minute bars from start, each (high, low, close)."""
    return [
        bar((start + timedelta(minutes=i)).isoformat(), close, high, low, close, volume=100)
        for i, (high, low, close) in enumerate(ohlc)
    ]


def flat(count: int, price: float = 600.0) -> list[tuple]:
    return [(price + 0.2, price - 0.2, price)] * count


def analyze(client, briefing=BRIEFING) -> list[dict]:
    response = client.post("/api/companion/analyze", json=briefing)
    assert response.status_code == 200, response.text
    return response.json()["recommendations"]


def journal(client) -> list[dict]:
    response = client.get("/api/companion/journal")
    assert response.status_code == 200, response.text
    return response.json()


def settled(client, expected) -> dict:
    """The newest row once expected says its outcome is in: it is worked out
    after the journal is asked for."""
    for _ in range(200):
        row = journal(client)[0]
        if expected(row):
            return row
        time.sleep(0.01)
    raise AssertionError(f"not worked out: {row}")


def test_each_recommendation_is_recorded_with_what_woke_it_and_the_model(app):
    client, _ = app(answer_with(OPEN_LONG, TAKE_PARTIAL))
    ids = [one["id"] for one in analyze(client, {**BRIEFING, "woken_by": "the user asked (Analyze now)"})]

    rows = journal(client)
    assert [row["id"] for row in rows] == ids[::-1]
    assert rows[1] == {
        **OPEN_LONG,
        "id": ids[0],
        "time": int(NOW.timestamp() * 1000),
        "symbol": "SPY",
        "price": 599.9,
        "woken_by": "the user asked (Analyze now)",
        "model": "fake-model",
        "call_id": rows[0]["call_id"],
        "stale": False,
        "account_only": False,
        "price_15": None,
        "price_60": None,
        "first_touch": None,
        "useful": None,
        "held_stop": None,
        "held_target": None,
        "held_option": None,
        "management_15": None,
        "management_60": None,
        "management_atr": None,
        "times": 1,
        "last_time": None,
    }


def test_an_execution_that_woke_it_is_recorded_without_its_quantity_or_price(app):
    client, _ = app()
    fill = {"key": "fill:1:137", "text": "an execution: BUY 137 SPY at 598.11", "age": 0}
    wake(client, fill, CROSS)

    [row] = journal(client)
    assert row["woken_by"] == f"an execution; {CROSS['text']}"
    assert row["id"] is not None


def test_what_draws_no_card_is_not_recorded(app):
    client, _ = app(answer_with({**TAKE_PARTIAL, "action": "Wait"}))
    wake(client, CROSS)
    assert journal(client) == []


def test_a_ticker_on_no_chart_is_recorded_as_judged_from_the_account(app, ib):
    from ib_async import BarDataList, Option, Stock

    ib.set_holding(Stock("SPY", "SMART", "USD", conId=756733), 100, market_price=599.9, average_cost=598.0)
    client, _ = app()
    wake(client, CROSS, briefing={"symbol": "SPY", "price": None})
    [row] = journal(client)
    assert (row["account_only"], row["price"]) == (True, 599.9)


def test_only_the_days_are_listed_and_they_are_there_after_a_restart(app, clock):
    client, _ = app()
    analyze(client)
    again, _ = app()
    assert len(journal(again)) == 1
    clock.advance(24 * 3600)
    assert journal(again) == []


def test_a_card_is_marked_useful_or_not_and_unmarked(app):
    client, _ = app()
    [recorded] = analyze(client)
    url = f"/api/companion/journal/{recorded['id']}"
    for useful in (True, False, None):
        assert client.put(url, json={"useful": useful}).status_code == 204
        assert journal(client)[0]["useful"] is useful
    assert client.put("/api/companion/journal/999", json={"useful": True}).status_code == 404


def test_the_price_15_and_60_minutes_later_is_noted_once_there(app, ib, clock):
    # 14:00 to 14:59; the minute at 14:15 closes at 600.5, the one at 15:00 at 602
    bars = flat(61)
    bars[15] = (600.7, 599.8, 600.5)
    bars[60] = (602.2, 599.8, 602.0)
    ib.session_bars = minutes(*bars[:18])
    client, _ = app()
    analyze(client)

    clock.advance(17 * 60)
    row = settled(client, lambda row: row["price_15"] is not None)
    assert (row["price_15"], row["price_60"]) == (600.5, None)

    ib.session_bars = minutes(*bars, *flat(1))
    clock.advance(60 * 60)
    row = settled(client, lambda row: row["price_60"] is not None)
    assert (row["price_15"], row["price_60"]) == (600.5, 602.0)


@pytest.mark.parametrize(
    ("recommendation", "third", "touched"),
    [
        (OPEN_LONG, (601.3, 599.8, 601.0), "target"),
        (OPEN_LONG, (600.1, 598.7, 599.0), "stop"),
        (OPEN_LONG, (601.3, 598.7, 600.0), "both"),
        (OPEN_SHORT, (600.1, 598.7, 599.0), "target"),
        (OPEN_SHORT, (601.3, 599.8, 601.0), "stop"),
    ],
)
def test_which_of_stop_and_target_was_touched_first(app, ib, clock, recommendation, third, touched):
    # What is touched afterwards doesn't count
    ib.session_bars = minutes(*flat(2), third, (605, 595, 600), *flat(14))
    client, _ = app(answer_with(recommendation))
    analyze(client)

    clock.advance(17 * 60)
    assert settled(client, lambda row: row["first_touch"] is not None)["first_touch"] == touched


def test_neither_is_said_once_the_session_is_over(app, ib, clock):
    ib.session_bars = minutes(*flat(120))
    client, _ = app(answer_with(OPEN_LONG))
    analyze(client)

    clock.advance(30 * 60)
    row = settled(client, lambda row: row["price_15"] is not None)
    assert row["first_touch"] is None
    clock.advance(100 * 60)  # 16:10
    assert settled(client, lambda row: row["first_touch"] is not None)["first_touch"] == "neither"


def test_prices_that_are_not_the_tickers_are_not_followed(app, ib, clock):
    # An option's premium
    premium = {**OPEN_LONG, "entry": 3.5, "stop": 2.0, "target": 5.0}
    ib.session_bars = minutes(*flat(120))
    client, _ = app(answer_with(premium))
    analyze(client)

    clock.advance(130 * 60)
    row = settled(client, lambda row: row["price_60"] is not None)
    assert row["first_touch"] is None


def test_what_ib_fails_to_give_is_asked_for_again(app, ib, clock):
    ib.history_error = ConnectionError("IB didn't answer")
    client, _ = app(answer_with(OPEN_LONG))
    analyze(client)
    clock.advance(17 * 60)
    assert journal(client)[0]["price_15"] is None

    ib.history_error = None
    ib.session_bars = minutes(*flat(18))
    clock.advance(6 * 60)
    assert settled(client, lambda row: row["price_15"] is not None)["price_15"] == 600.0


def test_a_journal_that_cant_be_written_doesnt_lose_the_answer(app, monkeypatch):
    from src.store import Store

    async def fail(self, rows):
        raise sqlite3.OperationalError("disk is full")

    monkeypatch.setattr(Store, "record_recommendations", fail)
    client, _ = app()
    [recorded] = analyze(client)
    assert (recorded["action"], recorded["id"]) == ("Take partial", None)


def test_a_half_day_is_over_at_its_early_close(app, ib, clock):
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1300"
    clock.advance(-90 * 60)  # 12:30
    ib.session_bars = minutes(*flat(30), start=NOW - timedelta(minutes=90))
    client, _ = app(answer_with(OPEN_LONG))
    analyze(client)

    clock.advance(65 * 60)  # 13:35
    row = settled(client, lambda row: row["first_touch"] is not None)
    # An hour later the market had closed
    assert (row["first_touch"], row["price_15"], row["price_60"]) == ("neither", 600.0, None)


def test_a_price_that_is_a_holdings_average_is_shown_but_not_recorded(app, ib):
    ib.set_holding(Stock("SPY", "SMART", "USD", conId=756733), 100, market_price=599.9, average_cost=598.3721)
    break_even = {**TAKE_PARTIAL, "action": "Move stop", "stop": 598.37, "rule": "S2"}
    client, _ = app(answer_with(break_even))

    [shown] = analyze(client)
    [row] = journal(client)
    assert (shown["stop"], row["stop"], row["target"]) == (598.37, None, 600.5)


def test_an_invalidation_at_a_holdings_average_is_shown_but_not_recorded(app, ib):
    ib.set_holding(Stock("SPY", "SMART", "USD", conId=756733), 100, market_price=599.9, average_cost=598.3721)
    at_average = {"level": 598.37, "side": "below", "label": "5m close below 598.37"}
    client, _ = app(answer_with({**TAKE_PARTIAL, "invalidation": at_average}))

    [shown] = analyze(client)
    [row] = journal(client)
    assert (shown["invalidation"], row["invalidation"]) == (at_average, None)


@pytest.mark.parametrize(("stored", "read"), [("5m close below 599", "5m close below 599"), ("", None)])
def test_a_row_from_before_the_invalidation_was_data_still_reads(app, db_path, stored, read):
    client, _ = app()
    analyze(client)
    with sqlite3.connect(db_path) as db:
        db.execute("UPDATE recommendation SET invalidation = ?", (stored,))
    assert journal(client)[0]["invalidation"] == read


# The management measured (spec 70): 100 SPY shares at 598, the price 599.9,
# a stop 1 under it and a take profit 2 over it, so R is 1
SPY = Stock("SPY", "SMART", "USD", conId=756733)
CLOSE = {**TAKE_PARTIAL, "action": "Close", "target": None, "rule": "S3"}
STOPPED = (600.0, 598.7, 599.0)


def holding(ib, stop: float | None = 598.9, take: float | None = 601.9, quantity: int = 100):
    """SPY shares held, long or short, with their stop and take profit."""
    ib.set_holding(SPY, quantity, market_price=599.9, average_cost=598.0)
    side = "SELL" if quantity > 0 else "BUY"
    orders = []
    if stop is not None:
        orders.append(make_trade(SPY, side, abs(quantity), "STP", stop=stop, perm_id=1))
    if take is not None:
        orders.append(make_trade(SPY, side, abs(quantity), "LMT", limit=take, perm_id=2))
    ib.open_orders = orders


def managed(app, ib, clock, recommendation, bars, *, wait: int = 62) -> dict:
    """The journal's row of recommendation, made at 14:00, once the candles
    of the next wait minutes are in."""
    ib.session_bars = minutes(*bars)
    client, _ = app(answer_with(recommendation))
    analyze(client)
    clock.advance(wait * 60)
    return settled(client, lambda row: row["price_15"] is not None)


def measured(row: dict) -> tuple:
    return row["management_15"], row["management_60"], row["management_atr"]


def test_closing_saves_what_keeping_the_holding_would_have_lost(app, ib, clock):
    holding(ib)
    row = managed(app, ib, clock, CLOSE, [*flat(2), STOPPED, *flat(62, 603.0)])
    assert (row["held_stop"], row["held_target"]) == (598.9, 601.9)
    assert measured(row) == (1.0, 1.0, False)


@pytest.mark.parametrize(
    ("bars", "saved"),
    [
        # The take profit, 2 over the price, is touched first: closing cost 2R
        ([*flat(2), (602.0, 599.8, 601.9), STOPPED, *flat(60)], (-2.0, -2.0)),
        # Both in one candle: the stop
        ([*flat(2), (602.0, 598.7, 600.0), *flat(61)], (1.0, 1.0)),
        # Neither: the price at the end of the 15 and of the 60 minutes
        ([*flat(14), (599.6, 599.3, 599.4), *flat(44), (601.0, 599.8, 600.9), *flat(3, 605.0)], (0.5, -1.0)),
    ],
)
def test_keeping_it_is_followed_to_what_it_touches_first_or_to_the_price_at_the_end(app, ib, clock, bars, saved):
    holding(ib)
    row = managed(app, ib, clock, CLOSE, bars)
    assert measured(row) == (*saved, False)


def test_taking_a_partial_is_measured_on_half(app, ib, clock):
    holding(ib)
    row = managed(app, ib, clock, TAKE_PARTIAL, [*flat(2), STOPPED, *flat(60)])
    assert measured(row) == (0.5, 0.5, False)


def test_a_short_is_saved_by_closing_when_the_price_rises(app, ib, clock):
    holding(ib, stop=600.9, take=597.9, quantity=-100)
    row = managed(app, ib, clock, CLOSE, [*flat(2), (601.0, 599.8, 600.9), *flat(60)])
    assert measured(row) == (1.0, 1.0, False)


@pytest.mark.parametrize(
    ("new_stop", "bars", "saved"),
    [
        # Raised to 599.5: it is left there, the old one still in at 599.2 at the end
        (599.5, [*flat(2), (600.0, 599.4, 599.5), (600.0, 599.0, 599.2), *flat(59, 599.2)], 0.3),
        # ... or it cost what the price did after it was touched
        (599.5, [*flat(2), (600.0, 599.4, 599.5), *flat(60, 601.4)], -1.9),
        # Both carried to the take profit: no difference
        (599.5, [*flat(2), (602.0, 599.8, 601.9), *flat(60)], 0.0),
    ],
)
def test_moving_the_stop_is_the_new_one_against_the_old(app, ib, clock, new_stop, bars, saved):
    holding(ib)
    move = {**TAKE_PARTIAL, "action": "Move stop", "stop": new_stop, "target": None, "rule": "S2"}
    row = managed(app, ib, clock, move, bars)
    assert measured(row) == (saved, saved, False)


def option_held(ib, right: str = "C", underlying: float | None = 598.9):
    """4 SPY options held, with a stop on the underlying or one on the premium."""
    option = Option("SPY", "20261106", 600, right, "SMART", "100", "USD", conId=600601)
    ib.set_holding(option, 4, market_price=3.5, average_cost=300.0)
    if underlying is None:
        stop = make_trade(option, "SELL", 4, "STP", stop=2.0, perm_id=1)
    else:
        stop = make_trade(option, perm_id=1)
        stop.order = underlying_stop_order("SELL", 4, underlying, SPY, above=right == "P")
        stop.order.permId = 1
    ib.open_orders = [stop]


# The playbook's S4: options are closed by 15:30, shares by 15:55
@pytest.mark.parametrize(
    ("held", "option", "saved"),
    [
        # From 15:30 the price falls, which no longer counts for the option
        (option_held, True, (-0.1, -0.5, False)),
        # ... and does for the shares, stopped there
        (holding, False, (-0.1, 1.0, False)),
    ],
)
def test_keeping_stops_at_s4s_hour_of_what_is_held(app, ib, clock, held, option, saved):
    held(ib)
    clock.advance(70 * 60)  # 15:10
    start = NOW + timedelta(minutes=70)
    ib.session_bars = minutes(*flat(19), (600.4, 599.9, 600.4), *flat(45, 590.0), start=start)
    client, _ = app(answer_with(CLOSE))
    analyze(client)
    clock.advance(62 * 60)
    row = settled(client, lambda row: row["management_60"] is not None)
    assert (row["held_option"], measured(row)) == (option, saved)


def daily_candles(ib, count: int = 20):
    """IB's daily candles of the days before today, each with a range of 4."""
    days = [NOW.date() - timedelta(days=i) for i in range(count, 0, -1)]
    candles = [bar(f"{day}T13:30:00+00:00", 600.0, 602.0, 598.0, 600.0, volume=100) for day in days]
    ask = ib.reqHistoricalDataAsync

    async def asked(contract, *args, **kwargs):
        if kwargs.get("barSizeSetting") == "1 day":
            return BarDataList(candles)
        return await ask(contract, *args, **kwargs)

    ib.reqHistoricalDataAsync = asked


def test_with_no_stop_the_measure_is_in_atr(app, ib, clock):
    holding(ib, stop=None)
    daily_candles(ib)
    row = managed(app, ib, clock, CLOSE, [*flat(30), *flat(32, 597.9)])
    assert (row["held_stop"], row["held_target"]) == (None, 601.9)
    assert measured(row) == (-0.025, 0.5, True)


MOVE = {**TAKE_PARTIAL, "action": "Move stop", "stop": 599.5, "target": None, "rule": "S2"}


# 598 is the average price
@pytest.mark.parametrize(
    ("stop", "take", "recommendation"),
    [(598.0, 601.9, CLOSE), (598.0, 601.9, TAKE_PARTIAL), (598.0, 601.9, MOVE), (598.9, 598.0, CLOSE)],
)
def test_an_exit_at_the_average_price_leaves_the_action_unmeasured(app, ib, clock, db_path, stop, take, recommendation):
    # It isn't recorded (ADR 0024), so keeping it can't be followed; nor is it
    # the same as having none
    holding(ib, stop=stop, take=take)
    daily_candles(ib)
    row = managed(app, ib, clock, recommendation, flat(62))
    assert measured(row) == (None, None, None)
    assert 598.0 not in (row["held_stop"], row["held_target"])
    assert "held_at_average" not in row
    with sqlite3.connect(db_path) as db:
        # Only that there was one
        assert db.execute("SELECT held_at_average FROM recommendation").fetchall() == [(1,)]


def test_with_no_stop_and_too_few_days_for_the_atr_nothing_is_measured(app, ib, clock):
    holding(ib, stop=None)
    daily_candles(ib, count=14)
    row = managed(app, ib, clock, CLOSE, flat(62))
    assert measured(row) == (None, None, None)


@pytest.mark.parametrize(
    ("right", "underlying", "bars", "saved", "in_atr"),
    [
        # A call with an underlying stop, 1 under the price: measured on the ticker
        ("C", 598.9, [*flat(2), STOPPED, *flat(59)], 1.0, False),
        # A put with one over it
        ("P", 600.9, [*flat(2), (601.0, 599.8, 600.9), *flat(59)], 1.0, False),
        # A call with a stop on its premium: in the ticker's ATR
        ("C", None, [*flat(2), *flat(60, 597.9)], 0.5, True),
    ],
)
def test_an_options_holding_is_measured_on_its_underlying(app, ib, clock, right, underlying, bars, saved, in_atr):
    option_held(ib, right, underlying)
    daily_candles(ib)
    row = managed(app, ib, clock, CLOSE, bars)
    assert measured(row)[1:] == (saved, in_atr)


def test_an_entry_and_a_holding_not_known_are_not_measured(app, ib, clock):
    row = managed(app, ib, clock, CLOSE, flat(62))
    assert measured(row) == (None, None, None)


def test_the_management_waits_for_the_60_minutes(app, ib, clock):
    holding(ib)
    ib.session_bars = minutes(*flat(18))
    client, _ = app(answer_with(CLOSE))
    analyze(client)
    clock.advance(17 * 60)
    row = settled(client, lambda row: row["price_15"] is not None)
    assert measured(row) == (None, None, None)

    ib.session_bars = minutes(*flat(62))
    clock.advance(50 * 60)
    row = settled(client, lambda row: row["management_60"] is not None)
    assert measured(row) == (-0.1, -0.1, False)


def test_a_journal_from_before_gets_the_new_columns(app, db_path):
    db_path.parent.mkdir(parents=True)
    with sqlite3.connect(db_path) as db:
        db.execute(
            "CREATE TABLE recommendation (id INTEGER PRIMARY KEY, session_date TEXT NOT NULL, time INTEGER NOT NULL,"
            " symbol TEXT NOT NULL, price REAL, action TEXT NOT NULL, entry REAL, stop REAL, target REAL,"
            " invalidation TEXT NOT NULL, rule TEXT NOT NULL, confidence TEXT NOT NULL, why TEXT NOT NULL,"
            " woken_by TEXT NOT NULL, model TEXT NOT NULL, stale INTEGER NOT NULL, account_only INTEGER NOT NULL,"
            " price_15 REAL, price_60 REAL, first_touch TEXT, useful INTEGER, settled INTEGER NOT NULL DEFAULT 0)"
        )
    client, _ = app()
    [recorded] = analyze(client)
    assert journal(client)[0]["id"] == recorded["id"] is not None


def test_a_repeat_of_a_row_from_before_the_invalidation_was_data_reads(app, db_path):
    client, _ = app()
    [first] = analyze(client)
    with sqlite3.connect(db_path) as db:
        db.execute("UPDATE recommendation SET invalidation = '5m close below 599'")
    [again] = analyze(client)
    assert (again["id"], again["times"], again["invalidation"]) == (first["id"], 2, "5m close below 599")
