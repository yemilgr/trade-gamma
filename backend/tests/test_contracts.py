"""Resolving the ticker typed in the UI to the underlying contract IB knows,
and the option contracts of its strike window."""

import asyncio
from collections import defaultdict
from datetime import date, datetime

import pytest
from conftest import option_chain, warnings

from src.answers import NoAnswer
from src.contracts import RELIST_SECONDS, Contracts, UnknownTicker, expiration_of
from src.models import ET

SESSION = date(2026, 10, 22)


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


def listed(options) -> list[tuple[str, float, str]]:
    """(expiration, strike, right) of each option, in that order."""
    return sorted((o.lastTradeDateOrContractMonth, o.strike, o.right) for o in options)


def classes_by_expiration(options) -> dict[date, set[str]]:
    """The trading classes of the options expiring on each date."""
    classes = defaultdict(set)
    for option in options:
        classes[expiration_of(option)].add(option.tradingClass)
    return dict(classes)


def index_chain(symbol: str, pm_class: str) -> list:
    """An index's option chain: its PM-settled series, and its monthlies,
    settled at the open of the 3rd Friday (20 Nov 2026). IB dates those by
    their last trading day, the Thursday before."""
    return [
        option_chain(pm_class, ["20261118", "20261119", "20261120", "20261123"], [6000]),
        option_chain(symbol, ["20261119", "20261217"], [6000]),
    ]


SPX_CHAIN = index_chain("SPX", "SPXW")


@pytest.mark.parametrize("typed, symbol", [("spy", "SPY"), ("AAPL", "AAPL")], ids=["etf", "stock"])
async def test_a_stock_or_etf_resolves_to_a_smart_routed_usd_stock(contracts, typed, symbol):
    contract = await contracts.underlying(typed)

    assert (contract.secType, contract.symbol) == ("STK", symbol)
    assert (contract.exchange, contract.currency) == ("SMART", "USD")
    assert contract.conId


@pytest.mark.parametrize(
    "typed, symbol, exchange",
    [("spx", "SPX", "CBOE"), ("NDX", "NDX", "NASDAQ"), ("RUT", "RUT", "RUSSELL")],
)
async def test_spx_ndx_and_rut_resolve_to_their_index(contracts, typed, symbol, exchange):
    contract = await contracts.underlying(typed)

    assert (contract.secType, contract.symbol) == ("IND", symbol)
    assert (contract.exchange, contract.currency) == (exchange, "USD")
    assert contract.conId


# As IB writes them, but for a half day on the 23rd
SPY_HOURS = "20261022:0930-20261022:1600;20261023:0930-20261023:1300;20261024:CLOSED"


@pytest.mark.parametrize(
    "now, open",
    [
        (datetime(2026, 10, 22, 9, 29, tzinfo=ET), False),
        (datetime(2026, 10, 22, 9, 30, tzinfo=ET), True),
        (datetime(2026, 10, 22, 15, 59, tzinfo=ET), True),
        (datetime(2026, 10, 22, 16, 0, tzinfo=ET), False),
        (datetime(2026, 10, 23, 12, 59, tzinfo=ET), True),
        (datetime(2026, 10, 23, 13, 0, tzinfo=ET), False),
        (datetime(2026, 10, 24, 12, 0, tzinfo=ET), False),
    ],
    ids=["before-open", "open", "last-minute", "close", "half-day", "half-day-close", "closed"],
)
async def test_regular_hours_are_those_ib_lists_for_the_underlying(contracts, ib, now, open):
    ib.liquid_hours["SPY"] = SPY_HOURS
    spy = await contracts.underlying("SPY")

    assert await contracts.in_regular_hours(spy, now) is open


async def test_regular_hours_are_fetched_once_per_session(contracts, ib):
    ib.liquid_hours["SPY"] = SPY_HOURS
    spy = await contracts.underlying("SPY")
    await contracts.in_regular_hours(spy, datetime(2026, 10, 22, 10, 0, tzinfo=ET))
    await contracts.in_regular_hours(spy, datetime(2026, 10, 22, 16, 0, tzinfo=ET))
    asked = len(ib.contract_details_requests)

    await contracts.in_regular_hours(spy, datetime(2026, 10, 23, 10, 0, tzinfo=ET))

    assert asked == 1
    assert len(ib.contract_details_requests) == 2


