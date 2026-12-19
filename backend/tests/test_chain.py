"""A snapshot of a ticker's options: their market data, requested from IB
in batches (docs/SPEC.md §7.3)."""

import asyncio
from collections.abc import Callable
from datetime import UTC, date, datetime
from itertools import groupby

import pytest
from conftest import complete_data, greeks, option_chain, option_key, until

from src.chain import GEX_REQUEST_STEP, GEX_REQUESTS_PER_SECOND, Chain, NoSpot
from src.contracts import Contracts
from src.level1 import Level1Lines
from src.models import ContractRow, GammaSource
from src.spot import NotSubscribed

NOW = datetime(2026, 10, 22, 19, 44, tzinfo=UTC)


async def no_wait(seconds: float):
    """The pause between a batch's steps, skipped: tests don't wait for IB's pace."""
    await asyncio.sleep(0)


@pytest.fixture
def chain_with(ib):
    """A Chain over FakeIB, with its clock stopped (at NOW unless given)."""

    def chain_with(
        batch_size: int = 80,
        batch_timeout: float = 1.0,
        now: datetime | Callable[[], datetime] = NOW,
        lines: Level1Lines | None = None,
    ) -> Chain:
        return Chain(
            ib,
            Contracts(ib, strike_window_pct=3, em_multiple=2),
            batch_size=batch_size,
            batch_timeout=batch_timeout,
            now=now if callable(now) else lambda: now,
            sleep=no_wait,
            lines=lines,
        )

    return chain_with


def row(
    right: str,
    strike: float,
    gamma: float | None,
    volume: float,
    oi: float,
    gamma_source: GammaSource | None = None,
    iv: float | None = None,
) -> ContractRow:
    return ContractRow(
        expiration=date(2026, 10, 22),
        strike=strike,
        right=right,
        trading_class="SPY",
        multiplier=100,
        gamma=gamma,
        gamma_source=gamma_source,
        iv=iv,
        volume=volume,
        oi=oi,
    )


def by_contract(rows: list[ContractRow]) -> list[ContractRow]:
    return sorted(rows, key=lambda r: (r.expiration, r.strike, r.right))


def batches(market_data_log: list[str]) -> list[set[str]]:
    """The lines requested together, in order, failing unless each batch
    was cancelled whole before the next one was requested."""
    runs = [
        (kind, {entry[1:] for entry in group})
        for kind, group in groupby(market_data_log, lambda entry: entry[0])
    ]
    requested, cancelled = runs[0::2], runs[1::2]
    assert {kind for kind, _ in requested} == {"+"} and {kind for kind, _ in cancelled} == {"-"}
    assert [lines for _, lines in cancelled] == [lines for _, lines in requested]
    return [lines for _, lines in requested]


async def test_a_snapshot_holds_each_contracts_gamma_iv_volume_and_open_interest(
    chain_with, ib
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    # IB's model has the gamma and the IV; IB sends both open interests,
    # the other one as 0
    ib.option_data[option_key("SPY", "20261022", 100, "C")] = {
        "modelGreeks": greeks(0.05, iv=0.118),
        "volume": 1200.0,
        "callOpenInterest": 3400.0,
        "putOpenInterest": 0.0,
    }
    ib.option_data[option_key("SPY", "20261022", 100, "P")] = {
        "modelGreeks": greeks(0.04, iv=0.124),
        "volume": 800.0,
        "callOpenInterest": 0.0,
        "putOpenInterest": 5600.0,
    }

    snapshot = await chain_with().snapshot("SPY")

    assert (snapshot.symbol, snapshot.session_date, snapshot.ts) == ("SPY", date(2026, 10, 22), NOW)
    assert (snapshot.spot, snapshot.data_mode) == (100.0, "live")
    assert by_contract(snapshot.rows) == [
        row("C", 100, gamma=0.05, volume=1200, oi=3400, gamma_source="ib", iv=0.118),
        row("P", 100, gamma=0.04, volume=800, oi=5600, gamma_source="ib", iv=0.124),
    ]


async def test_options_are_requested_in_batches_each_cancelled_before_the_next(
    chain_with, ib
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [99, 100, 101])]
    ib.option_data |= complete_data("SPY", "20261022", [99, 100, 101])

    snapshot = await chain_with(batch_size=4).snapshot("SPY")

    assert [len(lines) for lines in batches(ib.market_data_log)] == [4, 2]
    assert len(snapshot.rows) == 6


