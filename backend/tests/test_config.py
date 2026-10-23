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


def test_the_watchlist_is_a_comma_separated_list_of_upper_case_tickers(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.setenv("GEX_WATCHLIST", " spy, iwm ,,SPX ")

    assert Config.from_env().gex_watchlist == ("SPY", "IWM", "SPX")


def test_an_empty_watchlist_is_no_tickers(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.setenv("GEX_WATCHLIST", "")

    assert Config.from_env().gex_watchlist == ()