@pytest.mark.parametrize(
    "now, session",
    [
        (datetime(2026, 10, 22, 10, 0, tzinfo=ET), date(2026, 10, 22)),
        (datetime(2026, 10, 22, 21, 30, tzinfo=ET), date(2026, 10, 22)),
        # Before the open, the one before is still the session: the 1st
        # expiration changes at the open, not at the close or at midnight
        (datetime(2026, 10, 23, 0, 30, tzinfo=ET), date(2026, 10, 22)),
        (datetime(2026, 10, 23, 8, 0, tzinfo=ET), date(2026, 10, 22)),
        (datetime(2026, 10, 23, 9, 30, tzinfo=ET), date(2026, 10, 23)),
        (datetime(2026, 10, 24, 12, 0, tzinfo=ET), date(2026, 10, 23)),
        (datetime(2026, 10, 26, 8, 0, tzinfo=ET), date(2026, 10, 23)),
    ],
    ids=["open", "after-close", "after-midnight", "pre-market", "next-open", "saturday", "monday"],
)
async def test_the_session_changes_at_the_open_not_at_the_close(contracts, ib, now, session):
    ib.liquid_hours["SPY"] = SPY_HOURS
    spy = await contracts.underlying("SPY")

    assert await contracts.session(spy, now) == session


async def test_the_session_is_the_date_in_new_york_where_ib_lists_no_hours(contracts, ib):
    spy = await contracts.underlying("SPY")

    assert await contracts.session(spy, datetime(2026, 10, 22, 21, 30, tzinfo=ET)) == SESSION


async def test_a_ticker_ib_does_not_recognise_is_unknown(contracts, ib):
    ib.unknown_symbols.add("ZZZZ")

    with pytest.raises(UnknownTicker, match="ZZZZ"):
        await contracts.underlying("ZZZZ")


async def test_the_options_are_the_first_two_expirations_on_or_after_the_session(
    contracts, ib
):
    ib.option_chains["SPY"] = [
        option_chain("SPY", ["20261021", "20261022", "20261023", "20261026"], [100]),
    ]
    spy = await contracts.underlying("SPY")

    window = await contracts.options(spy, spot=100, session=SESSION)

    assert listed(window.contracts) == [
        ("20261022", 100, "C"),
        ("20261022", 100, "P"),
        ("20261023", 100, "C"),
        ("20261023", 100, "P"),
    ]
    assert window.expirations == [date(2026, 10, 22), date(2026, 10, 23)]


async def test_only_the_chains_smart_entries_on_100_shares_count(contracts, ib):
    ib.option_chains["SPY"] = [
        option_chain("SPY", ["20261023", "20261026"], [100]),
        # On one exchange only, and options on 10 shares
        option_chain("SPY", ["20261022"], [100], exchange="CBOE"),
        option_chain("SPY7", ["20261022", "20261023"], [100], multiplier="10"),
    ]
    spy = await contracts.underlying("SPY")

    window = await contracts.options(spy, spot=100, session=SESSION)

    assert listed(window.contracts) == [
        ("20261023", 100, "C"),
        ("20261023", 100, "P"),
        ("20261026", 100, "C"),
        ("20261026", 100, "P"),
    ]


async def test_the_options_are_those_within_the_strike_window_of_the_spot(contracts, ib):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], list(range(90, 111)))]
    spy = await contracts.underlying("SPY")

    window = await contracts.options(spy, spot=100, session=SESSION)

    # ±3% of 100
    assert sorted({o.strike for o in window.contracts}) == [97, 98, 99, 100, 101, 102, 103]


async def test_strikes_ib_has_no_contract_for_on_an_expiration_are_left_out(contracts, ib):
    # The chain's strikes are those of all its expirations together
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [99, 99.5, 100])]
    ib.unlisted_options.add(("20261022", 99.5))
    spy = await contracts.underlying("SPY")

    window = await contracts.options(spy, spot=100, session=SESSION)

    assert {(o.lastTradeDateOrContractMonth, o.strike) for o in window.contracts} == {
        ("20261022", 99),
        ("20261022", 100),
        ("20261023", 99),
        ("20261023", 99.5),
        ("20261023", 100),
    }


