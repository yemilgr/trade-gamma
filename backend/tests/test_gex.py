"""The GEX profile of a snapshot: per strike, in dollars per 1% move of the
underlying, for each metric (docs/SPEC.md §7.5)."""

from datetime import UTC, date, datetime

import pytest

from src.gex import profile
from src.models import ContractRow, Snapshot

SESSION = date(2026, 10, 22)
FIRST, SECOND = date(2026, 10, 22), date(2026, 10, 23)


def row(
    right: str,
    strike: float,
    gamma: float | None,
    volume: float = 0,
    oi: float = 0,
    expiration: date = FIRST,
    multiplier: int = 100,
) -> ContractRow:
    return ContractRow(
        expiration=expiration,
        strike=strike,
        right=right,
        trading_class="SPY",
        multiplier=multiplier,
        gamma=gamma,
        volume=volume,
        oi=oi,
    )


def snapshot(
    *rows: ContractRow,
    spot: float = 100.0,
    session_date: date = SESSION,
    expirations: tuple[date, date] = (FIRST, SECOND),
) -> Snapshot:
    return Snapshot(
        symbol="SPY",
        session_date=session_date,
        ts=datetime(2026, 10, 22, 19, 44, tzinfo=UTC),
        spot=spot,
        data_mode="live",
        expirations=list(expirations),
        rows=list(rows),
    )


def test_a_calls_gex_is_positive_in_dollars_per_1pct_move():
    # 500 calls × 100 shares × gamma 0.02: dealers' delta moves 1,000 shares
    # for $1, the 1% of a $100 spot, so $100,000 of exposure
    calls = row("C", 100, gamma=0.02, volume=500)

    [bar] = profile(snapshot(calls, spot=100.0))["metrics"]["VOL"]["bars"]

    assert bar == pytest.approx({"strike": 100, "net": 100_000, "call": 100_000, "put": 0})


def test_a_puts_gex_is_negative():
    # Dealers are taken to be long the calls and short the puts
    puts = row("P", 100, gamma=0.02, volume=500)

    [bar] = profile(snapshot(puts, spot=100.0))["metrics"]["VOL"]["bars"]

    assert bar == pytest.approx({"strike": 100, "net": -100_000, "call": 0, "put": -100_000})


def test_gex_uses_the_contracts_multiplier():
    # A contract on 10 shares, not 100: a tenth of the exposure
    calls = row("C", 100, gamma=0.02, volume=500, multiplier=10)

    [bar] = profile(snapshot(calls, spot=100.0))["metrics"]["VOL"]["bars"]

    assert bar["net"] == pytest.approx(10_000)


def test_a_strikes_net_gex_adds_its_call_and_its_put():
    rows = [
        row("C", 101, gamma=0.05, volume=1000),  # +500,000
        row("P", 101, gamma=0.04, volume=800),  # −320,000
        row("P", 99, gamma=0.03, volume=100),  # −30,000
    ]

    bars = profile(snapshot(*rows, spot=100.0))["metrics"]["VOL"]["bars"]

    assert bars == [
        pytest.approx({"strike": 99, "net": -30_000, "call": 0, "put": -30_000}),
        pytest.approx({"strike": 101, "net": 180_000, "call": 500_000, "put": -320_000}),
    ]


def test_the_oi_metric_counts_open_interest_where_vol_counts_volume():
    calls = row("C", 100, gamma=0.02, volume=500, oi=2000)

    metrics = profile(snapshot(calls, spot=100.0))["metrics"]

    assert metrics["VOL"]["bars"][0]["net"] == pytest.approx(100_000)
    assert metrics["OI"]["bars"][0]["net"] == pytest.approx(400_000)


def test_the_bars_are_the_first_expirations_only():
    rows = [
        row("C", 100, gamma=0.02, volume=500, expiration=SECOND),
        row("C", 101, gamma=0.02, volume=500, expiration=FIRST),
        row("P", 100, gamma=0.02, volume=500, expiration=FIRST),
    ]

    bars = profile(snapshot(*rows, spot=100.0))["metrics"]["VOL"]["bars"]

    assert [(bar["strike"], bar["net"]) for bar in bars] == pytest.approx(
        [(100, -100_000), (101, 100_000)]
    )


def test_contracts_without_gamma_are_left_out_of_the_bars():
    rows = [
        row("C", 100, gamma=None, volume=900),
        row("P", 100, gamma=0.02, volume=500),
        row("C", 101, gamma=None, volume=900),
        row("P", 101, gamma=None, volume=900),
    ]

    bars = profile(snapshot(*rows, spot=100.0))["metrics"]["VOL"]["bars"]

    assert bars == [pytest.approx({"strike": 100, "net": -100_000, "call": 0, "put": -100_000})]


def test_each_expirations_majors_are_its_strikes_of_largest_positive_and_negative_net():
    # At a $100 spot, each contract of gamma 0.02 is $200 of exposure
    rows = [
        row("C", 99, gamma=0.02, volume=100),  # +20,000
        row("C", 100, gamma=0.02, volume=300),  # +60,000
        row("P", 101, gamma=0.02, volume=200),  # −40,000
        row("P", 102, gamma=0.02, volume=100),  # −20,000
        row("C", 98, gamma=0.02, volume=500, expiration=SECOND),  # +100,000
        row("C", 100, gamma=0.02, volume=100, expiration=SECOND),  # +20,000
        row("P", 103, gamma=0.02, volume=50, expiration=SECOND),  # −10,000
        row("P", 104, gamma=0.02, volume=10, expiration=SECOND),  # −2,000
    ]

    majors = profile(snapshot(*rows, spot=100.0))["metrics"]["VOL"]["majors"]

    assert majors == [
        {"dte": 0, "positive": 100, "negative": 101},
        {"dte": 1, "positive": 98, "negative": 103},
    ]


