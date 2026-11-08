"""The pre-market candles setting (spec 30): off unless set, a boolean."""

import pytest

from src import config
from src.config import Config
from src.settings import SettingError, validate


def test_premarket_candles_are_off_unless_set(monkeypatch):
    monkeypatch.setattr(config, "load_dotenv", lambda *_: None)
    monkeypatch.delenv("PREMARKET_CANDLES", raising=False)
    assert Config.from_env().premarket_candles is False

    monkeypatch.setenv("PREMARKET_CANDLES", "true")
    assert Config.from_env().premarket_candles is True


def test_premarket_candles_is_a_boolean_setting():
    assert validate({"premarket_candles": True}) == {"premarket_candles": True}
    with pytest.raises(SettingError):
        validate({"premarket_candles": "yes"})
