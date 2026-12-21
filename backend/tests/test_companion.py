"""The trading companion (spec 57, ADR 0024): the market briefing the page
sends is judged by an engine, faked here, against the user's playbook."""

import asyncio
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import make_trade, warnings
from ib_async import Option, Stock

from src.companion import EngineError, Window
from src.protective import underlying_stop_order

TAKE_PARTIAL = {
    "action": "Take partial",
    "entry": None,
    "stop": None,
    "target": 600.5,
    "invalidation": {"level": 599.0, "side": "below", "label": "5m close below 599"},
    "rule": "S1",
    "confidence": "medium",
    "why": "Price reached the first level against.",
    "holding": None,
}


class FakeEngine:
    model = "fake-model"

    def __init__(self, *answers):
        self.answers = list(answers)
        # What its last answer said of the subscription's windows
        self.usage: dict[str, Window] = {}
        self.on_ask = lambda: None
        # (system, prompt) of each call
        self.calls: list[tuple[str, str]] = []

    async def ask(self, system: str, prompt: str) -> str:
        self.calls.append((system, prompt))
        self.on_ask()
        answer = self.answers.pop(0) if self.answers else answer_with(TAKE_PARTIAL)
        if isinstance(answer, Exception):
            raise answer
        return answer


class HeldEngine(FakeEngine):
    """Answers once released."""

    def __init__(self):
        super().__init__()
        self.asked, self.release = threading.Event(), threading.Event()

    async def ask(self, system: str, prompt: str) -> str:
        self.asked.set()
        while not self.release.is_set():
            await asyncio.sleep(0.005)
        return await super().ask(system, prompt)


def answer_with(*recommendations, reason: str = "the level was reached") -> str:
    return json.dumps({"recommendations": list(recommendations), "reason": reason})


def recommended(answer: dict) -> list[dict]:
    """The recommendations of an answer, without their place in the journal."""
    noted = ("id", "times", "last_time", "since", "price_then")
    return [{key: value for key, value in one.items() if key not in noted} for one in answer["recommendations"]]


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
    assert recommended(response.json()) == [TAKE_PARTIAL]
    system, prompt = engine.calls[0]
    assert "E1." in system  # the playbook
    assert json.loads(prompt).items() >= BRIEFING.items()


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


def test_the_page_reads_the_playbook_and_its_save_is_judged_by(serve, ports, db_path):
    playbook = db_path.with_name("playbook.md")
    engine = FakeEngine()
    with serve(ports.free(), engine=engine) as client:
        assert "E1." in client.get("/api/companion/playbook").json()["text"]
        text = "# Mine\n\nR9. Only sell on Fridays.\n"
        assert client.put("/api/companion/playbook", json={"text": text}).status_code == 204
        assert client.get("/api/companion/playbook").json() == {"text": text}
        client.post("/api/companion/analyze", json=BRIEFING)
    assert text in engine.calls[0][0]
    assert playbook.read_text() == text
    assert not playbook.with_name("playbook.md.tmp").exists()


@pytest.mark.parametrize("text", ["", " \n\t", "x" * 64_001])
def test_a_blank_or_huge_playbook_isnt_saved(serve, ports, db_path, text):
    playbook = db_path.with_name("playbook.md")
    with serve(ports.free(), engine=FakeEngine()) as client:
        before = client.get("/api/companion/playbook").json()["text"]
        assert client.put("/api/companion/playbook", json={"text": text}).status_code == 422
    assert playbook.read_text(encoding="utf-8") == before


def test_a_fenced_answer_is_read(analyze):
    response = analyze(FakeEngine(f"```json\n{answer_with(TAKE_PARTIAL)}\n```"))
    assert recommended(response.json()) == [TAKE_PARTIAL]


@pytest.mark.parametrize(
    "invalidation",
    [
        {"level": "VWAP", "side": "above", "label": "5m close above VWAP"},
        {"level": 598.5, "side": "below", "label": "5m close below 598.50"},
        # No price condition
        None,
    ],
)
def test_an_invalidation_is_a_level_and_a_side_or_none(analyze, invalidation):
    response = analyze(FakeEngine(answer_with({**TAKE_PARTIAL, "invalidation": invalidation})))
    [given] = recommended(response.json())
    assert given["invalidation"] == invalidation


@pytest.mark.parametrize(
    "invalidation",
    [
        "5m close below 599",
        {"level": "EMA", "side": "below", "label": "5m close below EMA"},
        {"level": 599, "side": "under", "label": "5m close below 599"},
        {"level": 599, "label": "5m close below 599"},
        {"level": 599, "side": "below"},
    ],
)
def test_an_invalidation_of_another_shape_cant_be_read(analyze, invalidation):
    assert analyze(FakeEngine(answer_with({**TAKE_PARTIAL, "invalidation": invalidation}))).status_code == 502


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


