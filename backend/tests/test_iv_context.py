"""IV Rank and IV / HV of an underlying, from IB's daily volatility bars."""

import asyncio
from datetime import date, timedelta

import pytest
from conftest import until, warnings
from ib_async import BarData, Stock

from src.iv_context import IvContext, IvHistory

SPY = Stock("SPY", "SMART", "USD", conId=1)


def daily(*closes: float, flat: tuple[int, ...] = ()) -> list[BarData]:
    """Daily bars with those closes, oldest first, each with a range of its
    own but the ones at flat, of a single value."""
    return [
        BarData(
            date=date(2026, 1, 1) + timedelta(days=day),
            open=close,
            high=close if day in flat else close * 1.01,
            low=close if day in flat else close * 0.99,
            close=close,
        )
        for day, close in enumerate(closes)
    ]


def volatility(ib, iv: list[float], hv: list[float], symbol: str = "SPY"):
    ib.volatility_bars[symbol, "OPTION_IMPLIED_VOLATILITY"] = daily(*iv)
    ib.volatility_bars[symbol, "HISTORICAL_VOLATILITY"] = daily(*hv)


@pytest.fixture
def history(ib, clock):
    return IvHistory(ib, now=clock.now)


async def connect(ib):
    await ib.connectAsync("127.0.0.1", 7497, 11, 1)


async def reconnect(ib):
    """The connection ends, if connected, and a new one is made."""
    ib.drop()
    await connect(ib)


async def test_the_iv_rank_places_the_last_iv_within_the_years(ib, history):
    volatility(ib, iv=[0.10, 0.30, 0.25], hv=[0.20])

    context = await history.of(SPY)

    assert context.iv == 0.25
    assert context.rank == pytest.approx(0.75)
    [asked] = [
        r for r in ib.historical_requests if r.whatToShow == "OPTION_IMPLIED_VOLATILITY"
    ]
    assert (asked.durationStr, asked.barSizeSetting, asked.useRTH) == ("1 Y", "1 day", True)


async def test_a_year_of_one_iv_has_a_rank_of_0(ib, history):
    volatility(ib, iv=[0.20, 0.20], hv=[0.20])

    assert (await history.of(SPY)).rank == 0


async def test_iv_over_hv_is_the_last_iv_over_the_last_hv(ib, history):
    volatility(ib, iv=[0.10, 0.30], hv=[0.50, 0.20])

    context = await history.of(SPY)

    assert context.hv == 0.20
    assert context.ratio == pytest.approx(1.5)


@pytest.mark.parametrize("hv", [0.0, -1.0, float("nan")])
async def test_without_a_positive_hv_there_is_no_ratio(ib, history, hv):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20, hv])

    context = await history.of(SPY)

    assert (context.hv, context.ratio) == (None, None)
    assert context.rank == 1


async def test_without_iv_history_there_is_no_context_but_the_hv(ib, history):
    volatility(ib, iv=[], hv=[0.20])

    assert await history.of(SPY) == IvContext(hv=0.20)


async def test_without_hv_history_there_is_still_a_rank(ib, history):
    volatility(ib, iv=[0.10, 0.30], hv=[])

    assert await history.of(SPY) == IvContext(rank=1.0, iv=0.30)


async def test_bars_without_a_figure_do_not_count(ib, history):
    # IB sends -1 for what it doesn't have
    volatility(ib, iv=[-1.0, 0.10, float("nan"), 0.30, 0.25], hv=[0.25])

    assert (await history.of(SPY)).rank == pytest.approx(0.75)


async def test_a_past_day_of_a_single_value_is_out_of_the_years_range(ib, history):
    # QQQ's 30 Nov 2026: 125.9 % all day, between days of 24 to 33 %
    volatility(ib, iv=[], hv=[0.20])
    bars = daily(0.10, 1.259, 0.30, 0.02, 0.25, flat=(1, 3))
    ib.volatility_bars["SPY", "OPTION_IMPLIED_VOLATILITY"] = bars

    assert (await history.of(SPY)).rank == pytest.approx(0.75)


async def test_the_iv_now_counts_even_as_a_single_value(ib, history):
    # Just opened: one figure so far, over every day's
    bars = daily(0.10, 0.20, 0.30, 0.40, flat=(3,))
    ib.volatility_bars["SPY", "OPTION_IMPLIED_VOLATILITY"] = bars

    context = await history.of(SPY)

    assert (context.iv, context.rank) == (0.40, 1)