async def test_a_batch_paces_its_requests_to_a_share_of_the_clients_budget(chain_with, ib):
    strikes = [97 + 0.25 * n for n in range(25)]  # 50 contracts: five steps
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], strikes)]
    ib.option_data |= complete_data("SPY", "20261022", strikes)
    waits: list[float] = []

    async def sleep(seconds):
        waits.append(seconds)
        await asyncio.sleep(0)

    chain = chain_with(batch_size=100)
    chain._sleep = sleep
    snapshot = await chain.snapshot("SPY")

    assert len(snapshot.rows) == 2 * len(strikes)
    assert waits and all(
        GEX_REQUEST_STEP / wait <= GEX_REQUESTS_PER_SECOND + 1e-9 for wait in waits
    )
    assert len(waits) == -(-len(snapshot.rows) // GEX_REQUEST_STEP) - 1


async def test_two_batches_are_never_in_flight_at_once_even_for_two_tickers(
    chain_with, ib
):
    for symbol in ("SPY", "QQQ"):
        ib.snapshot_data[symbol] = {"last": 100.0}
        ib.option_chains[symbol] = [option_chain(symbol, ["20261022"], [99, 100])]
        ib.option_data |= complete_data(symbol, "20261022", [99, 100])
    chain = chain_with(batch_size=2)

    await asyncio.gather(chain.snapshot("SPY"), chain.snapshot("QQQ"))

    assert [len(lines) for lines in batches(ib.market_data_log)] == [2, 2, 2, 2]


async def test_a_batch_that_times_out_keeps_the_data_that_did_arrive(chain_with, ib):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    # No open interest for the call, and nothing at all for the put
    ib.option_data[option_key("SPY", "20261022", 100, "C")] = {
        "modelGreeks": greeks(0.05),
        "volume": 1200.0,
    }

    snapshot = await chain_with(batch_timeout=0.05).snapshot("SPY")

    assert by_contract(snapshot.rows) == [
        row("C", 100, gamma=0.05, volume=1200, oi=0, gamma_source="ib", iv=0.12),
        row("P", 100, gamma=None, volume=0, oi=0),
    ]
    assert ib.market_data == {}


async def test_a_batch_ends_as_soon_as_all_its_data_has_arrived(chain_with, ib):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [99, 100])]
    ib.option_data |= complete_data("SPY", "20261022", [99, 100])

    async with asyncio.timeout(1):
        await chain_with(batch_timeout=60).snapshot("SPY")


async def test_each_snapshot_reads_only_the_data_ib_sends_for_it(chain_with, ib):
    # ib_async keeps one Ticker per contract, with the data of its last line
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= complete_data("SPY", "20261022", [100])
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")
    del ib.option_data[option_key("SPY", "20261022", 100, "P")]

    snapshot = await chain.snapshot("SPY")

    [put] = [r for r in snapshot.rows if r.right == "P"]
    assert (put.gamma, put.iv, put.volume, put.oi) == (None, None, 0, 0)


def spy_100(expiration: str, call_oi: float | None, put_oi: float | None) -> dict:
    """IB's data of SPY's 100 call and put, without the open interest of a
    side given None."""
    data = {}
    for right, oi in (("C", call_oi), ("P", put_oi)):
        fields = {"modelGreeks": greeks(0.05), "volume": 100.0}
        if oi is not None:
            fields |= {"callOpenInterest": 0.0, "putOpenInterest": 0.0}
            fields["callOpenInterest" if right == "C" else "putOpenInterest"] = oi
        data[option_key("SPY", expiration, 100, right)] = fields
    return data


def open_interests(snapshot) -> dict[str, float]:
    return {r.right: r.oi for r in snapshot.rows}


