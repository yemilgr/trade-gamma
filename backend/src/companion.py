"""The trading companion (spec 57, ADR 0024): judges a ticker's market
briefing against the user's playbook with an AI engine. It only advises."""

import json
import logging
from pathlib import Path
from typing import Literal, Protocol

from pydantic import BaseModel, ConfigDict, FiniteFloat, ValidationError

log = logging.getLogger(__name__)

# What a new playbook is made from
DEFAULT_PLAYBOOK = Path(__file__).with_name("playbook_default.md")


class EngineError(Exception):
    """Why the engine has no answer, in words for the panel."""


class UnreadableAnswer(Exception):
    """The engine answered something else than what it was asked for."""


class Engine(Protocol):
    async def ask(self, system: str, prompt: str) -> str:
        """The model's answer to prompt, told system. EngineError if it has none."""
        ...


class Briefing(BaseModel):
    """A ticker's market briefing as the page built it; the engine gets it whole."""

    model_config = ConfigDict(extra="allow")

    symbol: str
    price: FiniteFloat


class Recommendation(BaseModel):
    action: Literal["Wait", "Open Long", "Open Short", "Take partial", "Close", "Move stop"]
    entry: FiniteFloat | None
    stop: FiniteFloat | None
    target: FiniteFloat | None
    invalidation: str
    rule: str
    confidence: Literal["low", "medium", "high"]
    why: str


class Answer(BaseModel):
    recommendations: list[Recommendation]


INSTRUCTIONS = """You are an intraday trading companion. You only advise: you cannot place, change or cancel orders.
Judge the market briefing strictly by the user's playbook and cite the id of the rule you apply. Never propose a quantity.
Never invent data the briefing says is missing or stale. Answer in English, briefly.

Reply with only a JSON object matching this schema, no code fence:
"""


NOTHING_TO_DO = Recommendation(
    action="Wait",
    entry=None,
    stop=None,
    target=None,
    invalidation="",
    rule="",
    confidence="low",
    why="No playbook rule applies now.",
)


def _unfenced(text: str) -> str:
    """The text without the code fence a model may put it in."""
    text = text.strip()
    if text.startswith("```"):
        text = text.partition("\n")[2].removesuffix("```")
    return text


class Companion:
    def __init__(self, engine: Engine, playbook: Path):
        self.engine = engine
        self.playbook = playbook

    async def analyze(self, briefing: Briefing) -> Answer:
        system = f"{INSTRUCTIONS}{json.dumps(Answer.model_json_schema())}\n\n{self._playbook()}"
        text = await self.engine.ask(system, briefing.model_dump_json())
        try:
            answer = Answer.model_validate_json(_unfenced(text))
        except ValidationError as error:
            # Only what is wrong with it: what it said may carry the holdings
            wrong = [(one["type"], one["loc"]) for one in error.errors()]
            log.warning("The companion's answer couldn't be read: %s", wrong)
            raise UnreadableAnswer("The companion's answer couldn't be read") from None
        # What the user asks for always gets an answer
        return answer if answer.recommendations else Answer(recommendations=[NOTHING_TO_DO])

    def _playbook(self) -> str:
        """The user's playbook, read again at each call."""
        try:
            if not self.playbook.exists():
                self.playbook.parent.mkdir(parents=True, exist_ok=True)
                self.playbook.write_bytes(DEFAULT_PLAYBOOK.read_bytes())
            return self.playbook.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as error:
            raise EngineError(f"The playbook couldn't be read: {error}") from error
