"""The trading companion (spec 57, ADR 0024): judges a ticker's market
briefing against the user's playbook with an AI engine. It only advises."""

import asyncio
import json
import logging
import re
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, StringConstraints, ValidationError

from .companion_holdings import as_told, executions_of, exits_followed, holdings_of
from .companion_journal import Journal, read_invalidation
from .config import Config
from .models import ET

log = logging.getLogger(__name__)

# What a new playbook is made from
DEFAULT_PLAYBOOK = Path(__file__).with_name("playbook_default.md")

# An answer over a price older than this is marked stale
STALE_SECONDS = 60
# What wakes it to look again at a ticker held, nothing having happened
REVIEW = "review"
# How the key of S4's hour begins: a day's, so it is answered only once
S4 = "s4:"
# How the key of a card's invalidation begins: a card is invalidated only once
INVALIDATED = "invalidated:"
# The calls that may fail on what happens once before it is given up
MAX_TRIES = 3
# How far apart two pages may see one event
SAME_EVENT = timedelta(seconds=60)
# When to ask again: another call is in flight, or a limit holds
BUSY_SECONDS = 5
PAUSED_SECONDS = 60
WINDOWS = ("five_hour", "seven_day")
# The recommendations of a ticker the page's briefing carries, the last ones
PREVIOUS = 5


class EngineError(Exception):
    """Why the engine has no answer, in words for the panel."""


class UnreadableAnswer(Exception):
    """The engine answered something else than what it was asked for."""


@dataclass(frozen=True)
class Window:
    """A subscription's limit window as an answer left it."""

    # 0 to 1
    used: float
    # Unix seconds; None if it wasn't said
    resets_at: float | None


class Engine(Protocol):
    # The model it asks, as the journal notes it
    model: str
    # What the last answer said of the subscription, by window (WINDOWS)
    usage: dict[str, Window]

    async def ask(self, system: str, prompt: str) -> str:
        """The model's answer to prompt, told system. EngineError if it has none."""
        ...


class Briefing(BaseModel):
    """A ticker's market briefing as the page built it; the engine gets it whole."""

    model_config = ConfigDict(extra="allow")

    symbol: str
    # None for a ticker on no chart, which is judged from its holdings
    price: FiniteFloat | None
    # What it lacks, or has stale
    missing: list[str] = []


class Invalidation(BaseModel):
    """What undoes a recommendation: a candle closing on that side of the
    level, a price of the ticker or the VWAP, which moves (spec 70)."""

    level: FiniteFloat | Literal["VWAP"]
    side: Literal["above", "below"]
    label: str


class Level(BaseModel):
    name: str
    price: FiniteFloat


class DetectedSetup(BaseModel):
    """A setup a detector of the page confirmed (spec 70, ADR 0029), with the
    prices the playbook's formulas give it."""

    rule: Literal["E1", "E2", "E3", "E4"]
    direction: Literal["long", "short"]
    level: Level
    # Unix seconds: the close of its confirmation candle
    time: int
    entry: FiniteFloat
    stop: FiniteFloat
    target: FiniteFloat
    invalidation: Invalidation
    regime: Literal["G1", "G2", "N3"] | None


class Wake(BaseModel):
    """One thing that happened to a ticker, as a page saw it."""

    # The same for two pages that saw it
    key: str
    # What the engine is told
    text: str
    # Seconds since the page saw it
    age: float = Field(ge=0)
    # The setup to judge, if that is what happened
    setup: DetectedSetup | None = None


class Wakes(BaseModel):
    briefing: Briefing
    wakes: list[Wake] = Field(min_length=1)


class BenchQuestion(BaseModel):
    """A setup of the test bench to ask about (spec 70): the briefing the page
    would have built at its instant and what the wake would have said."""

    briefing: Briefing
    text: str
    setup: DetectedSetup


class BenchReply(BaseModel):
    """What the engine said of it, as the setup's row keeps it: accept is None
    if it gave no verdict. None with paused, the limit that holds."""

    answer: dict | None
    paused: str | None = None


class Playbook(BaseModel):
    """The playbook's text, as the page shows and saves it. It goes whole with
    every call, so it's held to a size."""

    text: Annotated[str, StringConstraints(max_length=64_000, pattern=r"\S")]