async def test_a_contract_ib_sends_no_open_interest_for_keeps_the_sessions_last(
    chain_with, ib
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= spy_100("20261022", call_oi=14803, put_oi=4404)
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")
    # The call's doesn't arrive before the batch timeout
    ib.option_data |= spy_100("20261022", call_oi=None, put_oi=4404)

    snapshot = await chain.snapshot("SPY")

    assert open_interests(snapshot) == {"C": 14803, "P": 4404}


async def test_an_open_interest_of_0_after_one_that_arrived_is_the_sessions_last(
    chain_with, ib
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= spy_100("20261022", call_oi=14803, put_oi=4404)
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")
    ib.option_data |= spy_100("20261022", call_oi=0, put_oi=None)

    second = await chain.snapshot("SPY")
    # IB sends it again: it's the one kept from then on
    ib.option_data |= spy_100("20261022", call_oi=15000, put_oi=4404)
    await chain.snapshot("SPY")
    ib.option_data |= spy_100("20261022", call_oi=None, put_oi=4404)
    fourth = await chain.snapshot("SPY")

    assert open_interests(second) == {"C": 14803, "P": 4404}
    assert open_interests(fourth) == {"C": 15000, "P": 4404}


async def test_a_contract_with_no_open_interest_yet_this_session_has_0(chain_with, ib):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261023"], [100])]
    ib.option_data |= spy_100("20261023", call_oi=14803, put_oi=4404)
    clock = [NOW]
    chain = chain_with(batch_timeout=0.05, now=lambda: clock[0])
    await chain.snapshot("SPY")
    # The next day's session: the open interest kept is the day before's
    clock[0] = datetime(2026, 10, 23, 19, 44, tzinfo=UTC)
    ib.option_data |= spy_100("20261023", call_oi=None, put_oi=None)

    snapshot = await chain.snapshot("SPY")

    assert snapshot.session_date == date(2026, 10, 23)
    assert open_interests(snapshot) == {"C": 0, "P": 0}


async def test_the_session_is_the_date_in_new_york(chain_with, ib):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [100])]
    for expiration in ("20261022", "20261023"):
        ib.option_data |= complete_data("SPY", expiration, [100])

    # 21:30 on the 22nd in New York
    snapshot = await chain_with(now=datetime(2026, 10, 23, 1, 30, tzinfo=UTC)).snapshot("SPY")

    assert snapshot.session_date == date(2026, 10, 22)
    assert min(r.expiration for r in snapshot.rows) == date(2026, 10, 22)


async def test_after_midnight_the_session_and_its_expirations_are_still_the_last_ones(
    chain_with, ib
):
    ib.liquid_hours["SPY"] = "20261022:0930-20261022:1600;20261023:0930-20261023:1600"
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022", "20261023"], [100])]
    for expiration in ("20261022", "20261023"):
        ib.option_data |= complete_data("SPY", expiration, [100])

    # 00:30 on the 23rd in New York: the open is hours away
    snapshot = await chain_with(now=datetime(2026, 10, 23, 4, 30, tzinfo=UTC)).snapshot("SPY")

    assert snapshot.session_date == date(2026, 10, 22)
    assert snapshot.expirations == [date(2026, 10, 22), date(2026, 10, 23)]


async def test_a_ticker_ib_sends_no_price_for_has_no_snapshot(chain_with, ib):
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]

    with pytest.raises(NoSpot, match="SPY"):
        await chain_with().snapshot("SPY")

    assert ib.market_data_log == []


async def test_a_ticker_the_account_has_no_market_data_for_has_no_snapshot(chain_with, ib):
    # As SPX, NDX and RUT without a subscription to their index's data
    ib.not_subscribed.add("SPX")
    ib.option_chains["SPX"] = [option_chain("SPXW", ["20261022"], [6000])]

    with pytest.raises(NotSubscribed, match="SPX.*Error 354"):
        await chain_with().snapshot("SPX")

    assert ib.market_data_log == []


