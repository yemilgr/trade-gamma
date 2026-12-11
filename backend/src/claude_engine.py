"""The companion's engine (ADR 0024): the user's own Claude Code, on their
subscription login, through the Agent SDK, with nothing it could act with."""

import asyncio
import shutil
from pathlib import Path

from claude_agent_sdk import ClaudeAgentOptions, ResultMessage, query

from .companion import EngineError

MODEL = "sonnet"
EFFORT = "low"
ANSWER_SECONDS = 60.0


def find_claude() -> str | None:
    """The installed `claude`; the desktop app's PATH doesn't have the
    installer's folder."""
    if found := shutil.which("claude"):
        return found
    installed = Path.home() / ".local" / "bin" / "claude"
    return str(installed) if installed.is_file() else None


def engine_options(cli_path: str, cwd: Path, system: str) -> ClaudeAgentOptions:
    return ClaudeAgentOptions(
        model=MODEL,
        effort=EFFORT,
        system_prompt=system,
        cli_path=cli_path,
        # An empty folder of its own
        cwd=str(cwd),
        # No tool, MCP server (the user's connectors have order tools), skill,
        # hook, CLAUDE.md or memory
        tools=[],
        mcp_servers={},
        strict_mcp_config=True,
        setting_sources=[],
        plugins=[],
        max_turns=1,
        # No transcript on disk: the briefing carries the account's holdings
        extra_args={"no-session-persistence": None, "disable-slash-commands": None},
        env={
            "ENABLE_CLAUDEAI_MCP_SERVERS": "false",
            "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
            # Either would be used instead of the subscription, and billed
            "ANTHROPIC_API_KEY": "",
            "ANTHROPIC_AUTH_TOKEN": "",
            # These would send the calls elsewhere
            "ANTHROPIC_BASE_URL": "",
            "CLAUDE_CODE_USE_BEDROCK": "",
            "CLAUDE_CODE_USE_VERTEX": "",
        },
    )


class ClaudeEngine:
    def __init__(self, cwd: Path):
        self.cwd = cwd

    async def ask(self, system: str, prompt: str) -> str:
        cli = find_claude()
        if cli is None:
            raise EngineError("Claude Code isn't installed: no `claude` found")
        self.cwd.mkdir(parents=True, exist_ok=True)
        answer: ResultMessage | None = None
        try:
            async with asyncio.timeout(ANSWER_SECONDS):
                async for message in query(
                    prompt=prompt, options=engine_options(cli, self.cwd, system)
                ):
                    if isinstance(message, ResultMessage):
                        answer = message
        except TimeoutError:
            raise EngineError(f"Claude didn't answer in {ANSWER_SECONDS:g} s") from None
        except Exception as error:
            # The SDK raises its own after an error result, which says more
            if answer is None or not answer.is_error:
                raise EngineError(f"Claude Code failed: {error}") from error
        if answer is None or not answer.result:
            raise EngineError("Claude Code gave no answer")
        if answer.is_error:
            raise EngineError(f"Claude Code failed: {answer.result}")
        return answer.result
