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


def test_there_are_the_tables_settings_and_not_the_port_nor_the_database():
    assert len(FIELDS) == 48
    for field in ("api_port", "db_path", "nope"):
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
        ({"db_path": "x"}, "db_path"),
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


TRADING_PERCENTS = ["order_budget_percent", "daily_loss_percent", "order_sl_percent", "order_tp_percent",
                    "opt_budget_percent", "opt_sl_percent", "opt_tp_percent",
                    "order_risk_percent", "opt_risk_percent", "order_tp_r"]


@pytest.mark.parametrize("field", ["order_budget_percent", "daily_loss_percent", "opt_budget_percent",
                                   "order_risk_percent", "opt_risk_percent", "order_tp_r"])
def test_the_budget_and_the_loss_limit_are_over_0_up_to_100(field):
    assert validate({field: 0.1}) == {field: 0.1}
    assert validate({field: 100}) == {field: 100}
    for bad in (0, -1, 100.1):
        with pytest.raises(SettingError) as raised:
            validate({field: bad})
        assert raised.value.field == field


@pytest.mark.parametrize("field", ["order_sl_percent", "order_tp_percent", "opt_sl_percent", "opt_tp_percent"])
def test_the_stop_and_the_target_are_from_0_to_100(field):
    assert validate({field: 0}) == {field: 0}
    assert validate({field: 100}) == {field: 100}
    for bad in (-0.1, 100.1):
        with pytest.raises(SettingError) as raised:
            validate({field: bad})
        assert raised.value.field == field


@pytest.mark.parametrize("field", TRADING_PERCENTS)
def test_a_percent_may_be_cleared_with_none_but_not_be_text_or_a_boolean(field):
    assert validate({field: None}) == {field: None}
    for bad in ("5", True, [], float("nan")):
        with pytest.raises(SettingError):
            validate({field: bad})


def test_the_order_type_and_the_contract_selection_are_one_of_their_choices():
    assert validate({"order_type": " mkt "}) == {"order_type": "MKT"}
    assert validate({"order_type": "LMT"}) == {"order_type": "LMT"}
    assert validate({"opt_selection": " Manual"}) == {"opt_selection": "manual"}
    assert validate({"opt_order_type": " mkt "}) == {"opt_order_type": "MKT"}
    for field, bad in (("opt_order_type", "STP"), ("order_type", "STP"), ("opt_selection", "x"), ("order_type", 1)):
        with pytest.raises(SettingError) as raised:
            validate({field: bad})
        assert raised.value.field == field


def test_the_trading_settings_default_and_are_told(serve, ports):
    with serve(ports.listen()) as client:
        env = client.get("/api/settings").json()["env"]

    assert env["order_type"] == "LMT"
    assert env["opt_selection"] == "auto"
    for field in TRADING_PERCENTS:
        assert env[field] is None


def test_a_null_override_clears_an_environment_percent(serve, ports):
    with serve(ports.listen(), order_sl_percent=20.0) as client:
        client.put("/api/settings", json={"order_sl_percent": None})
        cleared = client.get("/api/settings").json()
        client.put("/api/settings", json={})
        inherited = client.get("/api/settings").json()["effective"]["order_sl_percent"]

    assert cleared["env"]["order_sl_percent"] == 20.0
    assert cleared["effective"]["order_sl_percent"] is None
    assert inherited == 20.0


TRADING_NAMES = ("opt_selection", "daily_loss_percent", "opt_budget_percent", "opt_order_type",
                 "opt_sl_percent", "opt_tp_percent", "opt_max_iv_rank", "opt_max_iv_hv_ratio")


def test_no_trading_setting_reloads_the_charts_nor_refreshes_a_consumer():
    from src.api import GEX_FIELDS, VISIBLE_FIELDS

    trading = {name for name in FIELDS if name.startswith("order_") or name in TRADING_NAMES}
    assert len(trading) == 16
    assert not trading & VISIBLE_FIELDS
    assert not trading & GEX_FIELDS


