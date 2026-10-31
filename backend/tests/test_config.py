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
    assert loaded.gex_db_path == Path("data/gex.sqlite")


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
