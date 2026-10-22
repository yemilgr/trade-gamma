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


def snapshot(*rows: ContractRow, spot: float = 100.0) -> Snapshot:
    return Snapshot(
        symbol="SPY",
        session_date=SESSION,
        ts=datetime(2026, 10, 22, 19, 44, tzinfo=UTC),
        spot=spot,
        data_mode="live",
        expirations=[FIRST, SECOND],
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
    # Major levels and zero gamma come with ticket 04
    for metric in ("VOL", "OI"):
        assert (result["metrics"][metric]["majors"], result["metrics"][metric]["zero_gamma"]) == (
            [],
            None,
        )


def test_the_first_expiration_is_the_chains_even_without_a_strike_in_the_window():
    # Its strikes can be further apart than the 2nd's
    rows = [row("C", 100, gamma=0.02, volume=500, expiration=SECOND)]

    result = profile(snapshot(*rows, spot=100.0))

    assert [e["date"] for e in result["expirations"]] == ["2026-10-22", "2026-10-23"]
    assert result["metrics"]["VOL"]["bars"] == []