def test_the_option_selection_filters_are_in_range_and_the_0dte_flag_is_a_boolean():
    assert validate({"opt_min_volume": 200, "opt_min_delta": 0.3, "opt_target_delta": 0.5, "opt_num_strikes": 10}) == {
        "opt_min_volume": 200,
        "opt_min_delta": 0.3,
        "opt_target_delta": 0.5,
        "opt_num_strikes": 10,
    }
    assert validate({"opt_allow_0dte": False}) == {"opt_allow_0dte": False}
    for field, bad in (
        ("opt_min_volume", -1),
        ("opt_min_volume", 1.5),
        ("opt_min_delta", 1.5),
        ("opt_target_delta", -0.1),
        ("opt_num_strikes", 0),
        ("opt_allow_0dte", "false"),
        ("opt_allow_0dte", 0),
    ):
        with pytest.raises(SettingError) as raised:
            validate({field: bad})
        assert raised.value.field == field


def test_the_iv_rank_s_cap_is_from_0_to_1_and_the_iv_hv_one_over_0():
    for valid in (
        {"opt_max_iv_rank": 0},
        {"opt_max_iv_rank": 1},
        {"opt_max_iv_hv_ratio": 0.1},
        {"opt_max_iv_hv_ratio": 100},
        {"opt_max_iv_rank": None, "opt_max_iv_hv_ratio": None},
    ):
        assert validate(valid) == valid
    for field, bad in (
        ("opt_max_iv_rank", -0.1),
        ("opt_max_iv_rank", 70),
        ("opt_max_iv_rank", "0.7"),
        ("opt_max_iv_hv_ratio", 0),
        ("opt_max_iv_hv_ratio", -1),
        ("opt_max_iv_hv_ratio", 100.1),
        ("opt_max_iv_hv_ratio", float("inf")),
    ):
        with pytest.raises(SettingError) as raised:
            validate({field: bad})
        assert raised.value.field == field


def test_an_iv_cap_is_overridden_from_the_page_and_null_disables_it(serve, ports):
    with serve(ports.listen(), opt_max_iv_rank=0.7) as client:
        put = client.put("/api/settings", json={"opt_max_iv_rank": None, "opt_max_iv_hv_ratio": 1.5})
        answer = client.get("/api/settings").json()
        refused = client.put("/api/settings", json={"opt_max_iv_rank": 2})
        kept_on = client.get("/api/settings").json()["effective"]

    assert put.status_code == 204
    assert (answer["env"]["opt_max_iv_rank"], answer["env"]["opt_max_iv_hv_ratio"]) == (0.7, None)
    assert answer["effective"]["opt_max_iv_rank"] is None
    assert answer["effective"]["opt_max_iv_hv_ratio"] == 1.5
    assert (refused.status_code, refused.json()["field"]) == (422, "opt_max_iv_rank")
    assert kept_on == answer["effective"]


# Kept in the kept state (ADR 0013, spec 40)


def kept(client):
    return client.get("/api/kept-state").json().get("settings")


def test_an_override_put_is_kept_and_in_force_after_a_restart_with_no_page(serve, ports):
    with serve(ports.free(), gex_cycle_seconds=30) as client:
        client.put("/api/settings", json={"gex_cycle_seconds": 45})
        assert kept(client) == {"version": 1, "overrides": {"gex_cycle_seconds": 45}}

    with serve(ports.free(), gex_cycle_seconds=30) as client:
        answer = client.get("/api/settings").json()
        assert answer["env"]["gex_cycle_seconds"] == 30
        assert answer["effective"]["gex_cycle_seconds"] == 45


def test_resetting_the_overrides_updates_the_row_and_the_environment_comes_back(serve, ports):
    with serve(ports.free(), gex_cycle_seconds=30) as client:
        client.put("/api/settings", json={"gex_cycle_seconds": 45, "gex_batch_size": 10})
        client.put("/api/settings", json={"gex_batch_size": 10})
        assert kept(client)["overrides"] == {"gex_batch_size": 10}
        client.put("/api/settings", json={})
        assert kept(client) == {"version": 1, "overrides": {}}

    with serve(ports.free(), gex_cycle_seconds=30) as client:
        assert client.get("/api/settings").json()["effective"] == client.get("/api/settings").json()["env"]


def test_a_refused_set_is_not_kept(serve, ports):
    with serve(ports.free()) as client:
        client.put("/api/settings", json={"gex_cycle_seconds": 45})
        assert client.put("/api/settings", json={"gex_cycle_seconds": 1}).status_code == 422
        assert kept(client)["overrides"] == {"gex_cycle_seconds": 45}