def test_an_expiration_without_a_positive_or_a_negative_net_has_no_such_major():
    rows = [
        row("C", 100, gamma=0.02, volume=300),
        row("P", 100, gamma=0.02, volume=100),
        row("C", 101, gamma=0.02, volume=0),
        row("P", 101, gamma=0.02, volume=0),
        row("P", 99, gamma=0.02, volume=100, expiration=SECOND),
        row("P", 100, gamma=0.02, volume=300, expiration=SECOND),
    ]

    majors = profile(snapshot(*rows, spot=100.0))["metrics"]["VOL"]["majors"]

    assert majors == [
        {"dte": 0, "positive": 100, "negative": None},
        {"dte": 1, "positive": None, "negative": 100},
    ]


def test_zero_gamma_interpolates_where_the_net_changes_sign_as_in_the_reference():
    # docs/reference.png: 763 at about −3 px and 764 at about +132 px, and
    # the chart says ZG VOL · 763.04
    rows = [
        row("P", 763, gamma=0.01, volume=3),
        row("C", 764, gamma=0.01, volume=132),
    ]

    result = profile(snapshot(*rows, spot=763.53))

    assert result["metrics"]["VOL"]["zero_gamma"] == pytest.approx(763.02, abs=0.005)


def test_zero_gamma_ignores_strikes_with_a_net_of_zero():
    rows = [
        row("P", 99, gamma=0.02, volume=100),  # −20,000
        row("C", 100, gamma=0.02, volume=0),  # untraded
        row("C", 101, gamma=0.02, volume=300),  # +60,000
    ]

    result = profile(snapshot(*rows, spot=100.0))

    # A quarter of the way from 99 to 101
    assert result["metrics"]["VOL"]["zero_gamma"] == pytest.approx(99.5)


def test_of_several_sign_changes_zero_gamma_is_the_one_nearest_the_spot():
    rows = [
        row("C", 97, gamma=0.02, volume=100),  # +20,000
        row("P", 98, gamma=0.02, volume=100),  # −20,000: crosses at 97.5
        row("P", 100, gamma=0.02, volume=100),  # −20,000
        row("C", 101, gamma=0.02, volume=300),  # +60,000: crosses at 100.25
        row("P", 103, gamma=0.02, volume=300),  # −60,000: crosses at 102
    ]

    result = profile(snapshot(*rows, spot=100.0))

    assert result["metrics"]["VOL"]["zero_gamma"] == pytest.approx(100.25)


def test_zero_gamma_is_null_where_the_first_expirations_net_never_changes_sign():
    rows = [
        row("C", 99, gamma=0.02, volume=100),
        row("C", 100, gamma=0.02, volume=300),
        # The 2nd expiration's nets don't count
        row("C", 99, gamma=0.02, volume=100, expiration=SECOND),
        row("P", 100, gamma=0.02, volume=300, expiration=SECOND),
    ]

    result = profile(snapshot(*rows, spot=100.0))

    assert result["metrics"]["VOL"]["zero_gamma"] is None


def test_dte_counts_calendar_days_from_the_session():
    # On a Friday, Monday's expiration is 3 days off, not 1 trading day
    friday, monday, next_friday = date(2026, 10, 23), date(2026, 10, 26), date(2026, 10, 30)
    rows = [
        row("C", 100, gamma=0.02, volume=100, expiration=monday),
        row("C", 100, gamma=0.02, volume=100, expiration=next_friday),
    ]

    result = profile(snapshot(*rows, session_date=friday, expirations=(monday, next_friday)))

    assert [e["dte"] for e in result["expirations"]] == [3, 7]
    assert [m["dte"] for m in result["metrics"]["VOL"]["majors"]] == [3, 7]


def test_the_profile_names_the_snapshot_and_its_two_expirations():
    rows = [
        row("C", 763, gamma=0.02, volume=500, expiration=FIRST),
        row("C", 763, gamma=0.02, volume=500, expiration=SECOND),
    ]

    result = profile(snapshot(*rows, spot=763.53))

    assert {key: value for key, value in result.items() if key != "metrics"} == {
        "symbol": "SPY",
        # Not recorded (ticket 08)
        "snapshot_id": None,
        "ts": "2026-10-22T19:44:00Z",
        "session_date": "2026-10-22",
        "data_mode": "live",
        "spot": 763.53,
        "expirations": [{"date": "2026-10-22", "dte": 0}, {"date": "2026-10-23", "dte": 1}],
    }


def test_the_first_expiration_is_the_chains_even_without_a_strike_in_the_window():
    # Its strikes can be further apart than the 2nd's
    rows = [row("C", 100, gamma=0.02, volume=500, expiration=SECOND)]

    result = profile(snapshot(*rows, spot=100.0))

    assert [e["date"] for e in result["expirations"]] == ["2026-10-22", "2026-10-23"]
    assert result["metrics"]["VOL"]["bars"] == []
    assert result["metrics"]["VOL"]["majors"][0] == {"dte": 0, "positive": None, "negative": None}
