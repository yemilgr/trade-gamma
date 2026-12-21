"""The companion's journal (spec 57, ADR 0024): each recommendation recorded,
what the price did next, and whether the user found it useful."""

import time
from datetime import datetime, timedelta

import pytest
from conftest import NOW, bar
from test_companion import BRIEFING, CROSS, TAKE_PARTIAL, FakeEngine, answer_with, wake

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
    from ib_async import Stock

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
    import sqlite3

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
    from ib_async import Stock

    ib.set_holding(Stock("SPY", "SMART", "USD", conId=756733), 100, market_price=599.9, average_cost=598.3721)
    break_even = {**TAKE_PARTIAL, "action": "Move stop", "stop": 598.37, "rule": "S2"}
    client, _ = app(answer_with(break_even))

    [shown] = analyze(client)
    [row] = journal(client)
    assert (shown["stop"], row["stop"], row["target"]) == (598.37, None, 600.5)