def test_the_page_is_told_a_playbook_cant_be_read(serve, ports, db_path):
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db_path.with_name("playbook.md").write_bytes(b"Regla \xe9")
    with serve(ports.free(), engine=FakeEngine()) as client:
        response = client.get("/api/companion/playbook")
    assert response.status_code == 503
    assert response.json()["error"].startswith("The playbook couldn't be read")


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


SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 600, "C", "SMART", "100", "USD", conId=800600)
QQQ = Stock("QQQ", "SMART", "USD", conId=320227571)


def sent(engine) -> dict:
    """The briefing the engine was last asked with."""
    return json.loads(engine.calls[-1][1])


@pytest.fixture
def account(serve, ports, ib):
    """A client of an app connected to IB, once it has read the account."""

    def account(engine, **config):
        client = serve(ports.listen(), engine=engine, **config)
        client.__enter__()
        clients.append(client)
        for _ in range(200):
            if client.get("/api/account").status_code == 200:
                return client
            time.sleep(0.01)
        raise AssertionError("no account")

    clients = []
    yield account
    for client in clients:
        client.__exit__(None, None, None)


def test_the_tickers_holdings_go_with_the_briefing(account, ib):
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0, unrealized=190.0)
    ib.set_holding(CALL, -2, market_price=3.5, average_cost=420.0, unrealized=140.0)
    ib.set_holding(QQQ, 5, market_price=500.0, average_cost=490.0)
    ib.open_orders = [
        make_trade(SPY, "SELL", 100, "STP", stop=596.0, perm_id=1),
        make_trade(SPY, "SELL", 50, "LMT", limit=603.0, perm_id=2),
        make_trade(SPY, "BUY", 10, "LMT", limit=590.0, perm_id=3),  # adds, protects nothing
        make_trade(CALL, "BUY", 2, "LMT", limit=1.5, perm_id=4),
    ]
    engine = FakeEngine()
    account(engine).post("/api/companion/analyze", json=BRIEFING)

    assert sent(engine)["holdings"] == [
        {
            "contract": "SPY shares",
            "quantity": 100,
            "average_price": 598.0,
            "price": 599.9,
            "stops": [{"price": 596.0, "quantity": 100, "trailing": False}],
            "take_profits": [{"price": 603.0, "quantity": 50}],
            "unrealized_pnl": 190.0,
            "unrealized_pnl_percent": pytest.approx(0.3177, abs=1e-4),
        },
        {
            "contract": "SPY 2026-11-06 600 C",
            "quantity": -2,
            "average_price": 4.2,
            "price": 3.5,
            "stops": [],
            "take_profits": [{"price": 1.5, "quantity": 2}],
            "unrealized_pnl": 140.0,
            "unrealized_pnl_percent": pytest.approx(16.6667, abs=1e-4),
        },
    ]
    # Neither the account's number nor its balances
    prompt = engine.calls[-1][1]
    assert "DU815011" not in prompt and "net_liquidation" not in prompt


@pytest.mark.parametrize(("right", "said"), [("C", "underlying_at_or_below"), ("P", "underlying_at_or_above")])
def test_an_underlying_stop_is_told_as_a_price_of_the_underlying(account, ib, right, said):
    """Spec 69, ticket 05: not as one of the premium, nor as having none."""
    option = Option("SPY", "20261106", 600, right, "SMART", "100", "USD", conId=600601)
    ib.set_holding(option, 4, market_price=3.5, average_cost=300.0)
    stop = make_trade(option, perm_id=1)
    stop.order = underlying_stop_order("SELL", 4, 596.0, SPY, above=right == "P")
    stop.order.permId = 1
    ib.open_orders = [stop]
    engine = FakeEngine()
    account(engine).post("/api/companion/analyze", json=BRIEFING)

    [held] = sent(engine)["holdings"]
    assert held["stops"] == [{said: 596.0, "quantity": 4, "trailing": False}]
    assert held["take_profits"] == []


@pytest.mark.parametrize("asking", ["analyze", "ask", "premarket"])
def test_every_request_says_how_to_read_an_underlying_stop(account, asking):
    engine = FakeEngine()
    body = {"briefing": BRIEFING, "question": "Where is my stop?"} if asking == "ask" else BRIEFING
    account(engine).post(f"/api/companion/{asking}", json=body)

    system = engine.calls[-1][0]
    assert "underlying_at_or_below" in system and "never of the premium" in system


def test_the_legs_of_an_entry_not_yet_filled_protect_nothing(account, ib):
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0)
    entry = make_trade(SPY, "BUY", 50, "LMT", limit=590.0, perm_id=1)
    entry.order.orderId = 7
    leg = make_trade(SPY, "SELL", 50, "STP", stop=585.0, perm_id=2)
    leg.order.parentId = 7
    ib.open_orders = [entry, leg]
    engine = FakeEngine()
    account(engine).post("/api/companion/analyze", json=BRIEFING)

    assert sent(engine)["holdings"][0]["stops"] == []


