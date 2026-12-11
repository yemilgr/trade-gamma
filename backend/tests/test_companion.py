"""The trading companion (spec 57, ADR 0024): the market briefing the page
sends is judged by an engine, faked here, against the user's playbook."""

import json

import pytest
from conftest import warnings

from src.companion import EngineError

TAKE_PARTIAL = {
    "action": "Take partial",
    "entry": None,
    "stop": None,
    "target": 600.5,
    "invalidation": "A 5m close back under 599.",
    "rule": "S1",
    "confidence": "medium",
    "why": "Price reached the first level against.",
}


class FakeEngine:
    def __init__(self, *answers):
        self.answers = list(answers)
        # (system, prompt) of each call
        self.calls: list[tuple[str, str]] = []

    async def ask(self, system: str, prompt: str) -> str:
        self.calls.append((system, prompt))
        answer = self.answers.pop(0) if self.answers else answer_with(TAKE_PARTIAL)
        if isinstance(answer, Exception):
            raise answer
        return answer


def answer_with(*recommendations) -> str:
    return json.dumps({"recommendations": list(recommendations)})


BRIEFING = {"symbol": "SPY", "price": 599.9, "vwap": 598.2}


@pytest.fixture
def analyze(serve, ports):
    def analyze(engine, briefing=BRIEFING):
        with serve(ports.free(), engine=engine) as client:
            return client.post("/api/companion/analyze", json=briefing)

    return analyze


def test_analyze_gives_what_the_engine_recommends_of_the_briefing(analyze):
    engine = FakeEngine(answer_with(TAKE_PARTIAL))
    response = analyze(engine)
    assert response.status_code == 200
    assert response.json() == {"recommendations": [TAKE_PARTIAL]}
    system, prompt = engine.calls[0]
    assert "E1." in system  # the playbook
    assert json.loads(prompt) == BRIEFING


def test_the_playbook_is_made_from_the_default_and_read_again_at_each_call(analyze, db_path):
    playbook = db_path.with_name("playbook.md")
    engine = FakeEngine()
    analyze(engine)
    assert "E1." in playbook.read_text()
    playbook.write_text("R9. Only sell on Fridays.")
    analyze(engine)
    assert "R9. Only sell on Fridays." in engine.calls[1][0]
    assert "E1." not in engine.calls[1][0]
    assert playbook.read_text() == "R9. Only sell on Fridays."


def test_a_fenced_answer_is_read(analyze):
    response = analyze(FakeEngine(f"```json\n{answer_with(TAKE_PARTIAL)}\n```"))
    assert response.json() == {"recommendations": [TAKE_PARTIAL]}


@pytest.mark.parametrize(
    "answer",
    ["I'd wait.", '{"recommendations": [{"action": "Sell everything"}]}', "{}"],
)
def test_an_answer_that_isnt_as_asked_is_an_error_and_logged(analyze, caplog, answer):
    response = analyze(FakeEngine(answer))
    assert response.status_code == 502
    assert response.json() == {"error": "The companion's answer couldn't be read"}
    assert any("couldn't be read" in message for message in warnings(caplog))


def test_asked_by_the_user_with_no_rule_that_applies_it_says_to_wait(analyze):
    response = analyze(FakeEngine(answer_with()))
    [card] = response.json()["recommendations"]
    assert (card["action"], card["why"]) == ("Wait", "No playbook rule applies now.")


def test_what_stops_the_engine_is_said(analyze):
    response = analyze(FakeEngine(EngineError("Claude Code isn't installed")))
    assert response.status_code == 503
    assert response.json() == {"error": "Claude Code isn't installed"}


def test_a_playbook_that_cant_be_read_is_said(analyze, db_path):
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db_path.with_name("playbook.md").write_bytes(b"Regla \xe9")
    engine = FakeEngine()
    response = analyze(engine)
    assert response.status_code == 503
    assert response.json()["error"].startswith("The playbook couldn't be read")
    assert engine.calls == []


def test_an_unreadable_answer_is_logged_without_what_it_said(analyze, caplog):
    # It may carry the holdings, which are not recorded (ADR 0024)
    analyze(FakeEngine('{"recommendations": [{"action": "Hold 137 shares"}]}'))
    analyze(FakeEngine("You hold 137 shares"))
    assert not any("137" in message for message in warnings(caplog))


def test_a_briefing_with_no_ticker_asks_nothing(analyze):
    engine = FakeEngine()
    assert analyze(engine, {"price": 1}).status_code == 422
    assert engine.calls == []