async def test_the_contracts_are_fetched_once_per_session_in_twice_the_window(
    contracts, ib
):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], list(range(80, 121)))]
    spy = await contracts.underlying("SPY")
    await contracts.options(spy, spot=100, session=SESSION)
    asked = len(ib.contract_details_requests)

    # Its window, 98.94 to 105.06, is within the band fetched at 100 (±6%)
    window = await contracts.options(spy, spot=102, session=SESSION)

    assert len(ib.contract_details_requests) == asked
    assert sorted({o.strike for o in window.contracts}) == [99, 100, 101, 102, 103, 104, 105]


async def test_a_spot_whose_window_reaches_past_the_band_fetches_a_new_band(contracts, ib):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], list(range(80, 121)))]
    spy = await contracts.underlying("SPY")
    await contracts.options(spy, spot=100, session=SESSION)
    asked = len(ib.contract_details_requests)

    # Its window, 101.85 to 108.15, reaches past the band fetched at 100 (±6%)
    window = await contracts.options(spy, spot=105, session=SESSION)

    assert len(ib.contract_details_requests) > asked
    assert sorted({o.strike for o in window.contracts}) == [102, 103, 104, 105, 106, 107, 108]


async def test_the_next_session_fetches_its_own_contracts(contracts, ib):
    ib.option_chains["SPY"] = [
        option_chain("SPY", ["20261022", "20261023", "20261026"], [100]),
    ]
    spy = await contracts.underlying("SPY")
    await contracts.options(spy, spot=100, session=SESSION)

    window = await contracts.options(spy, spot=100, session=date(2026, 10, 23))

    assert {o.lastTradeDateOrContractMonth for o in window.contracts} == {"20261023", "20261026"}


@pytest.mark.parametrize("symbol, pm_class", [("SPX", "SPXW"), ("NDX", "NDXP"), ("RUT", "RUTW")])
async def test_an_indexs_monthlies_expire_with_the_pm_series_of_the_day_after_ibs_date(
    contracts, ib, symbol, pm_class
):
    ib.option_chains[symbol] = index_chain(symbol, pm_class)
    index = await contracts.underlying(symbol)

    window = await contracts.options(index, spot=6000, session=date(2026, 11, 19))

    assert window.expirations == [date(2026, 11, 19), date(2026, 11, 20)]
    assert classes_by_expiration(window.contracts) == {
        date(2026, 11, 19): {pm_class},
        date(2026, 11, 20): {symbol, pm_class},
    }


async def test_on_the_day_an_indexs_monthlies_expire_only_its_pm_series_does(contracts, ib):
    # They stopped trading the day before
    ib.option_chains["SPX"] = SPX_CHAIN
    spx = await contracts.underlying("SPX")

    window = await contracts.options(spx, spot=6000, session=date(2026, 11, 20))

    assert classes_by_expiration(window.contracts) == {
        date(2026, 11, 20): {"SPXW"},
        date(2026, 11, 23): {"SPXW"},
    }


async def test_an_indexs_options_of_other_trading_classes_are_left_out(contracts, ib):
    # IB also lists SPXO on SMART, with a single strike
    ib.option_chains["SPX"] = [*SPX_CHAIN, option_chain("SPXO", ["20261119"], [6000])]
    spx = await contracts.underlying("SPX")

    window = await contracts.options(spx, spot=6000, session=date(2026, 11, 19))

    assert {option.tradingClass for option in window.contracts} == {"SPX", "SPXW"}


async def test_a_ticker_without_options_has_none_to_profile(contracts, ib):
    spy = await contracts.underlying("BRK A")

    with pytest.raises(UnknownTicker, match="BRK A has no options"):
        await contracts.options(spy, spot=100, session=SESSION)


async def test_an_expiration_ib_failed_to_list_is_asked_for_again_next_time(contracts, ib):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [100])]
    ib.contract_details_errors = 1
    spy = await contracts.underlying("SPY")
    first = await contracts.options(spy, spot=100, session=SESSION)

    second = await contracts.options(spy, spot=100, session=SESSION)

    # The call and put of the expiration listed
    assert len(first.contracts) == 2
    assert len(second.contracts) == 4