def test_holdings_not_known_are_said_to_be_missing(analyze):
    # Never read of IB: not the same as holding nothing
    engine = FakeEngine()
    analyze(engine, {**BRIEFING, "missing": ["ATR"], "holdings": []})

    assert sent(engine)["holdings"] is None
    assert sent(engine)["missing"] == [
        "ATR",
        "Holdings: not available, so do not assume there are none",
    ]


def test_a_ticker_on_no_chart_is_priced_from_its_shares(account, ib):
    ib.set_holding(SPY, 100, market_price=599.9, average_cost=598.0)
    engine = FakeEngine()
    response = account(engine).post("/api/companion/analyze", json={"symbol": "SPY", "price": None})

    assert response.json()["price"] == 599.9
    assert sent(engine)["price"] == 599.9


CROSS = {"key": "cross:above:zg:VOL", "text": "SPY crossed above ZG VOL 598.40", "age": 0}
WALL = {"key": "wall:601", "text": "SPY new ask wall 601.00", "age": 0}
REVIEW = {"key": "review", "text": "periodic review of the open holding", "age": 0}


@pytest.fixture
def app(serve, ports):
    """A client of an app with no IB, and its engine."""
    clients = []

    def app(engine=None, **config):
        engine = engine or FakeEngine()
        client = serve(ports.free(), engine=engine, **config)
        client.__enter__()
        clients.append(client)
        return client, engine

    yield app
    for client in clients:
        client.__exit__(None, None, None)


def wake(client, *wakes, briefing=BRIEFING) -> dict:
    response = client.post("/api/companion/wake", json={"briefing": briefing, "wakes": list(wakes)})
    assert response.status_code == 200, response.text
    return response.json()


def test_an_event_is_judged_and_said_what_woke_it(app):
    client, engine = app()
    answer = wake(client, CROSS, WALL)
    assert recommended(answer) == [TAKE_PARTIAL]
    assert (answer["retry_in"], answer["paused"], answer["stale"]) == (None, None, False)
    assert sent(engine)["woken_by"] == f"{CROSS['text']}; {WALL['text']}"


def test_an_automatic_call_with_nothing_to_do_draws_no_card(app):
    wait = {**TAKE_PARTIAL, "action": "Wait", "rule": "N3"}
    no_rule = {**TAKE_PARTIAL, "action": "Close", "rule": ""}
    client, _ = app(FakeEngine(answer_with(wait, no_rule)))
    assert wake(client, CROSS)["recommendations"] == []


def test_a_ticker_is_not_asked_about_again_before_the_minimum(app, clock):
    client, engine = app()
    wake(client, CROSS)
    clock.advance(60)
    early = wake(client, WALL)
    assert (early["retry_in"], early["paused"], early["recommendations"]) == (120, None, [])
    # Another ticker has its own
    wake(client, WALL, briefing={"symbol": "QQQ", "price": 500})
    assert len(engine.calls) == 2
    clock.advance(120)
    assert wake(client, WALL)["retry_in"] is None
    assert len(engine.calls) == 3


def test_a_review_waits_longer_than_an_event(app, clock):
    client, engine = app()
    wake(client, REVIEW)
    clock.advance(180)
    assert wake(client, REVIEW)["retry_in"] == 420
    assert wake(client, CROSS, REVIEW)["retry_in"] is None
    clock.advance(600)
    assert wake(client, REVIEW)["retry_in"] is None
    assert len(engine.calls) == 3


def test_an_event_two_pages_saw_is_answered_once(app, clock):
    client, engine = app()
    wake(client, CROSS)
    clock.advance(200)
    # The other page's, which saw it as long ago
    again = wake(client, {**CROSS, "age": 200})
    assert (again["recommendations"], again["retry_in"]) == ([], None)
    assert len(engine.calls) == 1
    # Crossed again, just now
    wake(client, CROSS)
    assert len(engine.calls) == 2


def test_past_the_days_cap_only_what_the_user_asks_is_answered(app, clock):
    client, engine = app(companion_daily_calls=1)
    wake(client, CROSS)
    clock.advance(600)
    over = wake(client, WALL)
    assert over["paused"] == "Daily limit of 1 automatic calls reached"
    assert over["retry_in"] == 60
    assert client.post("/api/companion/analyze", json=BRIEFING).status_code == 200
    assert len(engine.calls) == 2
    # Another day
    clock.advance(24 * 3600)
    assert wake(client, WALL)["paused"] is None


def test_the_days_calls_are_counted_through_a_restart(app, db_path):
    client, _ = app()
    assert wake(client, CROSS)["status"]["automatic_calls"] == 1
    again, _ = app()
    status = again.get("/api/companion/status").json()
    assert (status["automatic_calls"], status["daily_calls"]) == (1, 60)