class Exchange(BaseModel):
    """A question of the user's and the companion's answer."""

    question: str
    answer: str


class Question(BaseModel):
    briefing: Briefing
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    # The ticker's earlier ones, which only the page keeps
    earlier: list[Exchange] = []


class Recommendation(BaseModel):
    action: Literal["Wait", "Open Long", "Open Short", "Take partial", "Close", "Move stop"]
    entry: FiniteFloat | None
    stop: FiniteFloat | None
    target: FiniteFloat | None
    invalidation: Invalidation | None
    rule: str
    confidence: Literal["low", "medium", "high"]
    why: str
    # The `contract` of the holding it is about
    holding: str | None = None


class Answer(BaseModel):
    recommendations: list[Recommendation]
    # Why, in a few words, also with none to give
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Judgement(BaseModel):
    """Whether the engine takes a setup it was given."""

    # Its number in the briefing's `setups`
    setup: int
    accept: bool
    confidence: Literal["low", "medium", "high"]
    # Why it takes it or why not
    why: str


class SetupsAnswer(Answer):
    """The answer to a call with setups to judge."""

    setups: list[Judgement]


class Reply(BaseModel):
    """The engine's answer in words, to a question or for the brief."""

    answer: str


class Usage(BaseModel):
    percent: int
    resets_at: float | None


class Status(BaseModel):
    """What the panel counts: the day's automatic calls and the subscription's
    windows, None for one not heard of or reset since."""

    automatic_calls: int
    daily_calls: int
    usage: dict[str, Usage | None]


class Recorded(Recommendation):
    """A recommendation as the page gets it, with its place in the journal;
    None if it couldn't be written there."""

    id: int | None = None
    # A repeat's is its card's, which may be from before it was data: words alone
    invalidation: Invalidation | str | None
    # How many times it has been said; past 1 it repeats a card already made
    # (spec 70), and then when it was last said and first, and the price then
    times: int = 1
    last_time: int | None = None
    since: int | None = None
    price_then: float | None = None


class Analysis(BaseModel):
    """An answer as the page gets it, with the price it was judged at."""

    recommendations: list[Recorded]
    price: float | None
    stale: bool = False
    status: Status


class Told(Reply):
    """A reply as the page gets it."""

    price: float | None
    stale: bool
    status: Status


class Woken(Analysis):
    """What a wake got. With retry_in nothing was asked: the page asks again
    then, with its events unless paused says a limit holds."""

    retry_in: float | None = None
    paused: str | None = None


# How to read the holdings' exits, told in every request
STOPS = """A stop or take profit's `price` is the price of what is held, an option's its premium. A stop with `underlying_at_or_below` or `underlying_at_or_above` instead sells the option once the underlying ticker is there: the holding has a stop, at a price of the ticker and never of the premium. A stop with `trail` is moved by the app behind the price, only in the holding's favour, as `trail` says: a change of its price is not something the user did.
"""

INSTRUCTIONS = f"""You are an intraday trading companion. You only advise: you cannot place, change or cancel orders.
Judge the market briefing strictly by the user's playbook and cite the id of the rule you apply. Never propose a quantity.
The holdings are the account's open positions in the ticker: apply the exit rules to them.
{STOPS}Never invent data the briefing says is missing or stale. Answer in English.
The user reads your words at a glance while trading. `why`: one plain sentence of at most 20 words, the reason first, without repeating the action or the prices you give. `invalidation`: the price condition that undoes the advice, met when a 2 or 5 minute candle closes on `side` of `level`, a price of the ticker or "VWAP"; its `label` is at most 10 words, the condition alone (such as "5m close below 599"), without "Invalid if". null with no price condition.
`reason`: about 12 words saying why you recommend what you do, or nothing (such as "no rule applies: price between levels"). Always give it, with an empty list too.
Your words (why, invalidation, reason) are kept: never say in them a holding's quantity, average price or P&L, nor an execution's price.
`holding`: for Take partial, Close and Move stop, the `contract` of the holding it is about, exactly as `holdings` names it; null otherwise.
`previous_recommendations` are what you already told the user of this ticker, and `executions` what the user did since. Don't repeat advice that still stands, unless the user asked for your view, and don't change it without a rule of the playbook that justifies it.
Give only the prices that apply to the action, entry only for Open Long and Open Short. A Move stop always has its new stop in `stop`, the average price too for break-even.
If no rule applies, recommend nothing: an empty list.
"""

