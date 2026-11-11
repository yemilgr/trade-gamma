"""Settings read from the environment (docs/SPEC.md §5)."""

from pathlib import Path

from src import config
from src.config import Config


def test_the_watchlist_and_the_database_have_defaults(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("GEX_WATCHLIST", raising=False)
    monkeypatch.delenv("GEX_DB_PATH", raising=False)

    loaded = Config.from_env()

    assert loaded.gex_watchlist == ("SPY", "QQQ")
    assert loaded.gex_db_path == Path("data/tradekit.sqlite")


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


def test_the_watchlist_is_a_comma_separated_list_of_upper_case_tickers(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.setenv("GEX_WATCHLIST", " spy, iwm ,,SPX ")

    assert Config.from_env().gex_watchlist == ("SPY", "IWM", "SPX")


def test_an_empty_watchlist_is_no_tickers(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.setenv("GEX_WATCHLIST", "")

    assert Config.from_env().gex_watchlist == ()


def test_the_liquidity_watchlist_is_spy_and_qqq_unless_set(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("LIQ_WATCHLIST", raising=False)
    assert Config.from_env().liq_watchlist == ("SPY", "QQQ")

    monkeypatch.setenv("LIQ_WATCHLIST", "")
    assert Config.from_env().liq_watchlist == ()

    monkeypatch.setenv("LIQ_WATCHLIST", " spy, iwm")
    assert Config.from_env().liq_watchlist == ("SPY", "IWM")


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
    assert (loaded.opt_num_strikes, loaded.opt_allow_0dte) == (20, True)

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