async def test_a_batch_waits_on_while_its_data_keeps_arriving(chain_with, ib):
    # As IB answers requests that ib_async sends 45 a second at most
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [99, 100, 101])]
    ib.option_data |= complete_data("SPY", "20261022", [99, 100, 101])
    for i, key in enumerate(sorted(ib.option_data)):
        ib.option_delays[key] = 0.1 * i

    snapshot = await chain_with(batch_timeout=0.25).snapshot("SPY")

    # The last one completed 0.5 s after the request, 0.1 s after the one before
    assert all(row.gamma is not None for row in snapshot.rows)


async def test_a_batch_waits_on_for_data_even_if_no_contract_completes(chain_with, ib):
    # Volume and open interest, but no greeks, as on live lines outside
    # regular hours
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [99, 100, 101])]
    data = complete_data("SPY", "20261022", [99, 100, 101])
    for i, key in enumerate(sorted(data)):
        ib.option_data[key] = {f: v for f, v in data[key].items() if f != "modelGreeks"}
        ib.option_delays[key] = 0.1 * i

    snapshot = await chain_with(batch_timeout=0.25).snapshot("SPY")

    assert all(row.volume == 100 for row in snapshot.rows)


async def test_snapshots_of_a_ticker_asked_for_at_once_share_ibs_requests(chain_with, ib):
    # Two clients loading it, or React mounting the app twice in development
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= complete_data("SPY", "20261022", [100])
    chain = chain_with()

    first, second = await asyncio.gather(chain.snapshot("SPY"), chain.snapshot("spy"))

    assert first == second
    assert len(ib.market_data_requests) == 2


async def test_a_batch_waits_for_greeks_that_come_without_a_gamma_to_bring_one(
    chain_with, ib
):
    # IB's model can come first with no gamma (its −2), and with one later
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    for key, data in complete_data("SPY", "20261022", [100]).items():
        ib.option_data[key] = data | {"modelGreeks": greeks(None)}
    keys = list(ib.option_data)
    asyncio.get_running_loop().call_later(
        0.1, lambda: [ib.tick(key, modelGreeks=greeks(0.05)) for key in keys]
    )

    snapshot = await chain_with(batch_timeout=1).snapshot("SPY")

    assert [row.gamma for row in snapshot.rows] == [0.05, 0.05]


async def test_outside_regular_hours_a_snapshot_has_ibs_data_at_the_close(chain_with, ib):
    # Live lines then bring no greeks, so no contract would have a gamma
    ib.market_open = False
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= complete_data("SPY", "20261022", [100])

    snapshot = await chain_with(batch_timeout=0.05).snapshot("SPY")

    assert snapshot.data_mode == "frozen"
    assert [row.gamma for row in snapshot.rows] == [0.05, 0.05]
    # The spot and candles stay on live data
    assert ib.market_data_type == 1


async def test_a_snapshot_after_the_open_is_live_though_the_one_before_was_frozen(
    chain_with, ib
):
    # ib_async keeps one Ticker per contract, still marked frozen
    ib.market_open = False
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= complete_data("SPY", "20261022", [100])
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")
    ib.market_open = True

    snapshot = await chain.snapshot("SPY")

    assert snapshot.data_mode == "live"


