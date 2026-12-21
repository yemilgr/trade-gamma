"""A setup a detector confirmed wakes the companion, which accepts or rejects
it and never changes its prices (spec 70, ADR 0029)."""

import json

import pytest
from src.companion import EngineError
from test_companion import (
    BRIEFING,
    TAKE_PARTIAL,
    FakeEngine,
    answer_with,
    app,  # noqa: F401  (fixture)
    recommended,
    sent,
    wake,
)
from test_companion_calls import calls

E2 = {
    "rule": "E2",
    "direction": "long",
    "level": {"name": "VWAP", "price": 598.2},
    "time": 1791817560,
    "entry": 599.1,
    "stop": 597.9,
    "target": 601.4,
    "invalidation": {"level": "VWAP", "side": "below", "label": "2m close below VWAP"},
    "regime": "G1",
}
SETUP = {"key": "setup:E2:long:1791817560", "text": "E2 long confirmed at 11:06 ET", "age": 0, "setup": E2}
SECOND = {
    **SETUP,
    "key": "setup:E4:long:1791817800",
    "text": "E4 long confirmed at 11:10 ET",
    "setup": {**E2, "rule": "E4", "time": 1791817800, "entry": 600.2, "stop": 599.0, "target": 603.0},
}


def judged(*setups, recommendations=(), reason="a clean bounce") -> str:
    return json.dumps({"setups": list(setups), "recommendations": list(recommendations), "reason": reason})


def verdict(n: int = 1, accept: bool = True, why: str = "Bounce off a rising VWAP with volume.") -> dict:
    return {"setup": n, "accept": accept, "confidence": "high", "why": why}


ENTRY = {
    "action": "Open Long",
    "entry": 599.1,
    "stop": 597.9,
    "target": 601.4,
    "invalidation": E2["invalidation"],
    "rule": "E2",
    "confidence": "high",
    "why": "Bounce off a rising VWAP with volume.",
    "holding": None,
}


def test_the_setup_goes_in_the_briefing_with_its_prices(app):  # noqa: F811
    client, engine = app(FakeEngine(judged(verdict())))
    wake(client, SETUP)

    briefing = sent(engine)
    assert briefing["setups"] == [{**E2, "setup": 1, "time": "11:06 ET"}]
    assert briefing["woken_by"] == SETUP["text"]
    system, _ = engine.calls[0]
    assert "accept" in system and "never change" in system


def test_an_accepted_setup_is_a_recommendation_with_the_detectors_prices(app):  # noqa: F811
    client, _ = app(FakeEngine(judged(verdict())))
    answer = wake(client, SETUP)

    assert recommended(answer) == [ENTRY]
    [row] = client.get("/api/companion/journal").json()
    assert (row["action"], row["entry"], row["stop"], row["target"]) == ("Open Long", 599.1, 597.9, 601.4)
    [call] = calls(client)
    assert (call["recommendations"], call["reason"]) == (1, "a clean bounce")


def test_a_rejected_setup_only_leaves_the_calls_row_with_why(app):  # noqa: F811
    client, _ = app(FakeEngine(judged(verdict(accept=False, why="No volume behind it."))))

    assert wake(client, SETUP)["recommendations"] == []
    assert client.get("/api/companion/journal").json() == []
    [call] = calls(client)
    assert call["recommendations"] == 0
    assert call["reason"] == "a clean bounce; E2 long rejected: No volume behind it."


def test_the_models_own_prices_for_a_setup_it_judged_are_dropped(app):  # noqa: F811
    own = {**ENTRY, "entry": 600.0, "stop": 590.0}
    partial = TAKE_PARTIAL
    client, _ = app(FakeEngine(judged(verdict(accept=False), recommendations=[own, partial])))
    assert recommended(wake(client, SETUP)) == [partial]


