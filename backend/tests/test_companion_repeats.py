"""The companion doesn't repeat itself (spec 70, ticket 02): it is told what it
said and what was done since, and a recommendation that repeats one folds into
it."""

import json
import time
from datetime import timedelta

from conftest import NOW, make_fill, make_trade
from ib_async import Option, Stock

from test_companion import BRIEFING, CALL, QQQ, SPY, TAKE_PARTIAL, answer_with, sent
from test_companion_journal import app, journal  # noqa: F401  (fixture)

CLOSE = {**TAKE_PARTIAL, "action": "Close", "target": None, "rule": "S3", "why": "Lost the VWAP."}
OPEN_LONG = {**TAKE_PARTIAL, "action": "Open Long", "entry": 600.0, "stop": 599.0, "target": 601.0, "rule": "E1"}
FIRST = int(NOW.timestamp() * 1000)


def ask(client, clock=None, seconds: float = 0, briefing=BRIEFING) -> list[dict]:
    """Analyze now, seconds later."""
    if clock:
        clock.advance(seconds)
    response = client.post("/api/companion/analyze", json=briefing)
    assert response.status_code == 200, response.text
    return response.json()["recommendations"]


def execute(client, ib, clock, contract=SPY, side="SLD", price=599.5):
    """An execution of the account now, waited for until it is kept."""
    before = len(client.get("/api/fill-marks").json()["marks"])
    trade = make_trade(contract, "SELL" if side == "SLD" else "BUY")
    trade.order.orderId = 40 + before
    trade.order.permId = 500 + before
    fill = make_fill(contract, side=side, shares=137, price=price, time=clock.now())
    client.portal.call(ib.execDetailsEvent.emit, trade, fill)
    for _ in range(200):
        if len(client.get("/api/fill-marks").json()["marks"]) > before:
            return
        time.sleep(0.01)
    raise AssertionError("the execution wasn't kept")


def test_the_same_advice_again_folds_into_the_recommendation_already_made(app, clock):  # noqa: F811
    client, _ = app(
        answer_with(CLOSE),
        answer_with({**CLOSE, "why": "Still below the VWAP."}),
    )
    [first] = ask(client)
    [again] = ask(client, clock, 300, {**BRIEFING, "price": 598.0})

    assert (again["id"], again["times"], again["last_time"]) == (first["id"], 2, FIRST + 300_000)
    assert (again["since"], again["price_then"]) == (FIRST, 599.9)
    [row] = journal(client)
    assert (row["times"], row["time"], row["last_time"]) == (2, FIRST, FIRST + 300_000)
    # Measured from the first time, at its price, with the last why
    assert (row["price"], row["why"]) == (599.9, "Still below the VWAP.")
    calls = client.get("/api/companion/calls").json()
    assert [(one["recommendations"], one["repeated"]) for one in calls] == [(1, [first["id"]]), (1, [])]


def test_another_action_or_rule_is_not_a_repeat(app, clock):  # noqa: F811
    other_rule = {**CLOSE, "rule": "S4"}
    other_action = {**CLOSE, "action": "Take partial", "rule": "S4"}
    client, _ = app(*(answer_with(one) for one in (CLOSE, other_rule, other_action, CLOSE)))
    ids = [ask(client, clock, 60)[0]["id"] for _ in range(4)]

    assert len(set(ids)) == 4
    assert [row["times"] for row in journal(client)] == [1, 1, 1, 1]


def test_each_holding_has_its_own_advice(app, ib, clock):  # noqa: F811
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0)
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=420.0)
    shares = {**CLOSE, "holding": "SPY shares"}
    call = {**CLOSE, "holding": "SPY 2026-11-06 600 C"}
    client, _ = app(answer_with(shares, call), answer_with(shares, call), answer_with(call))
    first = [one["id"] for one in ask(client)]
    second = [one["id"] for one in ask(client, clock, 300)]
    [third] = ask(client, clock, 300)

    assert len(set(first)) == 2 and second == first and third["id"] == first[1]
    assert sorted((row["holding"], row["times"]) for row in journal(client)) == [
        ("SPY 2026-11-06 600 C", 3),
        ("SPY shares", 2),
    ]