# Told only with setups to judge
JUDGE_SETUPS = """`setups` are entries the code has just confirmed by the playbook's rules, with their prices. Judge each one in your answer's `setups`: its `setup` number, whether you `accept` it, your `confidence` and `why` (one plain sentence of at most 20 words, the reason you take it or reject it). You never change its prices, and you don't repeat it in `recommendations`.
"""

SCHEMA_OF = """
Reply with only a JSON object matching this schema, no code fence:
"""


# What a question and the pre-market brief are told instead
IN_WORDS = f"""You are an intraday trading companion. You only advise: you cannot place, change or cancel orders.
Judge the market briefing by the user's playbook and cite the id of any rule you lean on. Never propose a quantity.
{STOPS}Never invent data the briefing says is missing or stale. Answer in English, whatever language you are asked in, briefly, in plain text.
"""

QUESTION_TASK = """Answer the user's `question`; `earlier_questions` are what they asked of this ticker before.
"""

BRIEF_TASK = """The market has not opened. Give the pre-market brief of the ticker: the key levels, the gamma regime and the plan for the open.
"""


NOTHING_TO_DO = Recommendation(
    action="Wait",
    entry=None,
    stop=None,
    target=None,
    invalidation=None,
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


def _once(wake: Wake) -> bool:
    """Whether what woke it happens once: a setup, S4's hour, an invalidation."""
    return wake.setup is not None or wake.key.startswith((S4, INVALIDATED))


def _kept(wake: Wake) -> str:
    """What the journal says of a wake: an execution's text has the quantity
    and the price, which are not recorded (ADR 0024)."""
    return "an execution" if wake.key.startswith("fill:") else wake.text


# The actions on a holding, which the journal measures against keeping it
ON_A_HOLDING = ("Close", "Take partial", "Move stop")


def _of_holding(recommendation: Recommendation, briefing: Briefing) -> Recommendation:
    """The recommendation with its holding as the briefing names it: none for
    one that isn't about a holding, and the only one there is if it named no
    holding there is."""
    names = [held["contract"] for held in briefing.holdings or []]
    holding = recommendation.holding if recommendation.holding in names else None
    if holding is None and len(names) == 1:
        holding = names[0]
    if recommendation.action not in ON_A_HOLDING:
        holding = None
    return recommendation.model_copy(update={"holding": holding})


def _clock(time: int) -> str:
    return f"{datetime.fromtimestamp(time, ET):%H:%M} ET"


def _as_judged(setups: list[DetectedSetup]) -> list[dict]:
    """The setups as the briefing carries them, numbered for the answer."""
    return [
        {**setup.model_dump(), "setup": number, "time": _clock(setup.time)}
        for number, setup in enumerate(setups, 1)
    ]


def _action_of(setup: DetectedSetup) -> str:
    return "Open Long" if setup.direction == "long" else "Open Short"


def _of_setup(recommendation: Recommendation, setups: list[DetectedSetup]) -> bool:
    """Whether the recommendation is the engine's own of a setup it was given."""
    return any(
        recommendation.action == _action_of(setup) and re.search(rf"\b{setup.rule}\b", recommendation.rule)
        for setup in setups
    )


def _judge(setups: list[DetectedSetup], judgements: list[Judgement]) -> tuple[list[Recommendation], list[str]]:
    """The recommendations of the accepted setups, with the detector's prices,
    and what the call's row says of the rest."""
    said = {one.setup: one for one in judgements}
    accepted, rest = [], []
    for number, setup in enumerate(setups, 1):
        judgement = said.get(number)
        name = f"{setup.rule} {setup.direction}"
        if judgement is None:
            rest.append(f"{name} not judged")
        elif not judgement.accept:
            rest.append(f"{name} rejected: {judgement.why}")
        else:
            accepted.append(
                Recommendation(
                    action=_action_of(setup),
                    entry=setup.entry,
                    stop=setup.stop,
                    target=setup.target,
                    invalidation=setup.invalidation,
                    rule=setup.rule,
                    confidence=judgement.confidence,
                    why=judgement.why,
                )
            )
    return accepted, rest


def _noted(recommendation: Recommendation, recommendation_id: int | None, repeat: dict | None) -> Recorded:
    """The recommendation as the page gets it: one that repeats a card is that
    card's, as the journal holds it."""
    if repeat is None:
        return Recorded(**recommendation.model_dump(), id=recommendation_id)
    return Recorded(
        **{name: repeat[name] for name in Recommendation.model_fields if name != "invalidation"},
        invalidation=read_invalidation(repeat["invalidation"]),
        id=recommendation_id,
        times=repeat["times"],
        last_time=repeat["last_time"],
        since=repeat["time"],
        price_then=repeat["price"],
    )


def _repeated(recommendations: list[Recorded]) -> list[int]:
    return [one.id for one in recommendations if one.times > 1 and one.id is not None]


def _as_recorded(recommendation: Recommendation, briefing: Briefing) -> dict:
    """The recommendation as the journal keeps it, with the exits of the
    holding it is about: a price that is a holding's average price, as a
    break-even stop is, is not recorded (ADR 0024), only that the holding had
    an exit there."""
    averages = [held["average_price"] for held in briefing.holdings or []]

    def unless_average(price: float | None) -> float | None:
        if price is not None and any(abs(price - average) < 0.01 for average in averages):
            return None
        return price

    kept = recommendation.model_dump()
    for name in ("entry", "stop", "target"):
        kept[name] = unless_average(kept[name])
    condition = kept["invalidation"]
    # Its label says the price too, so all of it goes
    if condition and condition["level"] != "VWAP" and unless_average(condition["level"]) is None:
        kept["invalidation"] = None
    named = [held for held in briefing.holdings or [] if held["contract"] == recommendation.holding]
    followed = exits_followed(named or briefing.holdings, briefing.price)
    if recommendation.action in ON_A_HOLDING and followed:
        exits = {f"held_{name}": followed[name] for name in ("stop", "target")}
        recorded = {name: unless_average(price) for name, price in exits.items()}
        kept |= recorded | {
            "held_side": followed["side"],
            "held_option": followed["option"],
            "held_premium": followed["premium"],
            "held_at_average": recorded != exits,
        }
    return kept


class Companion:
    """Asks the engine one call at a time. What the user asks for is always
    asked; what wakes it by itself is held to the limits in the settings."""

    def __init__(
        self,
        engine: Engine,
        playbook: Path,
        account: Callable[[], dict | None],
        limits: Callable[[], Config],
        now: Callable[[], datetime],
        journal: Journal,
        trails: Callable[[], list[dict]] = lambda: [],
    ):
        self.journal = journal
        # The connected account's Managed Trails, as the pages see them
        self.trails = trails
        self.engine = engine
        self.playbook = playbook
        self.account = account
        self.limits = limits
        self.now = now
        self._calling = asyncio.Lock()
        # When each ticker was last asked about by itself, and what each
        # event was last answered
        self._asked: dict[str, datetime] = {}
        self._served: dict[tuple[str, str], datetime] = {}
        # The calls that have failed on each thing that happens once
        self._failed: dict[tuple[str, str], int] = {}

    async def status(self) -> Status:
        return Status(
            automatic_calls=await self.journal.automatic_calls(),
            daily_calls=self.limits().companion_daily_calls,
            usage={name: self._usage(name) for name in WINDOWS},
        )

    def _usage(self, name: str) -> Usage | None:
        window = self.engine.usage.get(name)
        if window is None or (window.resets_at is not None and self.now().timestamp() >= window.resets_at):
            return None
        return Usage(percent=round(window.used * 100), resets_at=window.resets_at)

    async def analyze(self, briefing: Briefing) -> Analysis:
        received = self.now()
        account_only = briefing.price is None
        briefing = self._with_holdings(briefing)
        woken_by = str((briefing.model_extra or {}).get("woken_by") or "")
        async with self._calling:
            briefing, executed = await self._with_executions(briefing)
            call_id, answer, latency = await self._call(
                briefing, received, woken_by, self._recommend(briefing), asked=True
            )
            stale = self._stale(received)
            # What the user asks for always gets an answer
            recommended = [_of_holding(one, briefing) for one in answer.recommendations] or [NOTHING_TO_DO]
            recommendations = await self._record(
                recommended,
                briefing,
                received,
                executed,
                woken_by=woken_by,
                call_id=call_id,
                stale=stale,
                account_only=account_only,
            )
            await self.journal.finish_call(
                call_id,
                latency=latency,
                recommendations=len(recommended),
                reason=answer.reason,
                repeated=_repeated(recommendations),
            )
        return Analysis(
            recommendations=recommendations,
            price=briefing.price,
            stale=stale,
            status=await self.status(),
        )

    async def ask(self, asked: Question) -> Told:
        earlier = [exchange.model_dump() for exchange in asked.earlier]
        briefing = asked.briefing.model_copy(update={"question": asked.question, "earlier_questions": earlier})
        return await self._in_words(QUESTION_TASK, briefing)

    async def premarket(self, briefing: Briefing) -> Told:
        return await self._in_words(BRIEF_TASK, briefing)

    async def _in_words(self, task: str, briefing: Briefing) -> Told:
        received = self.now()
        briefing = self._with_holdings(briefing)
        woken_by = str((briefing.model_extra or {}).get("woken_by") or "")
        async with self._calling:
            briefing, _ = await self._with_executions(briefing)
            asking = self._ask(IN_WORDS + task + SCHEMA_OF, briefing.model_dump_json(), Reply)
            call_id, reply, latency = await self._call(
                briefing, received, woken_by, asking, asked=True, in_words=True
            )
        await self.journal.finish_call(call_id, latency=latency)
        stale = self._stale(received)
        return Told(answer=reply.answer, price=briefing.price, stale=stale, status=await self.status())

    async def wake(self, woken: Wakes) -> Woken:
        """The answer to what happened to a ticker, if the limits allow a call."""
        received = self.now()
        briefing = self._with_holdings(woken.briefing)
        symbol = briefing.symbol
        # Read before looking at what is held below: nothing is awaited from
        # there to the call, so two wakes can't pass the same limit
        status = await self.status()

        def not_asked(retry_in: float | None = None, paused: str | None = None) -> Woken:
            return Woken(
                recommendations=[], price=briefing.price, status=status, retry_in=retry_in, paused=paused
            )

        events = [wake for wake in woken.wakes if wake.key != REVIEW and not self._answered(symbol, wake, received)]
        setups = [wake.setup for wake in events if wake.setup]
        review = next((wake for wake in woken.wakes if wake.key == REVIEW), None)
        # Answered to another page already, or nothing to judge it from
        if not events and not review or briefing.price is None and not briefing.holdings:
            return not_asked()
        limits = self.limits()
        if status.automatic_calls >= limits.companion_daily_calls:
            return not_asked(PAUSED_SECONDS, f"Daily limit of {limits.companion_daily_calls} automatic calls reached")
        used = self._usage("five_hour")
        if used is not None and used.percent >= limits.companion_max_usage_percent:
            return not_asked(PAUSED_SECONDS, f"Automatic calls paused: {used.percent}% of the 5-hour window used")
        minutes = limits.companion_min_interval_minutes if events else limits.companion_review_minutes
        if symbol in self._asked:
            wait = (self._asked[symbol] + timedelta(minutes=minutes) - received).total_seconds()
            if wait > 0:
                return not_asked(wait)
        if self._calling.locked():
            return not_asked(BUSY_SECONDS)

        self._asked[symbol] = received
        for wake in events:
            self._served[symbol, wake.key] = received
        what = "; ".join(wake.text for wake in events or [review])
        kept = "; ".join(_kept(wake) for wake in events or [review])
        async with self._calling:
            briefing, executed = await self._with_executions(briefing)
            update = {"woken_by": what}
            if setups:
                update["setups"] = _as_judged(setups)
            asking = self._recommend(briefing.model_copy(update=update), judging=bool(setups))
            try:
                call_id, answer, latency = await self._call(briefing, received, kept, asking, asked=False)
            except BaseException:
                self._unserve((symbol, wake.key) for wake in events if _once(wake))
                raise
            stale = self._stale(received)
            # By itself it says nothing unless there is something to do; a Wait
            # it judged by a rule is kept with the call
            judged = [
                _of_holding(r, briefing)
                for r in answer.recommendations
                if r.rule.strip() and not _of_setup(r, setups)
            ]
            to_do = [r for r in judged if r.action != "Wait"]
            accepted, rest = _judge(setups, answer.setups if setups else [])
            # A setup is a trade of its own: never the repeat of an earlier card
            new = range(len(to_do), len(to_do) + len(accepted))
            to_do += accepted
            recommendations = await self._record(
                to_do,
                briefing,
                received,
                executed,
                woken_by=kept,
                call_id=call_id,
                stale=stale,
                account_only=woken.briefing.price is None,
                new=new,
            )
            await self.journal.finish_call(
                call_id,
                latency=latency,
                recommendations=len(to_do),
                reason="; ".join([answer.reason, *rest]),
                waits=[_as_recorded(r, briefing) for r in judged if r.action == "Wait"],
                repeated=_repeated(recommendations),
            )
        return Woken(
            recommendations=recommendations,
            price=briefing.price,
            stale=stale,
            status=await self.status(),
        )

    async def judge(self, asked: BenchQuestion) -> BenchReply:
        """The engine's verdict on a setup of the test bench (spec 70), asked
        as a live wake is. The user asked for it, so its row doesn't count for
        the day's automatic calls, but the 5-hour window holds it. It makes no
        card."""
        received = self.now()
        limits = self.limits()
        async with self._calling:
            used = self._usage("five_hour")
            if used is not None and used.percent >= limits.companion_max_usage_percent:
                return BenchReply(answer=None, paused=f"{used.percent}% of the 5-hour window used")
            # Nothing of the account: the bench's setups are of past sessions
            briefing = asked.briefing.model_copy(
                update={
                    "holdings": [],
                    "executions": [],
                    "woken_by": asked.text,
                    "setups": _as_judged([asked.setup]),
                }
            )
            asking = self._recommend(briefing, judging=True)
            try:
                call_id, answer, latency = await self._call(
                    briefing, received, asked.text, asking, asked=True, bench=True
                )
            except UnreadableAnswer as error:
                return BenchReply(answer={"accept": None, "reason": str(error)})
            await self.journal.finish_call(call_id, latency=latency, reason=answer.reason)
        verdict = next((one for one in answer.setups if one.setup == 1), None)
        said = {"accept": None} if verdict is None else verdict.model_dump(exclude={"setup"})
        return BenchReply(answer={**said, "reason": answer.reason})

    async def _call[A](
        self,
        briefing: Briefing,
        received: datetime,
        woken_by: str,
        asking: Awaitable[A],
        *,
        asked: bool,
        in_words: bool = False,
        bench: bool = False,
    ) -> tuple[int | None, A, float]:
        """Make a call, its row written before the engine is asked: the row's
        id, the answer and the seconds it took. One that fails is noted in the
        row; finishing the row of the rest is the caller's."""
        call_id = await self.journal.start_call(
            symbol=briefing.symbol,
            price=briefing.price,
            at=received,
            woken_by=woken_by,
            model=self.engine.model,
            asked=asked,
            in_words=in_words,
            bench=bench,
        )
        asked_at = self.now()
        try:
            answer = await asking
        except Exception as error:
            await self.journal.finish_call(call_id, latency=self._since(asked_at), error=str(error))
            raise
        return call_id, answer, self._since(asked_at)

    def _since(self, instant: datetime) -> float:
        return (self.now() - instant).total_seconds()

    async def _record(
        self,
        recommendations: list[Recommendation],
        briefing: Briefing,
        received: datetime,
        executed: list[int] | None,
        **noted,
    ) -> list[Recorded]:
        written = await self.journal.record(
            [_as_recorded(one, briefing) for one in recommendations],
            symbol=briefing.symbol,
            price=briefing.price,
            at=received,
            model=self.engine.model,
            executed=executed,
            **noted,
        )
        return [_noted(one, i, row) for one, (i, row) in zip(recommendations, written, strict=True)]

    async def _with_executions(self, briefing: Briefing) -> tuple[Briefing, list[int] | None]:
        """The briefing with the ticker's executions since the oldest of the
        recommendations it carries, and the times of the day's ones; None if
        they can't be read."""
        executions = await self.journal.executions()
        if executions is None:
            missing = [*briefing.missing, "Executions: not available"]
            return briefing.model_copy(update={"executions": None, "missing": missing}), None
        executions = executions_of(executions, briefing.symbol)
        since = await self.journal.first_of_the_last(briefing.symbol, PREVIOUS)
        told = [as_told(one) for one in executions if since is not None and one["time"] >= since]
        return briefing.model_copy(update={"executions": told}), [one["time"] for one in executions]

    def _answered(self, symbol: str, wake: Wake, now: datetime) -> bool:
        served = self._served.get((symbol, wake.key))
        # What happens once is answered once, however late another page tells of it
        return served is not None and (_once(wake) or served >= now - timedelta(seconds=wake.age) - SAME_EVENT)

    def _unserve(self, events: Iterable[tuple[str, str]]):
        """What happens once, unanswered by a failed call, may be asked about
        again, until MAX_TRIES calls have failed on it."""
        for event in events:
            self._failed[event] = self._failed.get(event, 0) + 1
            if self._failed[event] < MAX_TRIES:
                del self._served[event]

    def _stale(self, since: datetime) -> bool:
        return (self.now() - since).total_seconds() > STALE_SECONDS

    def _with_holdings(self, briefing: Briefing) -> Briefing:
        """The briefing with the ticker's holdings, whatever the page put there."""
        holdings = holdings_of(self.account(), briefing.symbol, self.trails())
        missing = list(briefing.missing)
        if holdings is None:
            missing.append("Holdings: not available, so do not assume there are none")
        price = briefing.price
        if price is None:
            shares = (h["price"] for h in holdings or [] if h["contract"] == f"{briefing.symbol} shares")
            price = next(shares, None)
        briefing = briefing.model_copy(update={"holdings": holdings, "missing": missing, "price": price})
        # The setups to judge are only those of the wakes
        briefing.model_extra.pop("setups", None)
        return briefing

    async def _recommend(self, briefing: Briefing, *, judging: bool = False) -> Answer:
        instructions, shape = (INSTRUCTIONS + JUDGE_SETUPS, SetupsAnswer) if judging else (INSTRUCTIONS, Answer)
        return await self._ask(instructions + SCHEMA_OF, briefing.model_dump_json(), shape)

    async def _ask[A: BaseModel](self, instructions: str, prompt: str, shape: type[A]) -> A:
        """The engine's answer to prompt, told instructions, the schema of
        shape and the playbook; UnreadableAnswer if it isn't of that shape."""
        system = f"{instructions}{json.dumps(shape.model_json_schema())}\n\n{self.read_playbook()}"
        text = await self.engine.ask(system, prompt)
        try:
            return shape.model_validate_json(_unfenced(text))
        except ValidationError as error:
            # Only what is wrong with it: what it said may carry the holdings
            wrong = [(one["type"], one["loc"]) for one in error.errors()]
            log.warning("The companion's answer couldn't be read: %s", wrong)
            raise UnreadableAnswer("The companion's answer couldn't be read") from None

    def read_playbook(self) -> str:
        """The user's playbook, read again at each call."""
        try:
            if not self.playbook.exists():
                self.playbook.parent.mkdir(parents=True, exist_ok=True)
                self.playbook.write_bytes(DEFAULT_PLAYBOOK.read_bytes())
            return self.playbook.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as error:
            raise EngineError(f"The playbook couldn't be read: {error}") from error

    def write_playbook(self, text: str):
        """Replaces the user's playbook; the next call reads it."""
        partial = self.playbook.with_name(f"{self.playbook.name}.tmp")
        try:
            self.playbook.parent.mkdir(parents=True, exist_ok=True)
            partial.write_text(text, encoding="utf-8")
            partial.replace(self.playbook)
        except OSError as error:
            raise EngineError(f"The playbook couldn't be saved: {error}") from error
