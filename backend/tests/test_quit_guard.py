"""What the desktop app asks before quitting with a Managed Trail active
(spec 74)."""

import json

import pytest

from src.quit_guard import quit_question


def answering(*states):
    body = json.dumps({"trails": [{"state": s} for s in states]})
    return lambda url: body


def test_one_active_trail():
    assert quit_question("http://app/", answering("trailing")) == (
        "1 trailing stop will stop following the price. Its stop stays at IB. Quit?"
    )


def test_a_waiting_one_counts_and_a_paused_one_does_not():
    assert quit_question("http://app/", answering("trailing", "waiting", "paused")) == (
        "2 trailing stops will stop following the price. Their stops stay at IB. Quit?"
    )


@pytest.mark.parametrize("states", [(), ("paused",)])
def test_with_none_active_it_does_not_ask(states):
    assert quit_question("http://app/", answering(*states)) is None


def test_it_reads_the_backends_trails():
    asked = []
    quit_question("http://127.0.0.1:8765/", lambda url: asked.append(url) or '{"trails": []}')
    assert asked == ["http://127.0.0.1:8765/api/trails"]


def test_a_backend_that_does_not_answer_does_not_hold_the_app():
    def read(url):
        raise OSError("refused")

    assert quit_question("http://app/", read) is None