# IB never answering a request (docs/SPEC.md §11.16): each has ANSWER_SECONDS


@pytest.fixture
def contracts_at(ib, clock):
    """Contracts on the test's clock."""
    return Contracts(ib, strike_window_pct=3, em_multiple=2, now=clock.now)


async def test_an_expiration_ib_never_finishes_listing_is_in_the_window_without_contracts(
    contracts_at, ib, quick_answers, caplog
):
    ib.option_chains["QQQ"] = [option_chain("QQQ", ["20261030", "20261102"], [100])]
    ib.unanswered_expirations.add(("QQQ", "20261102"))
    qqq = await contracts_at.underlying("QQQ")

    window = await contracts_at.options(qqq, spot=100, session=date(2026, 10, 30))

    assert window.expirations == [date(2026, 10, 30), date(2026, 11, 2)]
    assert listed(window.contracts) == [("20261030", 100, "C"), ("20261030", 100, "P")]
    assert any("QQQ" in w and "20261102" in w for w in warnings(caplog))


async def test_an_expiration_ib_did_not_answer_for_is_asked_for_again_after_relist_seconds(
    contracts_at, ib, clock, quick_answers
):
    ib.option_chains["QQQ"] = [option_chain("QQQ", ["20261030", "20261102"], [100])]
    ib.unanswered_expirations.add(("QQQ", "20261102"))
    qqq = await contracts_at.underlying("QQQ")
    session = date(2026, 10, 30)
    await contracts_at.options(qqq, spot=100, session=session)
    asked = len(ib.contract_details_requests)
    ib.unanswered_expirations.clear()

    clock.advance(RELIST_SECONDS - 1)
    before = await contracts_at.options(qqq, spot=100, session=session)
    clock.advance(1)
    after = await contracts_at.options(qqq, spot=100, session=session)

    assert len(before.contracts) == 2
    assert len(ib.contract_details_requests) > asked
    assert len(after.contracts) == 4


async def test_a_ticker_ib_never_answers_for_is_no_answer(contracts_at, ib, quick_answers):
    ib.unanswered.add("SPY")

    with pytest.raises(NoAnswer, match="IB didn't answer"):
        await contracts_at.underlying("SPY")


async def test_hours_ib_never_answers_for_are_no_answer(contracts_at, ib, quick_answers):
    spy = await contracts_at.underlying("SPY")
    ib.unanswered.add("SPY")

    with pytest.raises(NoAnswer, match="SPY's trading hours"):
        await contracts_at.session(spy, datetime(2026, 10, 22, 10, 0, tzinfo=ET))


async def test_a_chain_ib_never_answers_for_is_no_answer(contracts_at, ib, quick_answers):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.unanswered_chains.add("SPY")
    spy = await contracts_at.underlying("SPY")

    with pytest.raises(NoAnswer, match="SPY's option chain"):
        await contracts_at.options(spy, spot=100, session=SESSION)


def test_no_answer_is_a_connection_error():
    # Which the API answers with a 503, and the cycle logs as a warning
    assert issubclass(NoAnswer, ConnectionError)


async def test_lookups_of_the_same_con_id_at_once_share_the_request(ib):
    from ib_async import Option

    ib.known_contracts[7] = Option("SPY", "20261121", 600, "C", "SMART", "100", "USD", conId=7)
    contracts = Contracts(ib, 3, 2)

    first, second = await asyncio.gather(contracts.by_con_id(7), contracts.by_con_id(7))

    assert first is second
    assert ib.qualify_requests == ["conId 7"]


async def test_concurrent_future_resolution_uses_one_known_exchange(ib, clock):
    ib.add_future("MES")
    contracts = Contracts(ib, 3, 2, now=clock.now)
    front, underlying, again = await asyncio.gather(
        contracts.future("MES1!"), contracts.underlying("MES1!", future=True), contracts.future("MES1!")
    )
    assert front is again
    assert underlying.conId == front.contract.conId
    assert ib.qualify_requests.count("MES") == 1