async def test_where_most_days_are_of_a_single_value_they_all_count(ib, history):
    bars = daily(0.10, 0.30, 0.20, 0.25, flat=(0, 1, 2))
    ib.volatility_bars["SPY", "OPTION_IMPLIED_VOLATILITY"] = bars

    assert (await history.of(SPY)).rank == pytest.approx(0.75)


@pytest.mark.parametrize("what", ["OPTION_IMPLIED_VOLATILITY", "HISTORICAL_VOLATILITY"])
@pytest.mark.parametrize("failure", ["unanswered", "failed"])
async def test_a_history_ib_does_not_give_only_loses_its_measure(
    ib, history, quick_answers, caplog, what, failure
):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    if failure == "unanswered":
        ib.unanswered_volatility.add(what)
    else:
        ib.volatility_errors[what] = ConnectionError("Socket disconnect")

    context = await history.of(SPY)

    if what == "HISTORICAL_VOLATILITY":
        assert context == IvContext(rank=1.0, iv=0.30)
    else:
        assert context == IvContext(hv=0.20)
    [warning] = warnings(caplog)
    assert f"the {what} history of SPY" in warning


async def test_a_context_is_kept_for_an_hour(ib, history, clock):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    first = await history.of(SPY)
    volatility(ib, iv=[0.10, 0.30, 0.20], hv=[0.20])

    clock.advance(3599)
    assert await history.of(SPY) == first
    assert len(ib.historical_requests) == 2

    clock.advance(1)
    assert (await history.of(SPY)).rank == pytest.approx(0.5)
    assert len(ib.historical_requests) == 4


async def test_each_underlying_has_its_own_context(ib, history):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    volatility(ib, iv=[0.30, 0.10], hv=[0.20], symbol="QQQ")

    assert (await history.of(SPY)).rank == 1
    assert (await history.of(Stock("QQQ", "SMART", "USD", conId=2))).rank == 0


@pytest.mark.parametrize(
    "lack", ["no bars", "no iv", "no hv", "failed", "unanswered"]
)
async def test_an_answer_missing_a_measure_is_kept_for_a_minute(
    ib, history, clock, quick_answers, lack
):
    # IB answers an error (pacing, no subscription) with no bars: kept an hour
    # it would leave the filter off; asked at each order, it would be waited for
    if lack != "no bars":
        volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    if lack == "no iv":
        ib.volatility_bars["SPY", "OPTION_IMPLIED_VOLATILITY"] = []
    if lack == "no hv":
        ib.volatility_bars["SPY", "HISTORICAL_VOLATILITY"] = []
    if lack == "failed":
        ib.volatility_errors["HISTORICAL_VOLATILITY"] = ConnectionError("Socket disconnect")
    if lack == "unanswered":
        ib.unanswered_volatility.add("HISTORICAL_VOLATILITY")
    first = await history.of(SPY)
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    ib.volatility_errors.clear()
    ib.unanswered_volatility.clear()

    clock.advance(59)
    assert await history.of(SPY) == first
    assert len(ib.historical_requests) == 2

    clock.advance(1)
    assert (await history.of(SPY)).ratio == pytest.approx(1.5)
    assert len(ib.historical_requests) == 4


async def test_a_reconnection_forgets_what_was_kept(ib, history):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    await connect(ib)
    await history.of(SPY)
    volatility(ib, iv=[0.30, 0.10], hv=[0.20])

    await reconnect(ib)

    assert (await history.of(SPY)).rank == 0


async def test_calls_at_once_share_one_request(ib, history):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    ib.history_answer = asyncio.Event()
    calls = [asyncio.create_task(history.of(SPY)) for _ in range(3)]
    await until(lambda: ib.historical_requests)
    # One caller giving up doesn't cancel the request for the others
    calls[0].cancel()

    ib.history_answer.set()
    contexts = await asyncio.gather(*calls[1:])

    assert [context.rank for context in contexts] == [1, 1]
    assert len(ib.historical_requests) == 2


async def test_an_answer_to_the_connection_before_is_not_kept(ib, history):
    volatility(ib, iv=[0.10, 0.30], hv=[0.20])
    ib.history_answer = asyncio.Event()
    await connect(ib)
    asked_before = asyncio.create_task(history.of(SPY))
    await until(lambda: len(ib.historical_requests) == 2)

    await reconnect(ib)
    asked_after = asyncio.create_task(history.of(SPY))
    await until(lambda: len(ib.historical_requests) == 4)
    ib.history_answer.set()
    await asyncio.gather(asked_before, asked_after)
    # The one asked after is what was kept
    await history.of(SPY)

    assert len(ib.historical_requests) == 4
