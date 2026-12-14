"""The GEX profile of a snapshot: per strike, in dollars per 1% move of the
underlying, for each metric (docs/SPEC.md §7.5). And the gamma of a contract
IB sends no gamma for, by Black-Scholes."""

from datetime import UTC, date, datetime

import pytest

from src.gex import black_scholes_gamma, expected_move, profile
from src.models import ET, ContractRow, Snapshot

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
    iv: float | None = None,
    trading_class: str = "SPY",
) -> ContractRow:
    return ContractRow(
        expiration=expiration,
        strike=strike,
        right=right,
        trading_class=trading_class,
        multiplier=multiplier,
        gamma=gamma,
        gamma_source="ib" if gamma is not None else None,
        iv=iv,
        volume=volume,
        oi=oi,
    )


def snapshot(
    *rows: ContractRow,
    spot: float = 100.0,
    session_date: date = SESSION,
    expirations: tuple[date, date] = (FIRST, SECOND),
    ts: datetime = datetime(2026, 10, 22, 19, 44, tzinfo=UTC),
) -> Snapshot:
    return Snapshot(
        symbol="SPY",
        session_date=session_date,
        ts=ts,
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

    assert [bar["strike"] for bar in bars] == [100, 101]
    assert [bar["net"] for bar in bars] == pytest.approx([-100_000, 100_000])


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


def test_dte_counts_calendar_days_from_the_day_of_the_snapshot():
    # On a Friday, Monday's expiration is 3 days off, not 1 trading day
    friday, monday, next_friday = date(2026, 10, 23), date(2026, 10, 26), date(2026, 10, 30)
    rows = [
        row("C", 100, gamma=0.02, volume=100, expiration=monday),
        row("C", 100, gamma=0.02, volume=100, expiration=next_friday),
    ]

    friday_noon = datetime(2026, 10, 23, 16, 0, tzinfo=UTC)

    result = profile(
        snapshot(
            *rows, session_date=friday, expirations=(monday, next_friday), ts=friday_noon
        )
    )

    assert [e["dte"] for e in result["expirations"]] == [3, 7]
    assert [m["dte"] for m in result["metrics"]["VOL"]["majors"]] == [3, 7]


def test_before_the_open_an_expiration_of_today_is_0dte_though_the_session_is_yesterdays():
    # Tuesday 06:24 ET: the profile is of Monday's session, still
    monday, tuesday, wednesday = date(2026, 11, 23), date(2026, 11, 24), date(2026, 11, 25)
    rows = [
        row("C", 100, gamma=0.02, volume=100, expiration=tuesday),
        row("C", 100, gamma=0.02, volume=100, expiration=wednesday),
    ]
    premarket = datetime(2026, 11, 24, 11, 24, tzinfo=UTC)

    result = profile(
        snapshot(*rows, session_date=monday, expirations=(tuesday, wednesday), ts=premarket)
    )

    assert [e["dte"] for e in result["expirations"]] == [0, 1]
    assert [m["dte"] for m in result["metrics"]["VOL"]["majors"]] == [0, 1]


def test_the_profile_names_the_snapshot_and_its_two_expirations():
    rows = [
        row("C", 763, gamma=0.02, volume=500, expiration=FIRST),
        row("C", 763, gamma=0.02, volume=500, expiration=SECOND),
    ]

    result = profile(snapshot(*rows, spot=763.53))

    assert {key: value for key, value in result.items() if key not in ("strikes", "metrics")} == {
        "symbol": "SPY",
        # Not recorded (ticket 08)
        "snapshot_id": None,
        "ts": "2026-10-22T19:44:00Z",
        "session_date": "2026-10-22",
        "data_mode": "live",
        "spot": 763.53,
        "discarded": 0,
        # No IV at the money: no expected move
        "expirations": [
            {"date": "2026-10-22", "dte": 0, "expected_move": None},
            {"date": "2026-10-23", "dte": 1, "expected_move": None},
        ],
    }


def test_each_expiration_of_the_profile_has_its_expected_move():
    # From 15:44 ET on the 22nd: 6.5 h at the least to its close, and 24 h
    # 16 min to the 23rd's; 100 × IV × √T
    rows = [
        row("C", 100, gamma=0.02, iv=0.2, expiration=FIRST),
        row("C", 100, gamma=0.02, iv=0.3, expiration=SECOND),
    ]

    result = profile(snapshot(*rows, spot=100.0))

    assert [e["expected_move"] for e in result["expirations"]] == [
        pytest.approx(0.544797, rel=1e-5),
        pytest.approx(1.578971, rel=1e-5),
    ]


def test_the_first_expiration_is_the_chains_even_without_a_strike_in_the_window():
    # Its strikes can be further apart than the 2nd's
    rows = [row("C", 100, gamma=0.02, volume=500, expiration=SECOND)]

    result = profile(snapshot(*rows, spot=100.0))

    assert [e["date"] for e in result["expirations"]] == ["2026-10-22", "2026-10-23"]
    assert result["metrics"]["VOL"]["bars"] == []
    assert result["metrics"]["VOL"]["majors"][0] == {"dte": 0, "positive": None, "negative": None}


def test_black_scholes_gamma_matches_a_known_value():
    # At the money, 20% volatility, a year to go: φ(0.1) / (100 × 0.2)
    gamma = black_scholes_gamma(
        spot=100.0,
        strike=100.0,
        iv=0.2,
        expiration=date(2027, 10, 22),
        now=datetime(2026, 10, 22, 16, 0, tzinfo=ET),
    )

    assert gamma == pytest.approx(0.0198476, rel=1e-5)


@pytest.mark.parametrize("hour, minute", [(15, 59), (16, 0), (17, 30)])
def test_black_scholes_counts_at_least_a_minute_to_expiration(hour, minute):
    # From a minute before the close on: at the money, 20% volatility
    gamma = black_scholes_gamma(
        spot=100.0,
        strike=100.0,
        iv=0.2,
        expiration=date(2026, 10, 22),
        now=datetime(2026, 10, 22, hour, minute, tzinfo=ET),
    )

    assert gamma == pytest.approx(14.4613, rel=1e-5)


@pytest.mark.parametrize(
    "am, now",
    [
        (False, datetime(2026, 10, 22, 15, 0, tzinfo=ET)),
        (True, datetime(2026, 10, 22, 8, 30, tzinfo=ET)),
    ],
)
def test_a_pm_series_expires_at_16_et_and_an_am_one_at_0930_et(am, now):
    # An hour before either: at the money, 20% volatility
    gamma = black_scholes_gamma(
        spot=100.0, strike=100.0, iv=0.2, expiration=date(2026, 10, 22), now=now, am=am
    )

    assert gamma == pytest.approx(1.86695, rel=1e-5)


def test_the_profile_has_the_volume_oi_and_iv_of_each_first_expiration_strike():
    rows = [
        row("C", 765, gamma=0.02, volume=182_340, oi=51_200, iv=0.118),
        row("P", 765, gamma=0.03, volume=40_211, oi=33_870, iv=0.124),
        row("C", 764, gamma=0.02, volume=9_100, oi=20_500, iv=0.121),
        # Discarded, but what IB sent of it is still the strike's
        row("P", 764, gamma=None, volume=12, oi=40),
        row("C", 766, gamma=0.02, volume=500, oi=900, iv=0.2, expiration=SECOND),
    ]

    strikes = profile(snapshot(*rows, spot=764.5))["strikes"]

    assert strikes == [
        {
            "strike": 764,
            "call_volume": 9_100,
            "put_volume": 12,
            "call_oi": 20_500,
            "put_oi": 40,
            "call_iv": 0.121,
            "put_iv": None,
        },
        {
            "strike": 765,
            "call_volume": 182_340,
            "put_volume": 40_211,
            "call_oi": 51_200,
            "put_oi": 33_870,
            "call_iv": 0.118,
            "put_iv": 0.124,
        },
    ]


def test_the_profile_counts_the_contracts_discarded_for_want_of_a_gamma():
    # Neither IB's gamma nor an IV to work one out, in either expiration
    rows = [
        row("C", 100, gamma=0.02, volume=500),
        row("P", 100, gamma=None, volume=300),
        row("C", 101, gamma=None),
        row("P", 101, gamma=None, expiration=SECOND),
        row("C", 101, gamma=0.02, expiration=SECOND),
    ]

    assert profile(snapshot(*rows, spot=100.0))["discarded"] == 3


def test_a_strikes_volume_and_oi_add_up_its_trading_classes():
    # As its bar does: SPY's adjusted 2SPY options can share a date with it
    rows = [
        row("C", 765, gamma=0.02, volume=1_000, oi=300, iv=0.118),
        row("C", 765, gamma=0.02, volume=200, oi=50, iv=0.2, trading_class="2SPY"),
        row("P", 765, gamma=0.03, volume=400, oi=90, iv=0.124),
    ]

    [strike] = profile(snapshot(*rows, spot=764.5))["strikes"]

    assert (strike["call_volume"], strike["call_oi"]) == (1_200, 350)
    assert (strike["put_volume"], strike["put_oi"]) == (400, 90)


# A year before the 16:00 ET close of A_YEAR_OFF: a T of 1
A_YEAR_OFF = date(2027, 10, 22)
A_YEAR_BEFORE = datetime(2026, 10, 22, 16, 0, tzinfo=ET)


def a_year_off(*rows: ContractRow, spot: float) -> Snapshot:
    """A snapshot of rows, taken a year before the close of A_YEAR_OFF."""
    return snapshot(
        *rows, spot=spot, expirations=(A_YEAR_OFF, date(2027, 10, 29)), ts=A_YEAR_BEFORE
    )


def test_the_expected_move_is_the_spot_times_the_atm_iv_times_the_root_of_the_time_left():
    # 100 × 20% × √1
    rows = [row("C", 100, gamma=0.02, iv=0.2, expiration=A_YEAR_OFF)]

    assert expected_move(a_year_off(*rows, spot=100.0), A_YEAR_OFF) == pytest.approx(20.0)


def test_the_atm_iv_interpolates_between_the_strikes_around_the_spot_each_its_contracts_mean():
    rows = [
        # 100: the mean of its call, its put and its 2SPY call, 22%
        row("C", 100, gamma=0.02, iv=0.20, expiration=A_YEAR_OFF),
        row("P", 100, gamma=0.02, iv=0.24, expiration=A_YEAR_OFF),
        row("C", 100, gamma=0.02, iv=0.22, expiration=A_YEAR_OFF, trading_class="2SPY"),
        # With no IV, not in the mean
        row("P", 100, gamma=None, iv=None, expiration=A_YEAR_OFF, trading_class="2SPY"),
        # 102: 28%
        row("C", 102, gamma=0.02, iv=0.30, expiration=A_YEAR_OFF),
        row("P", 102, gamma=0.02, iv=0.26, expiration=A_YEAR_OFF),
        # Further from the spot, or of another expiration: left out
        row("C", 98, gamma=0.02, iv=0.90, expiration=A_YEAR_OFF),
        row("C", 104, gamma=0.02, iv=0.90, expiration=A_YEAR_OFF),
        row("C", 101, gamma=0.02, iv=0.90, expiration=date(2027, 10, 29)),
    ]

    # A quarter of the way from 100 to 102: 22% + ¼ × 6% = 23.5%, × 100.5
    assert expected_move(a_year_off(*rows, spot=100.5), A_YEAR_OFF) == pytest.approx(23.6175)


def test_a_strike_around_the_spot_with_no_iv_takes_the_others():
    rows = [
        row("C", 100, gamma=None, iv=None, expiration=A_YEAR_OFF),
        row("P", 100, gamma=None, iv=None, expiration=A_YEAR_OFF),
        row("C", 102, gamma=0.02, iv=0.30, expiration=A_YEAR_OFF),
        # Not around the spot: its IV isn't the missing one's
        row("C", 98, gamma=0.02, iv=0.90, expiration=A_YEAR_OFF),
    ]

    assert expected_move(a_year_off(*rows, spot=100.5), A_YEAR_OFF) == pytest.approx(30.15)


@pytest.mark.parametrize(
    "rows",
    [
        [],
        [
            row("C", 100, gamma=None, iv=None, expiration=A_YEAR_OFF),
            row("P", 102, gamma=None, iv=None, expiration=A_YEAR_OFF),
            # An IV of another expiration, or not around the spot
            row("C", 101, gamma=0.02, iv=0.2, expiration=date(2027, 10, 29)),
            row("C", 104, gamma=0.02, iv=0.2, expiration=A_YEAR_OFF),
        ],
    ],
    ids=["no rows", "no atm iv"],
)
def test_there_is_no_expected_move_without_an_atm_iv(rows):
    assert expected_move(a_year_off(*rows, spot=100.5), A_YEAR_OFF) is None


@pytest.mark.parametrize("hour, minute", [(9, 30), (15, 30), (17, 20)])
def test_the_expected_move_counts_at_least_a_regular_session_to_expiration(hour, minute):
    # A 0DTE at the open, half an hour before the close, or after it: 6.5 h
    # left, 100 × 20% × √(390 / 525,600)
    rows = [row("C", 100, gamma=0.02, iv=0.2)]
    taken = snapshot(*rows, spot=100.0, ts=datetime(2026, 10, 22, hour, minute, tzinfo=ET))

    assert expected_move(taken, FIRST) == pytest.approx(0.544797, rel=1e-5)


def test_the_expected_move_runs_to_16_et_even_where_the_expiration_has_an_am_series():
    # Friday's SPX monthly, AM-settled, merged into its PM SPXW: from 09:00
    # ET on Thursday it's 31 h to Friday's close, not 24.5 h to its open
    thursday, friday = date(2026, 10, 15), date(2026, 10, 16)
    rows = [
        row("C", 5800, gamma=0.002, iv=0.2, expiration=friday, trading_class="SPX"),
        row("C", 5800, gamma=0.002, iv=0.2, expiration=friday, trading_class="SPXW"),
    ]
    taken = snapshot(
        *rows,
        spot=5800.0,
        session_date=thursday,
        expirations=(thursday, friday),
        ts=datetime(2026, 10, 15, 9, 0, tzinfo=ET),
    )

    # 5,800 × 20% × √(1,860 / 525,600)
    assert expected_move(taken, friday) == pytest.approx(69.006, rel=1e-5)


def test_net_gex_adds_up_every_strikes_net_per_expiration_and_in_total():
    # Calls +, puts −: 1st expiration 500 × 0.02 calls vs 200 × 0.02 puts,
    # the 2nd's puts only
    rows = [
        row("C", 100, gamma=0.02, volume=500),
        row("P", 99, gamma=0.02, volume=200),
        row("P", 100, gamma=0.01, volume=100, expiration=SECOND),
    ]

    result = profile(snapshot(*rows, spot=100.0))["metrics"]["VOL"]["net_gex"]

    first = 0.02 * 500 * 100 * 100**2 * 0.01 - 0.02 * 200 * 100 * 100**2 * 0.01
    second = -0.01 * 100 * 100 * 100**2 * 0.01
    assert result["by_expiration"] == [
        {"dte": 0, "net": pytest.approx(first)},
        {"dte": 1, "net": pytest.approx(second)},
    ]
    assert result["total"] == pytest.approx(first + second)


def test_net_gex_follows_the_metric_and_skips_contracts_with_no_gamma():
    rows = [
        row("C", 100, gamma=0.02, volume=10, oi=1000),
        row("P", 100, gamma=None, volume=999, oi=999),
    ]

    metrics = profile(snapshot(*rows))["metrics"]

    assert metrics["VOL"]["net_gex"]["total"] == pytest.approx(0.02 * 10 * 100 * 100**2 * 0.01)
    assert metrics["OI"]["net_gex"]["total"] == pytest.approx(0.02 * 1000 * 100 * 100**2 * 0.01)
