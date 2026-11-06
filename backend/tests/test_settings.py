"""The settings the page overrides the environment's with (spec 24, ADR 0005),
in memory only."""

import pytest

from src.config import Config
from src.settings import FIELDS, SettingError, Settings, validate

# (field, lowest valid, highest valid, just under, just over)
RANGES = [
    ("ib_client_id", 0, 999999, -1, 1000000),
    ("gex_cycle_seconds", 10, 3600, 9.9, 3600.1),
    ("gex_batch_size", 1, 100, 0, 101),
    ("gex_batch_timeout", 0.5, 30, 0.4, 30.1),
    ("gex_em_multiple", 0.5, 5, 0.4, 5.1),
    ("gex_strike_window_pct", 0.5, 20, 0.4, 20.1),
    ("liq_depth_rows", 1, 50, 0, 51),
    ("liq_sample_seconds", 0.5, 60, 0.4, 60.1),
    ("candle_history_sessions", 1, 60, 0, 61),
]


@pytest.mark.parametrize(("field", "low", "high", "under", "over"), RANGES)
def test_a_number_is_valid_from_its_lowest_to_its_highest(field, low, high, under, over):
    assert validate({field: low}) == {field: low}
    assert validate({field: high}) == {field: high}
    for bad in (under, over):
        with pytest.raises(SettingError) as raised:
            validate({field: bad})
        assert raised.value.field == field


@pytest.mark.parametrize("bad", ["5", None, True, [], float("nan")])
def test_a_number_must_be_a_number(bad):
    with pytest.raises(SettingError):
        validate({"gex_cycle_seconds": bad})


def test_a_whole_number_setting_refuses_a_fraction():
    with pytest.raises(SettingError):
        validate({"gex_batch_size": 80.5})


def test_the_host_is_trimmed_and_not_empty():
    assert validate({"ib_host": " 10.0.0.2 "}) == {"ib_host": "10.0.0.2"}
    for bad in ("", "  ", 5):
        with pytest.raises(SettingError):
            validate({"ib_host": bad})


def test_the_log_level_is_one_of_four():
    for level in ("DEBUG", "INFO", "WARNING", "ERROR"):
        assert validate({"log_level": level}) == {"log_level": level}
    with pytest.raises(SettingError):
        validate({"log_level": "TRACE"})


def test_a_watchlist_is_upper_case_trimmed_and_without_repeats():
    assert validate({"gex_watchlist": [" spy", "QQQ", "SPY", ""]}) == {
        "gex_watchlist": ["SPY", "QQQ"]
    }
    assert validate({"liq_watchlist": []}) == {"liq_watchlist": []}


def test_a_watchlist_holds_30_tickers_at_most():
    assert len(validate({"gex_watchlist": [f"T{n}" for n in range(30)]})["gex_watchlist"]) == 30
    with pytest.raises(SettingError) as raised:
        validate({"liq_watchlist": [f"T{n}" for n in range(31)]})
    assert raised.value.field == "liq_watchlist"
    with pytest.raises(SettingError):
        validate({"gex_watchlist": "SPY,QQQ"})
    with pytest.raises(SettingError):
        validate({"gex_watchlist": [1]})


def test_there_are_the_tables_13_settings_and_not_the_port_nor_the_database():
    assert len(FIELDS) == 13
    for field in ("api_port", "gex_db_path", "nope"):
        with pytest.raises(SettingError) as raised:
            validate({field: 1})
        assert raised.value.field == field


def test_the_environments_values_and_the_effective_ones_are_told(serve, ports):
    with serve(ports.listen(), gex_cycle_seconds=30, gex_watchlist=("SPY",)) as client:
        answer = client.get("/api/settings").json()

    assert set(answer) == {"env", "effective"}
    assert set(answer["env"]) == set(FIELDS)
    assert answer["env"]["gex_cycle_seconds"] == 30
    assert answer["env"]["gex_watchlist"] == ["SPY"]
    assert answer["effective"] == answer["env"]


