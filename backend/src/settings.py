"""The settings the page overrides the environment's with (spec 24, ADR 0013):
validated here and nowhere else. They are kept in the kept state's `settings`
row, `{"version": 1, "overrides": {...}}`, which the backend reads at startup.
The recorded tickers (`gex_watchlist`, `liq_watchlist`) have no environment
variable: they are set here only, and their base is Config's default (none)."""

import logging
import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from typing import Any

from .config import (
    BRAKE_MOST,
    BRAKE_PAUSE_MOST,
    OFFSET_PERCENT_MAX,
    OFFSET_PERCENT_MIN,
    OPT_SELECTIONS,
    ORDER_TICKETS,
    ORDER_TYPES,
    Config,
)

logger = logging.getLogger(__name__)

MAX_TICKERS = 30
LOG_LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR")


class SettingError(ValueError):
    """An override that isn't valid; `field` is the one at fault."""

    def __init__(self, field: str, message: str):
        super().__init__(message)
        self.field = field


@dataclass(frozen=True)
class Field:
    kind: str  # text, int, float, tickers, level, optional, optional_int, choice, bool
    low: float = 0
    high: float = 0
    # An optional number: low itself isn't valid; None (clearing it) always is
    exclusive_low: bool = False
    choices: tuple[str, ...] = ()


# The settable fields, by Config's names: the 13 rows of spec 24's table (the
# spec says 11, miscounting), not api_port nor db_path
FIELDS: dict[str, Field] = {
    "ib_host": Field("text"),
    "ib_client_id": Field("int", 0, 999999),
    "gex_watchlist": Field("tickers"),
    "gex_cycle_seconds": Field("float", 10, 3600),
    "gex_batch_size": Field("int", 1, 100),
    "gex_batch_timeout": Field("float", 0.5, 30),
    "gex_em_multiple": Field("float", 0.5, 5),
    "gex_strike_window_pct": Field("float", 0.5, 20),
    "liq_watchlist": Field("tickers"),
    "liq_depth_rows": Field("int", 1, 50),
    "liq_sample_seconds": Field("float", 0.5, 60),
    "candle_history_sessions": Field("int", 1, 60),
    "premarket_candles": Field("bool"),
    "log_level": Field("level"),
    # Trading (spec 25)
    "order_budget_percent": Field("optional", 0, 100, exclusive_low=True),
    "daily_loss_percent": Field("optional", 0, 100, exclusive_low=True),
    # The Trading Brake (spec 80)
    "brake_losing_streak": Field("optional_int", 1, BRAKE_MOST),
    "brake_pause_minutes": Field("int", 1, BRAKE_PAUSE_MOST),
    "brake_max_opens": Field("optional_int", 1, BRAKE_MOST),
    "order_type": Field("choice", choices=ORDER_TYPES),
    "order_sl_percent": Field("optional", 0, 100),
    "order_tp_percent": Field("optional", 0, 100),
    "order_risk_percent": Field("optional", 0, 100, exclusive_low=True),
    "order_tp_r": Field("optional", 0, 100, exclusive_low=True),
    "order_outside_rth_offset_percent": Field("float", OFFSET_PERCENT_MIN, OFFSET_PERCENT_MAX),
    "order_ticket": Field("choice", choices=ORDER_TICKETS),
    "opt_budget_percent": Field("optional", 0, 100, exclusive_low=True),
    "opt_risk_percent": Field("optional", 0, 100, exclusive_low=True),
    "opt_order_type": Field("choice", choices=ORDER_TYPES),
    "opt_sl_percent": Field("optional", 0, 100),
    "opt_tp_percent": Field("optional", 0, 100),
    "opt_selection": Field("choice", choices=OPT_SELECTIONS),
    "opt_order_ticket": Field("choice", choices=ORDER_TICKETS),
    # The index futures' (spec 72)
    "fut_budget_percent": Field("optional", 0, 100, exclusive_low=True),
    "fut_risk_percent": Field("optional", 0, 100, exclusive_low=True),
    "fut_order_ticket": Field("choice", choices=ORDER_TICKETS),
    "fut_order_type": Field("choice", choices=ORDER_TYPES),
    "fut_sl_percent": Field("optional", 0, 100),
    "fut_tp_percent": Field("optional", 0, 100),
    "fut_tp_r": Field("optional", 0, 100, exclusive_low=True),
    "opt_min_volume": Field("int", 0, 1_000_000),
    "opt_min_delta": Field("float", 0, 1),
    "opt_target_delta": Field("float", 0, 1),
    "opt_num_strikes": Field("int", 1, 100),
    "opt_allow_0dte": Field("bool"),
    # The IV filter (spec 36). The ratio's high end is only a sanity bound
    "opt_max_iv_rank": Field("optional", 0, 1),
    "opt_max_iv_hv_ratio": Field("optional", 0, 100, exclusive_low=True),
    # The companion's limits (spec 57)
    "companion_min_interval_minutes": Field("int", 1, 120),
    "companion_review_minutes": Field("int", 1, 240),
    "companion_daily_calls": Field("int", 0, 1000),
    "companion_max_usage_percent": Field("int", 1, 100),
}