def test_near_the_end_of_the_5_hour_window_only_what_the_user_asks_is_answered(app, clock):
    client, engine = app()
    resets = clock.now().timestamp() + 3600
    engine.usage = {"five_hour": Window(0.8, resets), "seven_day": Window(0.3, resets + 9000)}
    over = wake(client, CROSS)
    assert over["paused"] == "Automatic calls paused: 80% of the 5-hour window used"
    assert over["status"]["usage"] == {
        "five_hour": {"percent": 80, "resets_at": resets},
        "seven_day": {"percent": 30, "resets_at": resets + 9000},
    }
    assert engine.calls == []
    assert client.post("/api/companion/analyze", json=BRIEFING).status_code == 200
    # Past its reset it counts no more
    clock.advance(3601)
    assert wake(client, CROSS)["paused"] is None
    assert wake(client, CROSS)["status"]["usage"]["five_hour"] is None


def test_the_limits_are_the_settings(app, clock):
    client, engine = app()
    client.put("/api/settings", json={"companion_min_interval_minutes": 10, "companion_max_usage_percent": 50})
    wake(client, CROSS)
    clock.advance(300)
    assert wake(client, WALL)["retry_in"] == 300
    engine.usage = {"five_hour": Window(0.5, None)}
    assert "50%" in wake(client, WALL)["paused"]


def test_one_call_at_a_time(app):
    client, engine = app(HeldEngine())
    with ThreadPoolExecutor() as pool:
        first = pool.submit(wake, client, CROSS)
        assert engine.asked.wait(2)
        meanwhile = wake(client, WALL, briefing={"symbol": "QQQ", "price": 500})
        engine.release.set()
        first.result()
    assert (meanwhile["retry_in"], meanwhile["paused"]) == (5, None)
    assert len(engine.calls) == 1


def test_an_answer_over_a_price_a_minute_old_is_marked_stale(app, clock):
    client, engine = app()
    engine.on_ask = lambda: clock.advance(61)
    assert wake(client, CROSS)["stale"] is True
    assert client.post("/api/companion/analyze", json=BRIEFING).json()["stale"] is True


def test_a_failed_automatic_call_is_not_retried_at_once(app):
    client, engine = app(FakeEngine(EngineError("You've hit your limit")))
    response = client.post("/api/companion/wake", json={"briefing": BRIEFING, "wakes": [CROSS]})
    assert (response.status_code, response.json()) == (503, {"error": "You've hit your limit"})
    assert wake(client, WALL)["retry_in"] == 180
    assert len(engine.calls) == 1


def test_with_no_chart_and_nothing_held_there_is_nothing_to_ask(app):
    client, engine = app()
    assert wake(client, CROSS, briefing={"symbol": "SPY", "price": None})["recommendations"] == []
    assert engine.calls == []


def reply(text: str) -> str:
    return json.dumps({"answer": text})


def test_a_question_is_answered_with_the_earlier_ones_in_sight(app):
    client, engine = app(FakeEngine(reply("Not yet: no close back under 599.")))
    earlier = [{"question": "What is the regime?", "answer": "Positive gamma."}]
    response = client.post(
        "/api/companion/ask",
        json={"briefing": BRIEFING, "question": "¿Cierro ya?", "earlier": earlier},
    )
    assert response.json()["answer"] == "Not yet: no close back under 599."
    assert response.json()["price"] == 599.9
    system, _ = engine.calls[0]
    assert "E1." in system and "in English" in system
    assert sent(engine)["question"] == "¿Cierro ya?"
    assert sent(engine)["earlier_questions"] == earlier


def test_a_premarket_brief_asks_for_levels_regime_and_a_plan(app):
    client, engine = app(FakeEngine(reply("Above zero gamma: fade the majors.")))
    response = client.post("/api/companion/premarket", json=BRIEFING)
    assert response.json()["answer"] == "Above zero gamma: fade the majors."
    system, _ = engine.calls[0]
    assert "key levels" in system and "gamma regime" in system and "plan" in system


def test_questions_and_briefs_dont_count_and_arent_held(app):
    client, engine = app(FakeEngine(reply("a"), reply("b")), companion_daily_calls=0)
    engine.usage = {"five_hour": Window(0.99, None)}
    asked = client.post("/api/companion/ask", json={"briefing": BRIEFING, "question": "Hold?"})
    brief = client.post("/api/companion/premarket", json=BRIEFING)
    assert (asked.status_code, brief.status_code) == (200, 200)
    assert brief.json()["status"]["automatic_calls"] == 0


def test_an_empty_question_asks_nothing(app):
    client, engine = app()
    response = client.post("/api/companion/ask", json={"briefing": BRIEFING, "question": "  "})
    assert response.status_code == 422
    assert engine.calls == []
