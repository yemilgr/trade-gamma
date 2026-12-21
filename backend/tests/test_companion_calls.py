"""Every call of the companion leaves a row, with why it said what it did (spec 70)."""

from conftest import NOW
from test_companion import (
    BRIEFING,
    CROSS,
    REVIEW,
    TAKE_PARTIAL,
    WALL,
    EngineError,
    FakeEngine,
    answer_with,
    app,  # noqa: F401  (fixture)
    reply,
    wake,
)

WAIT = {**TAKE_PARTIAL, "action": "Wait", "target": None, "rule": "N3", "why": "No regime."}


def calls(client) -> list[dict]:
    response = client.get("/api/companion/calls")
    assert response.status_code == 200, response.text
    return response.json()


def test_a_silent_automatic_call_leaves_a_row_with_its_reason(app, clock):  # noqa: F811
    engine = FakeEngine(answer_with(reason="no rule applies: price between levels"))
    engine.on_ask = lambda: clock.advance(5)
    client, _ = app(engine)
    wake(client, CROSS)

    [row] = calls(client)
    assert row == {
        "id": row["id"],
        "time": int(NOW.timestamp() * 1000),
        "symbol": "SPY",
        "price": 599.9,
        "woken_by": CROSS["text"],
        "model": "fake-model",
        "latency_ms": 5000,
        "recommendations": 0,
        "reason": "no rule applies: price between levels",
        "waits": [],
        "repeated": [],
        "asked": False,
        "in_words": False,
        "error": None,
    }


def test_the_waits_with_a_rule_are_kept_in_the_call_not_as_cards(app):  # noqa: F811
    no_rule = {**WAIT, "rule": ""}
    client, _ = app(FakeEngine(answer_with(WAIT, no_rule, TAKE_PARTIAL, reason="trim at the level")))
    assert len(wake(client, CROSS)["recommendations"]) == 1

    [row] = calls(client)
    assert (row["recommendations"], row["waits"]) == (1, [WAIT])
    assert [one["call_id"] for one in client.get("/api/companion/journal").json()] == [row["id"]]


def test_what_the_user_asks_is_marked_as_asked(app, clock):  # noqa: F811
    client, _ = app(FakeEngine(answer_with(reason="nothing to do"), reply("Hold."), reply("Fade.")))
    client.post("/api/companion/analyze", json={**BRIEFING, "woken_by": "the user asked (Analyze now)"})
    clock.advance(1)
    question = {**BRIEFING, "woken_by": "the user asked a question"}
    client.post("/api/companion/ask", json={"briefing": question, "question": "Hold 137 SPY?"})
    clock.advance(1)
    client.post("/api/companion/premarket", json={**BRIEFING, "woken_by": "the user asked (Pre-market brief)"})

    rows = calls(client)[::-1]
    assert [(row["woken_by"], row["recommendations"], row["reason"], row["in_words"]) for row in rows] == [
        # Analyze now always draws a card
        ("the user asked (Analyze now)", 1, "nothing to do", False),
        ("the user asked a question", 0, "", True),
        ("the user asked (Pre-market brief)", 0, "", True),
    ]
    assert all(row["asked"] and row["error"] is None for row in rows)
    assert client.get("/api/companion/status").json()["automatic_calls"] == 0


def test_a_call_held_back_leaves_no_row(app, clock):  # noqa: F811
    client, _ = app(companion_daily_calls=1)
    wake(client, CROSS)
    clock.advance(60)
    wake(client, WALL)  # before the minimum
    clock.advance(600)
    wake(client, REVIEW)  # past the day's cap
    assert len(calls(client)) == 1


def test_a_call_that_fails_leaves_a_row_with_the_error_and_counts(app):  # noqa: F811
    client, _ = app(FakeEngine(EngineError("You've hit your limit"), "I'd wait."))
    client.post("/api/companion/wake", json={"briefing": BRIEFING, "wakes": [CROSS]})
    client.post("/api/companion/analyze", json=BRIEFING)

    rows = calls(client)[::-1]
    assert [(row["error"], row["recommendations"], row["asked"]) for row in rows] == [
        ("You've hit your limit", 0, False),
        ("The companion's answer couldn't be read", 0, True),
    ]
    assert client.get("/api/companion/status").json()["automatic_calls"] == 1


def test_an_answer_without_its_reason_isnt_taken(app):  # noqa: F811
    client, _ = app(FakeEngine('{"recommendations": []}'))
    assert client.post("/api/companion/analyze", json=BRIEFING).status_code == 502


def test_the_engine_is_asked_for_the_reason(app):  # noqa: F811
    client, engine = app()
    wake(client, CROSS)
    system, _ = engine.calls[0]
    assert "`reason`" in system and "why, invalidation, reason" in system


def test_an_execution_that_woke_it_is_kept_without_its_quantity_or_price(app):  # noqa: F811
    client, _ = app()
    wake(client, {"key": "fill:1:137", "text": "an execution: BUY 137 SPY at 598.11", "age": 0})
    assert [row["woken_by"] for row in calls(client)] == ["an execution"]


def test_only_the_days_calls_are_given_and_the_counter_file_is_gone(app, clock, db_path):  # noqa: F811
    client, _ = app()
    wake(client, CROSS)
    assert not db_path.with_name("companion-calls.json").exists()
    clock.advance(24 * 3600)
    assert calls(client) == []
    assert client.get("/api/companion/status").json()["automatic_calls"] == 0