@pytest.mark.parametrize(
    "bid_iv, ask_iv, iv", [(0.11, 0.13, 0.12), (None, 0.13, 0.13), (0.0, 0.13, 0.13)]
)
async def test_without_ibs_model_iv_a_contracts_iv_is_that_at_the_bid_and_the_ask(
    chain_with, ib, bid_iv, ask_iv, iv
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    for key, data in complete_data("SPY", "20261022", [100]).items():
        ib.option_data[key] = data | {
            "modelGreeks": greeks(0.05, iv=None),
            "bidGreeks": greeks(None, iv=bid_iv),
            "askGreeks": greeks(None, iv=ask_iv),
        }

    snapshot = await chain_with(batch_timeout=0.05).snapshot("SPY")

    assert [row.iv for row in snapshot.rows] == pytest.approx([iv, iv])


async def test_a_contract_ib_sends_an_iv_but_no_gamma_for_has_black_scholes_gamma(
    chain_with, ib
):
    # At the money, 20% volatility, a year to go: the close of 22 Oct 2026
    # in New York, to that of 22 Oct 2027
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20271022"], [100])]
    for key, data in complete_data("SPY", "20271022", [100]).items():
        ib.option_data[key] = data | {"modelGreeks": greeks(None, iv=0.2)}
    chain = chain_with(batch_timeout=0.05, now=datetime(2026, 10, 22, 20, 0, tzinfo=UTC))

    snapshot = await chain.snapshot("SPY")

    assert [(row.gamma, row.gamma_source) for row in snapshot.rows] == [
        (pytest.approx(0.0198476, rel=1e-5), "bs"),
        (pytest.approx(0.0198476, rel=1e-5), "bs"),
    ]


async def test_an_am_settled_contract_expires_at_the_open_the_day_after_ibs_date(
    chain_with, ib
):
    # An SPX monthly with no gamma from IB: at the money, 20% volatility, a
    # year to go, from the open of 20 Nov 2026 in New York to that of 20 Nov
    # 2027. IB dates it by its last trading day, the 19th
    ib.snapshot_data["SPX"] = {"last": 100.0}
    ib.option_chains["SPX"] = [option_chain("SPX", ["20271119"], [100])]
    for key, data in complete_data("SPX", "20271119", [100]).items():
        ib.option_data[key] = data | {"modelGreeks": greeks(None, iv=0.2)}
    chain = chain_with(batch_timeout=0.05, now=datetime(2026, 11, 20, 14, 30, tzinfo=UTC))

    snapshot = await chain.snapshot("SPX")

    assert [(row.expiration, row.gamma, row.gamma_source) for row in snapshot.rows] == [
        (date(2027, 11, 20), pytest.approx(0.0198476, rel=1e-5), "bs"),
        (date(2027, 11, 20), pytest.approx(0.0198476, rel=1e-5), "bs"),
    ]


async def test_a_contract_whose_only_iv_is_0_is_discarded(chain_with, ib):
    # Black-Scholes would give no gamma from it
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    for key, data in complete_data("SPY", "20261022", [100]).items():
        ib.option_data[key] = data | {
            "modelGreeks": greeks(None, iv=0.0),
            "bidGreeks": greeks(None, iv=None),
            "askGreeks": greeks(None, iv=0.0),
        }

    snapshot = await chain_with(batch_timeout=0.05).snapshot("SPY")

    assert [(row.gamma, row.gamma_source, row.iv) for row in snapshot.rows] == [
        (None, None, None),
        (None, None, None),
    ]


async def test_a_snapshot_in_flight_when_ib_drops_fails_and_the_next_one_is_not_held_up(
    chain_with, ib
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= complete_data("SPY", "20261022", [100])
    chain = chain_with(batch_timeout=0.05)
    await chain.contracts.underlying("SPY")
    # IB never answers for the options' contracts
    ib.unanswered.add("SPY")
    taking = asyncio.create_task(chain.snapshot("SPY"))
    await asyncio.sleep(0.01)

    ib.drop()
    chain.abort()

    with pytest.raises(ConnectionError):
        await taking
    ib.unanswered.clear()
    await ib.connectAsync("127.0.0.1", 7497, 11, 10)
    assert [row.gamma for row in (await chain.snapshot("SPY")).rows] == [0.05, 0.05]


async def test_a_caller_cancelled_as_ib_drops_is_cancelled_not_failed_with_a_connection_error(
    chain_with, ib
):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    chain = chain_with()
    await chain.contracts.underlying("SPY")
    # IB never answers for SPY's hours
    ib.unanswered.add("SPY")
    taking = asyncio.create_task(chain.snapshot("SPY"))
    await asyncio.sleep(0.01)

    chain.abort()
    taking.cancel()

    with pytest.raises(asyncio.CancelledError):
        await taking


# The strike window by expected move (docs/SPEC.md §7.2): strikes every 0.5
# from 90 to 110, the spot at 100, and the options of 22 and 23 Oct 2026
STRIKES = [90 + 0.5 * i for i in range(41)]
EXPIRATIONS = ("20261022", "20261023")


def with_iv(ib, iv: float | None, expirations=EXPIRATIONS):
    """IB has every field of SPY's options on expirations to send, with iv
    as their IV, or none."""
    for expiration in expirations:
        for key, data in complete_data("SPY", expiration, STRIKES).items():
            ib.option_data[key] = data | {
                "modelGreeks": greeks(0.05, iv=iv),
                "bidGreeks": greeks(0.05, iv=iv),
                "askGreeks": greeks(0.05, iv=iv),
            }


def strikes_by_expiration(snapshot) -> dict[date, list[float]]:
    """The strikes of the snapshot's contracts on each expiration, in order."""
    strikes: dict[date, set[float]] = {}
    for r in snapshot.rows:
        strikes.setdefault(r.expiration, set()).add(r.strike)
    return {expiration: sorted(s) for expiration, s in strikes.items()}


def within(low: float, high: float) -> list[float]:
    return [strike for strike in STRIKES if low <= strike <= high]


@pytest.fixture
def spy_options(ib):
    """SPY at 100, with its options on 22 and 23 Oct 2026."""
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", list(EXPIRATIONS), STRIKES)]


async def test_the_next_snapshot_asks_for_twice_each_expirations_expected_move(
    chain_with, ib, spy_options
):
    with_iv(ib, 0.2)
    chain = chain_with(batch_timeout=0.05)

    first = await chain.snapshot("SPY")
    second = await chain.snapshot("SPY")

    # With no expected move before it, ±3%
    assert strikes_by_expiration(first) == {
        date(2026, 10, 22): within(97, 103),
        date(2026, 10, 23): within(97, 103),
    }
    # At 15:44 ET, at 20% IV: the 0DTE's EM is 0.54 (that of a whole
    # session), the 1DTE's, to the close of the 23rd, 1.05
    assert strikes_by_expiration(second) == {
        date(2026, 10, 22): within(100 - 1.09, 100 + 1.09),
        date(2026, 10, 23): within(100 - 2.11, 100 + 2.11),
    }


async def test_a_window_by_expected_move_is_never_wider_than_the_strike_window_pct(
    chain_with, ib, spy_options
):
    # At 100% IV the 1DTE's EM is 5.26: twice that would be ±10.5%
    with_iv(ib, 1.0)
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")

    snapshot = await chain.snapshot("SPY")

    assert strikes_by_expiration(snapshot)[date(2026, 10, 23)] == within(97, 103)


async def test_a_window_narrower_than_the_strikes_holds_the_two_nearest_on_each_side(
    chain_with, ib, spy_options
):
    # At 1% IV the 0DTE's EM is 0.03: twice that holds the 100 strike only
    ib.snapshot_data["SPY"] = {"last": 100.2}
    with_iv(ib, 0.01)
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")

    snapshot = await chain.snapshot("SPY")

    assert strikes_by_expiration(snapshot)[date(2026, 10, 22)] == [99.5, 100, 100.5, 101]


async def test_after_a_snapshot_with_no_iv_at_the_money_the_window_is_the_strike_window_pct(
    chain_with, ib, spy_options
):
    chain = chain_with(batch_timeout=0.05)
    with_iv(ib, 0.2)
    await chain.snapshot("SPY")
    # IB sends no IV for the 1DTE's options at the money
    for strike in (100, 100.5):
        for right in "CP":
            ib.option_data[option_key("SPY", "20261023", strike, right)] |= {
                "modelGreeks": greeks(0.05, iv=None),
                "bidGreeks": None,
                "askGreeks": None,
            }
    await chain.snapshot("SPY")

    snapshot = await chain.snapshot("SPY")

    assert strikes_by_expiration(snapshot) == {
        date(2026, 10, 22): within(100 - 1.09, 100 + 1.09),
        date(2026, 10, 23): within(97, 103),
    }


async def test_an_expiration_the_snapshot_before_did_not_have_gets_the_strike_window_pct(
    ib, clock, spy_options
):
    # The next session: the 0DTE of the 22nd has expired, and that of the
    # 26th is new
    ib.option_chains["SPY"] = [option_chain("SPY", [*EXPIRATIONS, "20261026"], STRIKES)]
    with_iv(ib, 0.2, expirations=[*EXPIRATIONS, "20261026"])
    chain = Chain(ib, Contracts(ib, strike_window_pct=3, em_multiple=2), 80, 0.05, now=clock.now, sleep=no_wait)
    await chain.snapshot("SPY")
    clock.advance(24 * 3600)

    snapshot = await chain.snapshot("SPY")

    # At 14:00 ET on the 22nd, the 1DTE's EM was 1.09
    assert strikes_by_expiration(snapshot) == {
        date(2026, 10, 23): within(100 - 2.18, 100 + 2.18),
        date(2026, 10, 26): within(97, 103),
    }


async def test_after_a_frozen_snapshot_the_window_is_the_strike_window_pct(
    chain_with, ib, spy_options
):
    # The load at the close, outside regular hours; the next one is in them
    ib.market_open = False
    with_iv(ib, 0.2)
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")
    ib.market_open = True

    snapshot = await chain.snapshot("SPY")

    assert strikes_by_expiration(snapshot) == {
        date(2026, 10, 22): within(97, 103),
        date(2026, 10, 23): within(97, 103),
    }


async def test_a_window_by_expected_move_fetches_no_contracts_again(
    chain_with, ib, spy_options
):
    with_iv(ib, 0.2)
    chain = chain_with(batch_timeout=0.05)
    await chain.snapshot("SPY")
    asked = len(ib.contract_details_requests)

    await chain.snapshot("SPY")

    assert len(ib.contract_details_requests) == asked


def held_call(ib, strike: float):
    """The SPY call of TODAY's chain at strike, as IB qualifies it."""
    key = option_key("SPY", "20261022", strike, "C")
    [call] = [option for option in ib._options("SPY") if option.localSymbol == key]
    return call


async def test_a_batch_reads_a_line_someone_else_holds_and_leaves_it_open(chain_with, ib):
    # A dialog's quotes hold the call's line when the GEX's batch comes:
    # requesting it again would take over its request id, leaving one line
    # open at IB that nobody can cancel (2026-12-18's log)
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    call_key = option_key("SPY", "20261022", 100, "C")
    ib.option_data |= complete_data("SPY", "20261022", [100])
    ib.option_data[call_key] = {
        "modelGreeks": greeks(0.05, iv=0.118),
        "volume": 1200.0,
        "callOpenInterest": 3400.0,
        "putOpenInterest": 0.0,
    }
    lines = Level1Lines(ib)
    call = held_call(ib, 100)
    lines.hold(call)
    await until(lambda: ib.market_data[call_key].callOpenInterest == 3400.0)

    snapshot = await chain_with(lines=lines).snapshot("SPY")

    # Its open interest too: every option's line asks for tick 101
    assert by_contract(snapshot.rows)[0] == row(
        "C", 100, gamma=0.05, volume=1200, oi=3400, gamma_source="ib", iv=0.118
    )
    assert ib.market_data_log.count(f"+{call_key}") == 1
    assert call_key in ib.market_data
    lines.release(call)
    assert (ib.market_data, ib.leaked_lines(), ib.cancels_without_line) == ({}, {}, [])


async def test_a_line_held_while_a_batch_has_it_open_outlives_the_batch(chain_with, ib):
    ib.snapshot_data["SPY"] = {"last": 100.0}
    ib.option_chains["SPY"] = [option_chain("SPY", ["20261022"], [100])]
    ib.option_data |= complete_data("SPY", "20261022", [100])
    call_key = option_key("SPY", "20261022", 100, "C")
    ib.option_delays[call_key] = 0.05
    lines = Level1Lines(ib)
    call = held_call(ib, 100)

    taking = asyncio.create_task(chain_with(lines=lines).snapshot("SPY"))
    await until(lambda: call_key in ib.market_data)
    lines.hold(call)
    await taking

    assert call_key in ib.market_data
    lines.release(call)
    assert (ib.market_data, ib.leaked_lines(), ib.cancels_without_line) == ({}, {}, [])