def test_each_setup_of_a_call_is_judged_on_its_own(app):  # noqa: F811
    client, engine = app(FakeEngine(judged(verdict(2), verdict(1, accept=False, why="Too late."))))
    [card] = wake(client, SETUP, SECOND)["recommendations"]
    assert (card["rule"], card["entry"], card["stop"]) == ("E4", 600.2, 599.0)
    assert [one["setup"] for one in sent(engine)["setups"]] == [1, 2]


def test_a_setup_the_model_leaves_out_is_said_not_judged(app):  # noqa: F811
    client, _ = app(FakeEngine(judged()))
    assert wake(client, SETUP)["recommendations"] == []
    assert calls(client)[0]["reason"] == "a clean bounce; E2 long not judged"


def test_an_accepted_setup_is_a_new_card_though_its_rule_was_said_before(app, clock):  # noqa: F811
    client, _ = app(FakeEngine(judged(verdict()), judged(verdict())))
    wake(client, SETUP)
    clock.advance(600)
    [card] = wake(client, SECOND | {"setup": {**E2, "time": 1791817800, "entry": 600.2}})["recommendations"]
    assert (card["times"], card["entry"]) == (1, 600.2)


def test_a_setup_already_judged_is_not_judged_again(app, clock):  # noqa: F811
    client, engine = app(FakeEngine(judged(verdict())))
    wake(client, SETUP)
    # A second page, or one reloaded, however much later
    clock.advance(900)
    again = wake(client, SETUP)
    assert (again["recommendations"], again["retry_in"]) == ([], None)
    assert len(engine.calls) == 1


def test_s4s_hour_wakes_once_however_late_another_page_sees_it(app, clock):  # noqa: F811
    hour = {"key": "s4:2026-10-12:options", "text": "it is 15:30 ET (S4) and options are still open", "age": 0}
    client, engine = app(FakeEngine(answer_with()))
    wake(client, hour)
    clock.advance(600)
    wake(client, hour)
    assert len(engine.calls) == 1


def test_an_invalidation_wakes_once_however_late_another_page_sees_it(app, clock):  # noqa: F811
    text = "S3: the Open Long (E1) of 10:00 ET, which QQQ shares took, was invalidated at 10:15 ET: 5m close below 599"
    invalidated = {"key": "invalidated:journal-7", "text": text, "age": 0}
    client, engine = app(FakeEngine(answer_with()))
    wake(client, invalidated)
    assert sent(engine)["woken_by"] == text
    # A second page, or one reloaded
    clock.advance(600)
    wake(client, invalidated)
    assert len(engine.calls) == 1


def test_a_wake_with_no_setup_is_asked_as_before(app):  # noqa: F811
    client, engine = app()
    wake(client, {"key": "fill:1:100", "text": "an execution", "age": 0}, briefing={**BRIEFING, "setups": [E2]})
    assert "setups" not in sent(engine)
    assert "accept" not in engine.calls[0][0]


def post(client, *wakes):
    return client.post("/api/companion/wake", json={"briefing": BRIEFING, "wakes": list(wakes)})


HOUR = {"key": "s4:2026-10-12:options", "text": "it is 15:30 ET (S4) and options are still open", "age": 0}


@pytest.mark.parametrize("failure", [EngineError("The companion took too long"), "no JSON"])
@pytest.mark.parametrize("happened", [SETUP, HOUR])
def test_what_happens_once_is_judged_after_a_failed_call_and_then_never_again(app, clock, failure, happened):  # noqa: F811
    client, engine = app(FakeEngine(failure, judged()))
    assert post(client, happened).status_code in (502, 503)
    # Still held to the least minutes between calls
    assert post(client, happened).json()["retry_in"] > 0
    for _ in range(2):
        clock.advance(600)
        assert post(client, happened).status_code == 200
    assert len(engine.calls) == 2


def test_what_keeps_failing_is_tried_three_times(app, clock):  # noqa: F811
    client, engine = app(FakeEngine(EngineError("The companion took too long")))
    for _ in range(5):
        post(client, SETUP)
        clock.advance(600)
    assert len(engine.calls) == 3