def test_overrides_are_laid_over_the_environment_and_leave_it_untouched(serve, ports):
    with serve(ports.listen(), gex_cycle_seconds=30) as client:
        put = client.put("/api/settings", json={"gex_cycle_seconds": 45, "ib_host": " h "})
        answer = client.get("/api/settings").json()

    assert put.status_code == 204
    assert answer["env"]["gex_cycle_seconds"] == 30
    assert answer["effective"]["gex_cycle_seconds"] == 45
    assert answer["effective"]["ib_host"] == "h"
    assert answer["effective"]["gex_batch_size"] == answer["env"]["gex_batch_size"]


def test_put_replaces_the_whole_set_and_an_empty_one_clears_it(serve, ports):
    with serve(ports.listen()) as client:
        client.put("/api/settings", json={"gex_cycle_seconds": 45, "gex_batch_size": 10})
        client.put("/api/settings", json={"gex_batch_size": 20})
        second = client.get("/api/settings").json()
        client.put("/api/settings", json={})
        cleared = client.get("/api/settings").json()

    assert second["effective"]["gex_cycle_seconds"] == second["env"]["gex_cycle_seconds"]
    assert second["effective"]["gex_batch_size"] == 20
    assert cleared["effective"] == cleared["env"]


def test_an_empty_watchlist_override_is_none_not_no_override(serve, ports):
    with serve(ports.listen(), gex_watchlist=("SPY",)) as client:
        client.put("/api/settings", json={"gex_watchlist": []})
        none = client.get("/api/settings").json()["effective"]["gex_watchlist"]
        client.put("/api/settings", json={})
        inherited = client.get("/api/settings").json()["effective"]["gex_watchlist"]

    assert none == []
    assert inherited == ["SPY"]


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"nope": 1}, "nope"),
        ({"api_port": 9000}, "api_port"),
        ({"gex_db_path": "x"}, "gex_db_path"),
        ({"gex_batch_size": 1000}, "gex_batch_size"),
    ],
)
def test_a_refused_set_is_a_422_and_the_previous_one_is_kept(serve, ports, body, field):
    with serve(ports.listen()) as client:
        client.put("/api/settings", json={"gex_cycle_seconds": 45})
        refused = client.put("/api/settings", json={"gex_cycle_seconds": 50, **body})
        kept = client.get("/api/settings").json()["effective"]["gex_cycle_seconds"]

    assert refused.status_code == 422
    assert refused.json()["field"] == field
    assert refused.json()["error"]
    assert kept == 45


def test_a_body_that_is_not_an_object_is_a_422(serve, ports):
    with serve(ports.listen()) as client:
        assert client.put("/api/settings", json=[1]).status_code == 422
        assert client.put("/api/settings", content=b"{").status_code == 422


def test_the_settings_need_no_ib_and_an_environment_out_of_range_still_works(serve, ports):
    with serve(ports.free(), gex_batch_size=500) as client:
        answer = client.get("/api/settings")
        put = client.put("/api/settings", json={"gex_cycle_seconds": 20})

    assert answer.status_code == 200
    assert answer.json()["effective"]["gex_batch_size"] == 500
    assert put.status_code == 204


def test_a_failing_listener_does_not_stop_the_others_nor_raise(caplog):
    settings = Settings(Config.from_env(None))
    heard = []

    def broken(config):
        raise RuntimeError("boom")

    settings.on_change += [broken, heard.append]
    settings.replace({"gex_batch_size": 7})
    assert len(heard) == 1 and heard[0].gex_batch_size == 7
    assert settings.effective.gex_batch_size == 7
    assert "A settings listener failed" in caplog.text


def test_replace_says_which_fields_changed_in_effect():
    settings = Settings(Config.from_env(None))
    size = settings.effective.gex_batch_size

    assert settings.replace({"gex_batch_size": size}) == set()
    assert settings.replace({"gex_batch_size": size + 1, "log_level": "DEBUG"}) == {
        "gex_batch_size",
        "log_level",
    }
    assert settings.replace({"log_level": "DEBUG"}) == {"gex_batch_size"}
    assert settings.replace({"log_level": "DEBUG"}) == set()