def test_the_row_put_through_the_kept_state_is_validated_and_applied_too(serve, ports):
    with serve(ports.free(), gex_cycle_seconds=30) as client:
        row = {"version": 1, "overrides": {"gex_cycle_seconds": 45}}
        assert client.put("/api/kept-state/settings", json={"value": row}).status_code == 204
        assert client.get("/api/settings").json()["effective"]["gex_cycle_seconds"] == 45

        bad = {"version": 1, "overrides": {"gex_cycle_seconds": 1}}
        refused = client.put("/api/kept-state/settings", json={"value": bad})
        assert (refused.status_code, refused.json()["field"]) == (422, "gex_cycle_seconds")
        assert client.put("/api/kept-state/settings", json={"value": 3}).status_code == 422
        assert kept(client) == row


def test_forgetting_the_row_goes_back_to_the_environment(serve, ports):
    with serve(ports.free(), gex_cycle_seconds=30) as client:
        client.put("/api/settings", json={"gex_cycle_seconds": 45})
        assert client.delete("/api/kept-state/settings").status_code == 204
        assert kept(client) is None
        assert client.get("/api/settings").json()["effective"]["gex_cycle_seconds"] == 30


def test_a_stored_field_that_is_no_longer_valid_is_dropped_and_the_rest_applies(
    serve, ports, db_path, caplog
):
    with serve(ports.free()) as client:
        client.put("/api/kept-state/settings", json={"value": {"version": 1, "overrides": {}}})
    # What an older version, or a hand, left: one field out of range, one unknown
    import json
    import sqlite3

    stored = {"version": 1, "overrides": {"gex_cycle_seconds": 1, "ib_host": "h", "nope": 1}}
    with sqlite3.connect(db_path) as db:
        db.execute("UPDATE kept_state SET value = ?", (json.dumps(stored),))

    with serve(ports.free(), gex_cycle_seconds=30) as client:
        effective = client.get("/api/settings").json()["effective"]
        assert (effective["gex_cycle_seconds"], effective["ib_host"]) == (30, "h")


def test_a_stored_row_of_another_shape_is_ignored(serve, ports, db_path):
    with serve(ports.free()) as client:
        client.put("/api/kept-state/settings", json={"value": {"version": 1, "overrides": {}}})
    import sqlite3

    with sqlite3.connect(db_path) as db:
        db.execute("UPDATE kept_state SET value = '[1]'")

    with serve(ports.free(), gex_cycle_seconds=30) as client:
        assert client.get("/api/settings").json()["effective"]["gex_cycle_seconds"] == 30


def test_the_port_and_the_database_stay_unsettable_through_the_row(serve, ports):
    with serve(ports.free()) as client:
        row = {"version": 1, "overrides": {"api_port": 1234}}
        refused = client.put("/api/kept-state/settings", json={"value": row})
        assert (refused.status_code, refused.json()["field"]) == (422, "api_port")


def test_the_order_ticket_is_the_dialog_unless_set_to_the_chart(monkeypatch):
    monkeypatch.delenv("ORDER_TICKET", raising=False)
    assert Config.from_env(None).order_ticket == "dialog"
    monkeypatch.setenv("ORDER_TICKET", "Chart")
    assert Config.from_env(None).order_ticket == "chart"

    assert validate({"order_ticket": " Chart "}) == {"order_ticket": "chart"}
    with pytest.raises(SettingError) as raised:
        validate({"order_ticket": "modal"})
    assert raised.value.field == "order_ticket"


def test_a_futures_order_ticket_is_its_own(monkeypatch):
    monkeypatch.setenv("ORDER_TICKET", "chart")
    monkeypatch.delenv("FUT_ORDER_TICKET", raising=False)
    assert Config.from_env(None).fut_order_ticket == "dialog"
    monkeypatch.setenv("FUT_ORDER_TICKET", "Chart")
    assert Config.from_env(None).fut_order_ticket == "chart"

    assert validate({"fut_order_ticket": " Chart "}) == {"fut_order_ticket": "chart"}
    with pytest.raises(SettingError):
        validate({"fut_order_ticket": "modal"})


def test_the_options_order_ticket_is_its_own(monkeypatch):
    monkeypatch.setenv("ORDER_TICKET", "chart")
    monkeypatch.delenv("OPT_ORDER_TICKET", raising=False)
    assert Config.from_env(None).opt_order_ticket == "dialog"
    monkeypatch.setenv("OPT_ORDER_TICKET", "Chart")
    assert Config.from_env(None).opt_order_ticket == "chart"

    assert validate({"opt_order_ticket": " Chart "}) == {"opt_order_ticket": "chart"}
    with pytest.raises(SettingError):
        validate({"opt_order_ticket": "modal"})
