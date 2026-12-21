"""The test bench's results (spec 70): each run of frontend/scripts/bench.ts and
its setups, in tables of their own, apart from the companion's journal."""

from typing import Literal

from pydantic import BaseModel, FiniteFloat


class Setup(BaseModel):
    """A setup of a run: what the detector confirmed and what it gave, in R."""

    symbol: str
    session_date: str
    rule: str
    direction: Literal["long", "short"]
    # Unix seconds, the close of its confirmation candle
    time: int
    level_name: str
    level_price: FiniteFloat
    entry: FiniteFloat
    stop: FiniteFloat
    target: FiniteFloat | None
    regime: str | None
    # The N rules that keep it from being confirmed, with why
    blocked: list[str]
    # Confirmed again while the same trade was open: not counted
    repeated: bool
    # None with no time left to trade it
    result_r: FiniteFloat | None
    mfe_r: FiniteFloat | None
    mae_r: FiniteFloat | None
    first_touch: str | None
    ended: str | None
    exit_time: int | None


class Run(BaseModel):
    playbook: str
    # The playbook's numbers a run changed, and its chart's interval
    variants: dict[str, float | str]
    # The model asked, or none
    engine: str | None
    tickers: list[str]
    # "QQQ 2026-12-16"
    sessions: list[str]
    # What each session had no data for, by session
    missing: dict[str, list[str]]
    setups: list[Setup]