def test_two_pieces_of_advice_on_one_holding_both_fold(app, ib, clock):  # noqa: F811
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0)
    move = {**CLOSE, "action": "Move stop", "stop": 599.0, "rule": "S2"}
    client, _ = app(answer_with(TAKE_PARTIAL, move), answer_with(TAKE_PARTIAL, move))
    first = [one["id"] for one in ask(client)]
    assert [one["id"] for one in ask(client, clock, 300)] == first


def test_the_holding_is_the_only_one_there_is_and_no_entry_has_one(app, ib):  # noqa: F811
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0)
    client, _ = app(answer_with({**CLOSE, "holding": "137 SPY shares"}, {**OPEN_LONG, "holding": "SPY shares"}))

    assert [one["holding"] for one in ask(client)] == ["SPY shares", None]


def test_an_entry_repeats_only_the_last_one(app, clock):  # noqa: F811
    short = {**OPEN_LONG, "action": "Open Short", "rule": "E2"}
    client, _ = app(*(answer_with(one) for one in (OPEN_LONG, OPEN_LONG, short, OPEN_LONG)))
    ids = [ask(client, clock, 60)[0]["id"] for _ in range(4)]

    assert ids[0] == ids[1]
    assert len(set(ids)) == 3


def test_each_tickers_advice_is_its_own(app, clock):  # noqa: F811
    client, _ = app(answer_with(CLOSE), answer_with(CLOSE))
    [spy] = ask(client)
    [qqq] = ask(client, clock, 60, {"symbol": "QQQ", "price": 500.0})
    assert (qqq["id"] != spy["id"], qqq["times"]) == (True, 1)


def test_yesterdays_advice_is_not_repeated(app, clock):  # noqa: F811
    client, _ = app(answer_with(CLOSE), answer_with(CLOSE))
    ask(client)
    [again] = ask(client, clock, 24 * 3600)
    assert again["times"] == 1


def test_an_execution_of_the_ticker_breaks_the_chain(app, ib, clock):  # noqa: F811
    client, _ = app(*(answer_with(CLOSE) for _ in range(4)))
    [first] = ask(client)
    clock.advance(60)
    execute(client, ib, clock, QQQ)  # another ticker's
    [same] = ask(client, clock, 60)
    clock.advance(60)
    execute(client, ib, clock, CALL)
    [new] = ask(client, clock, 60)
    [repeated] = ask(client, clock, 60)

    assert same["id"] == first["id"]
    assert (new["id"] != first["id"], new["times"]) == (True, 1)
    assert (repeated["id"], repeated["times"]) == (new["id"], 2)


def test_the_briefing_says_what_was_done_since_the_oldest_recommendation_it_carries(app, ib, clock):  # noqa: F811
    client, engine = app(answer_with(CLOSE))
    execute(client, ib, clock, SPY, "BOT", 598.11)  # before any recommendation
    clock.advance(60)
    ask(client)
    assert sent(engine)["executions"] == []

    clock.advance(60)
    execute(client, ib, clock, CALL, "SLD", 3.4)
    execute(client, ib, clock, QQQ, "BOT", 500.0)
    clock.advance(60)
    ask(client)

    # No quantity
    assert sent(engine)["executions"] == [
        {"time": "14:02:01 ET", "side": "sell", "contract": "SPY 2026-11-06 600 C", "price": 3.4}
    ]
    assert "137" not in json.dumps(sent(engine)["executions"])


def test_the_engine_is_told_what_to_do_with_what_it_already_said(app):  # noqa: F811
    client, engine = app()
    ask(client)
    system, _ = engine.calls[0]
    for said in ("previous_recommendations", "executions", "still stands", "`holding`"):
        assert said in system


def test_an_action_is_measured_against_the_exits_of_the_holding_it_names(app, ib):  # noqa: F811
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0)
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=420.0)
    ib.open_orders = [make_trade(SPY, "SELL", 100, "STP", stop=596.0, perm_id=1)]
    client, _ = app(
        answer_with({**CLOSE, "holding": "SPY 2026-11-06 600 C"}, {**CLOSE, "holding": "SPY shares"})
    )
    ask(client)

    assert {row["holding"]: row["held_stop"] for row in journal(client)} == {
        "SPY 2026-11-06 600 C": None,
        "SPY shares": 596.0,
    }
