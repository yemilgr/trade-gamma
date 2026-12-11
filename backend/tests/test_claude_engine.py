"""The companion's Claude Code engine (ADR 0024): the user's own `claude` and
subscription, with nothing it could act with. The SDK's query is faked."""

import asyncio
from pathlib import Path

import pytest
from claude_agent_sdk import RateLimitEvent, RateLimitInfo, ResultMessage

from src import claude_engine
from src.claude_engine import ClaudeEngine
from src.companion import EngineError, Window


def result(text: str, is_error: bool = False) -> ResultMessage:
    return ResultMessage(
        subtype="success",
        duration_ms=1,
        duration_api_ms=1,
        is_error=is_error,
        num_turns=1,
        session_id="s",
        result=text,
    )


@pytest.fixture
def claude(monkeypatch, tmp_path):
    """The engine over a faked query that yields, or raises, what answers
    holds; calls gets the (prompt, options) of each call."""
    calls, answers = [], []

    async def query(*, prompt, options):
        calls.append((prompt, options))
        for answer in answers:
            if isinstance(answer, Exception):
                raise answer
            if answer == "hang":
                await asyncio.sleep(10)
            yield answer

    cli = tmp_path / "claude"
    cli.touch()
    monkeypatch.setattr(claude_engine, "query", query)
    monkeypatch.setattr(claude_engine, "find_claude", lambda: str(cli))
    engine = ClaudeEngine(tmp_path / "companion")
    engine.calls, engine.answers, engine.cli = calls, answers, str(cli)
    return engine


async def test_it_answers_with_the_text_of_the_result(claude):
    claude.answers.append(result('{"recommendations": []}'))
    assert await claude.ask("system", "briefing") == '{"recommendations": []}'
    [(prompt, _)] = claude.calls
    assert prompt == "briefing"


async def test_it_has_no_tools_no_mcp_and_none_of_the_users_settings(claude):
    claude.answers.append(result("{}"))
    await claude.ask("the system", "briefing")
    [(_, options)] = claude.calls
    assert options.tools == []
    assert options.allowed_tools == []
    assert options.mcp_servers == {}
    assert options.strict_mcp_config is True
    assert options.setting_sources == []
    assert options.plugins == []
    assert options.skills is None
    assert options.env["ENABLE_CLAUDEAI_MCP_SERVERS"] == "false"
    assert options.env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == "1"
    # No transcript on disk: the briefing carries the account's holdings
    assert "no-session-persistence" in options.extra_args
    assert "disable-slash-commands" in options.extra_args
    assert options.system_prompt == "the system"
    assert (options.model, options.effort) == ("sonnet", "low")
    assert options.cli_path == claude.cli
    assert Path(options.cwd).is_dir()


async def test_it_runs_on_the_subscription_whatever_keys_the_backend_has(claude, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-api-x")
    claude.answers.append(result("{}"))
    await claude.ask("s", "p")
    [(_, options)] = claude.calls
    # The options' env is laid over the backend's
    assert options.env["ANTHROPIC_API_KEY"] == ""
    assert options.env["ANTHROPIC_AUTH_TOKEN"] == ""
    # Nor sent elsewhere than Anthropic's own service
    for name in ("ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"):
        assert options.env[name] == ""


@pytest.mark.parametrize(
    "answer, said",
    [
        (result("You've hit your limit", is_error=True), "You've hit your limit"),
        (RuntimeError("boom"), "boom"),
    ],
)
async def test_what_claude_code_fails_with_is_said(claude, answer, said):
    claude.answers.append(answer)
    with pytest.raises(EngineError, match=said):
        await claude.ask("s", "p")


async def test_an_answer_that_never_comes_is_given_up(claude, monkeypatch):
    monkeypatch.setattr(claude_engine, "ANSWER_SECONDS", 0.05)
    claude.answers.append("hang")
    with pytest.raises(EngineError, match="didn't answer"):
        await claude.ask("s", "p")


async def test_without_claude_code_installed_it_says_so(claude, monkeypatch):
    monkeypatch.setattr(claude_engine, "find_claude", lambda: None)
    with pytest.raises(EngineError, match="Claude Code isn't installed"):
        await claude.ask("s", "p")
    assert claude.calls == []


def limits(**raw) -> RateLimitEvent:
    info = RateLimitInfo(status="allowed", raw=raw)
    return RateLimitEvent(rate_limit_info=info, uuid="u", session_id="s")


async def test_it_remembers_what_the_last_answer_said_of_the_subscription(claude):
    assert claude.usage == {}
    # As Claude Code 2.1 sends it
    windows = {
        "five_hour": {"utilization": 0.39, "resetsAt": 1796995800, "status": "allowed"},
        "seven_day": {"utilization": 0.3, "resetsAt": 1797379200, "status": "allowed"},
    }
    claude.answers += [limits(unifiedWindows=windows), result("{}")]
    await claude.ask("s", "p")
    assert claude.usage == {
        "five_hour": Window(0.39, 1796995800),
        "seven_day": Window(0.3, 1797379200),
    }


async def test_usage_is_remembered_even_of_a_refused_call(claude):
    windows = {"five_hour": {"utilization": 1.0, "resetsAt": 1796995800}}
    claude.answers += [limits(unifiedWindows=windows), result("You've hit your limit", is_error=True)]
    with pytest.raises(EngineError):
        await claude.ask("s", "p")
    assert claude.usage == {"five_hour": Window(1.0, 1796995800)}