def _number(name: str, field: Field, value: Any):
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise SettingError(name, f"{name} must be a number")
    if not math.isfinite(value):
        raise SettingError(name, f"{name} must be a finite number")
    if field.kind in ("int", "optional_int") and value != int(value):
        raise SettingError(name, f"{name} must be a whole number")
    if not field.low <= value <= field.high:
        raise SettingError(name, f"{name} must be between {field.low:g} and {field.high:g}")
    return int(value) if field.kind in ("int", "optional_int") else value


def _valid(name: str, field: Field, value: Any):
    if field.kind in ("int", "float"):
        return _number(name, field, value)
    if field.kind in ("optional", "optional_int"):
        if value is None:
            return None
        number = _number(name, field, value)
        if field.exclusive_low and number <= field.low:
            raise SettingError(name, f"{name} must be over {field.low:g} and at most {field.high:g}")
        return number
    if field.kind == "choice":
        wanted = value.strip().lower() if isinstance(value, str) else ""
        for choice in field.choices:
            if choice.lower() == wanted:
                return choice
        raise SettingError(name, f"{name} must be one of {', '.join(field.choices)}")
    if field.kind == "bool":
        if not isinstance(value, bool):
            raise SettingError(name, f"{name} must be true or false")
        return value
    if field.kind == "text":
        if not isinstance(value, str) or not value.strip():
            raise SettingError(name, f"{name} must be some text")
        return value.strip()
    if field.kind == "level":
        if not isinstance(value, str) or value.strip().upper() not in LOG_LEVELS:
            raise SettingError(name, f"{name} must be one of {', '.join(LOG_LEVELS)}")
        return value.strip().upper()
    # tickers
    if not isinstance(value, list) or not all(isinstance(t, str) for t in value):
        raise SettingError(name, f"{name} must be a list of tickers")
    tickers = list(dict.fromkeys(t for t in (t.strip().upper() for t in value) if t))
    if len(tickers) > MAX_TICKERS:
        raise SettingError(name, f"{name} holds {MAX_TICKERS} tickers at most")
    return tickers


def validate(overrides: Mapping[str, Any]) -> dict[str, Any]:
    """The overrides normalised (trimmed, upper case, no repeats), or a
    SettingError for the first unknown field or value out of range."""
    valid = {}
    for name, value in overrides.items():
        field = FIELDS.get(name)
        if field is None:
            raise SettingError(name, f"{name} is not a setting")
        valid[name] = _valid(name, field, value)
    return valid


def usable(overrides: Mapping[str, Any]) -> dict[str, Any]:
    """The overrides that are valid one by one, the others dropped with a
    warning: what a stored set (written by an older version, or by hand) gives."""
    kept = {}
    for name, value in overrides.items():
        try:
            kept.update(validate({name: value}))
        except SettingError as error:
            logger.warning("Stored setting dropped: %s", error)
    return kept


def overrides_of(row: Any) -> dict[str, Any] | None:
    """The overrides in a `settings` row of the kept state, None if it isn't one."""
    if not isinstance(row, dict) or row.get("version") != 1:
        return None
    overrides = row.get("overrides")
    return overrides if isinstance(overrides, dict) else None


def values(config: Config) -> dict[str, Any]:
    """The settable fields of config, as JSON."""
    out = {name: getattr(config, name) for name in FIELDS}
    for name in ("gex_watchlist", "liq_watchlist"):
        out[name] = list(out[name])
    return out


class Settings:
    """The environment's Config and the overrides laid over it."""

    def __init__(self, env: Config):
        self.env = env
        self.overrides: dict[str, Any] = {}
        self.effective = env
        # Called with the effective Config after each replace
        self.on_change: list[Callable[[Config], None]] = []

    def replace(self, overrides: Mapping[str, Any]) -> set[str]:
        """Make these the whole set of overrides (an empty one clears it); a
        SettingError keeps the previous set. Returns the fields whose
        effective value changed."""
        before = values(self.effective)
        valid = validate(overrides)
        applied = {
            name: tuple(value) if isinstance(value, list) else value
            for name, value in valid.items()
        }
        self.overrides = valid
        self.effective = replace(self.env, **applied)
        # One listener failing leaves neither the rest unapplied nor a 500
        for listener in list(self.on_change):
            try:
                listener(self.effective)
            except Exception:
                logger.exception("A settings listener failed")
        after = values(self.effective)
        return {name for name in after if after[name] != before[name]}

    def told(self) -> dict[str, dict[str, Any]]:
        return {"env": values(self.env), "effective": values(self.effective)}
