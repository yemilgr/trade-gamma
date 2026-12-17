"""Settings read from the environment (docs/SPEC.md §5)."""

import logging
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from conftest import warnings

import main
from src import config
from src.config import Config


def test_the_recorded_tickers_and_the_database_have_defaults(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("DB_PATH", raising=False)

    loaded = Config.from_env()

    assert (loaded.gex_watchlist, loaded.liq_watchlist) == ((), ())
    assert loaded.db_path == Path("data/tradegamma.sqlite")


def test_the_strike_window_is_twice_the_expected_move_and_at_most_3_percent(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("GEX_EM_MULTIPLE", raising=False)
    monkeypatch.delenv("GEX_STRIKE_WINDOW_PCT", raising=False)

    loaded = Config.from_env()

    assert (loaded.gex_em_multiple, loaded.gex_strike_window_pct) == (2, 3)


def test_the_expected_move_multiple_is_read_from_the_environment(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.setenv("GEX_EM_MULTIPLE", "1.5")

    assert Config.from_env().gex_em_multiple == 1.5


def test_the_recorded_tickers_are_not_read_from_the_environment(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.setenv("GEX_WATCHLIST", "SPY,QQQ")
    monkeypatch.setenv("LIQ_WATCHLIST", "SPY,QQQ")

    loaded = Config.from_env()

    assert (loaded.gex_watchlist, loaded.liq_watchlist) == ((), ())


def test_the_candle_history_is_20_sessions_unless_set(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("CANDLE_HISTORY_SESSIONS", raising=False)
    assert Config.from_env().candle_history_sessions == 20

    monkeypatch.setenv("CANDLE_HISTORY_SESSIONS", "30")
    assert Config.from_env().candle_history_sessions == 30


def test_the_book_asks_for_50_rows_and_is_sampled_every_2_seconds(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("LIQ_DEPTH_ROWS", raising=False)
    monkeypatch.delenv("LIQ_SAMPLE_SECONDS", raising=False)
    loaded = Config.from_env()
    assert (loaded.liq_depth_rows, loaded.liq_sample_seconds) == (50, 2)

    monkeypatch.setenv("LIQ_DEPTH_ROWS", "100")
    monkeypatch.setenv("LIQ_SAMPLE_SECONDS", "0.5")
    loaded = Config.from_env()
    assert (loaded.liq_depth_rows, loaded.liq_sample_seconds) == (100, 0.5)


def test_the_settings_can_come_from_another_env_file(monkeypatch, tmp_path):
    # Recorded, so the API_PORT load_dotenv sets is undone afterwards
    monkeypatch.setenv("API_PORT", "")
    monkeypatch.delenv("API_PORT")
    env_file = tmp_path / ".env"
    env_file.write_text("API_PORT=8765\n")

    assert Config.from_env(env_file).api_port == 8765


def test_the_trading_settings_default_to_limit_orders_auto_selection_and_no_percents(monkeypatch):
    for name in ("ORDER_BUDGET_PERCENT", "DAILY_LOSS_PERCENT", "ORDER_TYPE", "ORDER_SL_PERCENT",
                 "ORDER_TP_PERCENT", "OPT_SELECTION", "OPT_BUDGET_PERCENT", "OPT_ORDER_TYPE",
                 "OPT_SL_PERCENT", "OPT_TP_PERCENT"):
        monkeypatch.delenv(name, raising=False)
    config = Config.from_env(Path("/nonexistent"))

    assert config.order_type == "LMT"
    assert config.opt_selection == "auto"
    assert config.order_budget_percent is None
    assert config.daily_loss_percent is None
    assert config.order_sl_percent is None
    assert config.order_tp_percent is None


def test_the_trading_settings_are_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("ORDER_BUDGET_PERCENT", "5")
    monkeypatch.setenv("DAILY_LOSS_PERCENT", "2.5")
    monkeypatch.setenv("ORDER_TYPE", "mkt")
    monkeypatch.setenv("ORDER_SL_PERCENT", "20")
    monkeypatch.setenv("ORDER_TP_PERCENT", "40")
    monkeypatch.setenv("OPT_SELECTION", "Manual")
    config = Config.from_env(Path("/nonexistent"))

    assert (config.order_budget_percent, config.daily_loss_percent) == (5.0, 2.5)
    assert (config.order_sl_percent, config.order_tp_percent) == (20.0, 40.0)
    assert (config.order_type, config.opt_selection) == ("MKT", "manual")


def test_an_unparsable_percent_is_none_and_an_unknown_choice_the_default(monkeypatch):
    monkeypatch.setenv("ORDER_BUDGET_PERCENT", "lots")
    monkeypatch.setenv("ORDER_SL_PERCENT", "nan")
    monkeypatch.setenv("ORDER_TYPE", "STP")
    monkeypatch.setenv("OPT_SELECTION", "x")
    config = Config.from_env(Path("/nonexistent"))

    assert config.order_budget_percent is None
    assert config.order_sl_percent is None
    assert (config.order_type, config.opt_selection) == ("LMT", "auto")


def test_the_option_selection_filters_are_read_from_the_environment(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    for name in ("OPT_MIN_VOLUME", "OPT_MIN_DELTA", "OPT_TARGET_DELTA", "OPT_NUM_STRIKES"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("OPT_ALLOW_0DTE", raising=False)
    loaded = Config.from_env()
    assert (loaded.opt_min_volume, loaded.opt_min_delta, loaded.opt_target_delta) == (500, 0.25, 0.4)
    assert (loaded.opt_num_strikes, loaded.opt_allow_0dte) == (10, True)

    monkeypatch.setenv("OPT_MIN_VOLUME", "1000")
    monkeypatch.setenv("OPT_ALLOW_0DTE", "No")
    loaded = Config.from_env()
    assert (loaded.opt_min_volume, loaded.opt_allow_0dte) == (1000, False)


def test_the_option_trading_settings_are_apart_from_the_shares(monkeypatch):
    for name in ("OPT_BUDGET_PERCENT", "OPT_ORDER_TYPE", "OPT_SL_PERCENT", "OPT_TP_PERCENT"):
        monkeypatch.delenv(name, raising=False)
    config = Config.from_env(Path("/nonexistent"))
    assert (config.opt_budget_percent, config.opt_sl_percent, config.opt_tp_percent) == (None, None, None)
    assert config.opt_order_type == "LMT"

    monkeypatch.setenv("OPT_BUDGET_PERCENT", "3")
    monkeypatch.setenv("OPT_ORDER_TYPE", "mkt")
    monkeypatch.setenv("OPT_SL_PERCENT", "30")
    monkeypatch.setenv("OPT_TP_PERCENT", "60")
    config = Config.from_env(Path("/nonexistent"))
    assert (config.opt_budget_percent, config.opt_sl_percent, config.opt_tp_percent) == (3.0, 30.0, 60.0)
    assert config.opt_order_type == "MKT"


def iv_caps(monkeypatch, rank: str | None, ratio: str | None):
    for name, value in (("OPT_MAX_IV_RANK", rank), ("OPT_MAX_IV_HV_RATIO", ratio)):
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)
    loaded = Config.from_env(Path("/nonexistent"))
    return loaded.opt_max_iv_rank, loaded.opt_max_iv_hv_ratio


def test_the_iv_filter_s_caps_are_read_from_the_environment_and_unset_by_default(monkeypatch):
    assert iv_caps(monkeypatch, None, None) == (None, None)
    assert iv_caps(monkeypatch, "0.70", "1.5") == (0.70, 1.5)
    # The ends of the rank are caps too
    assert iv_caps(monkeypatch, "0", "3") == (0.0, 3.0)
    assert iv_caps(monkeypatch, "1", "0.5") == (1.0, 0.5)


@pytest.mark.parametrize(
    "rank, ratio", [("high", ""), ("nan", "inf"), ("70", "0"), ("-0.1", "-1")]
)
def test_an_iv_cap_that_is_not_a_valid_one_is_disabled(monkeypatch, rank, ratio):
    assert iv_caps(monkeypatch, rank, ratio) == (None, None)


def test_an_iv_cap_set_but_not_valid_is_warned_of_once_there_are_logs(monkeypatch, caplog):
    # The configuration is read before logging is set up: setup_logging says it,
    # so it reaches the log file and the logs panel
    iv_caps(monkeypatch, "70", "high")
    loaded = Config.from_env(Path("/nonexistent"))
    monkeypatch.setattr(main, "LOGS", MagicMock())
    monkeypatch.setattr(logging, "basicConfig", lambda **_: None)

    main.setup_logging(loaded)

    assert warnings(caplog) == [
        "OPT_MAX_IV_RANK='70' is not a number from 0 to 1: that cap is disabled",
        "OPT_MAX_IV_HV_RATIO='high' is not a number over 0: that cap is disabled",
    ]


@pytest.mark.parametrize("value", [None, "", "  ", "0.5"])
def test_an_iv_cap_unset_or_valid_warns_of_nothing(monkeypatch, value):
    iv_caps(monkeypatch, value, value)

    assert Config.from_env(Path("/nonexistent")).env_warnings == ()


def test_the_risk_and_the_target_multiple_are_read_with_decimals_and_off_by_default(monkeypatch):
    monkeypatch.delenv("ORDER_RISK_PERCENT", raising=False)
    monkeypatch.delenv("ORDER_TP_R", raising=False)
    monkeypatch.delenv("OPT_RISK_PERCENT", raising=False)
    off = Config.from_env(Path("/nonexistent"))
    monkeypatch.setenv("ORDER_RISK_PERCENT", "0.5")
    monkeypatch.setenv("ORDER_TP_R", "2.5")
    # The options don't inherit the shares' (spec 69)
    assert Config.from_env(Path("/nonexistent")).opt_risk_percent is None
    monkeypatch.setenv("OPT_RISK_PERCENT", "0.25")
    on = Config.from_env(Path("/nonexistent"))

    assert (off.order_risk_percent, off.order_tp_r, off.env_warnings) == (None, None, ())
    assert (on.order_risk_percent, on.order_tp_r, on.opt_risk_percent) == (0.5, 2.5, 0.25)


@pytest.mark.parametrize("bad", ["0", "-1", "100.5", "lots", "nan"])
def test_a_risk_or_a_target_multiple_out_of_range_is_off_and_said(monkeypatch, bad):
    monkeypatch.setenv("ORDER_RISK_PERCENT", bad)
    monkeypatch.setenv("ORDER_TP_R", bad)
    config = Config.from_env(Path("/nonexistent"))

    assert (config.order_risk_percent, config.order_tp_r) == (None, None)
    assert config.env_warnings == (
        f"ORDER_RISK_PERCENT={bad!r} is not a number over 0, up to 100: that setting is disabled",
        f"ORDER_TP_R={bad!r} is not a number over 0, up to 100: that setting is disabled",
    )


@pytest.mark.parametrize("bad", ["0", "-1", "100.5", "lots", "nan"])
def test_the_options_risk_out_of_range_is_off_and_said(monkeypatch, bad):
    monkeypatch.setenv("OPT_RISK_PERCENT", bad)
    config = Config.from_env(Path("/nonexistent"))

    assert config.opt_risk_percent is None
    assert config.env_warnings == (
        f"OPT_RISK_PERCENT={bad!r} is not a number over 0, up to 100: that setting is disabled",
    )
