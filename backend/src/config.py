"""Settings read from backend/.env; real environment variables take precedence."""

import math
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def _env_number[N: (int, float)](name: str, default: N) -> N:
    """The variable as a number of default's type, or default if unset."""
    value = os.getenv(name)
    if value is None:
        return default
    kind = type(default)
    try:
        return kind(value)
    except ValueError:
        what = "an integer" if kind is int else "a number"
        raise ValueError(f"{name} must be {what}, got {value!r}") from None


def _env_tickers(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
    """The comma-separated tickers of the variable, upper case, or default if
    unset."""
    value = os.getenv(name)
    if value is None:
        return default
    return tuple(t for t in (part.strip().upper() for part in value.split(",")) if t)


def _env_percent(name: str) -> float | None:
    """The variable as a number, None if unset or not a finite one."""
    try:
        value = float(os.getenv(name, ""))
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def _env_bool(name: str, default: bool) -> bool:
    """The variable as a boolean (0, false, no and off are false; 1, true,
    yes and on true), default if unset or none of them."""
    value = os.getenv(name, "").strip().lower()
    if value in ("1", "true", "yes", "on"):
        return True
    if value in ("0", "false", "no", "off"):
        return False
    return default


def _env_choice(name: str, choices: tuple[str, ...], default: str) -> str:
    """The variable as one of choices (case-insensitive, as they are spelled),
    default if unset or none of them."""
    value = os.getenv(name, "").strip()
    return next((c for c in choices if c.lower() == value.lower()), default)


ORDER_TYPES = ("MKT", "LMT")
OPT_SELECTIONS = ("auto", "manual")


@dataclass(frozen=True)
class Config:
    ib_host: str = "127.0.0.1"
    # Not trade-kit's (1), so both can be connected at once
    ib_client_id: int = 11
    # Tickers recorded in their regular hours with no client connected
    gex_watchlist: tuple[str, ...] = ("SPY", "QQQ")
    # Stocks and ETFs whose trades are recorded while the market is open,
    # with no client connected
    liq_watchlist: tuple[str, ...] = ("SPY", "QQQ")
    # Seconds from the start of one cycle of snapshots to the next
    gex_cycle_seconds: float = 60.0
    # Option contracts requested from IB at once, and how long a batch waits
    # for more of their data after the last that arrived (s)
    gex_batch_size: int = 80
    gex_batch_timeout: float = 3.0
    # Each expiration's strike window: ±this many of its expected moves in
    # the ticker's snapshot before, but never wider than ±this % of the spot,
    # which is also the window of an expiration with no expected move
    gex_em_multiple: float = 2.0
    gex_strike_window_pct: float = 3.0
    # The recordings' SQLite file, relative to where the backend runs
    gex_db_path: Path = Path("data/tradekit.sqlite")
    # Sessions of candles each load brings, the last one included, at every
    # interval
    candle_history_sessions: int = 20
    # Also the pre-market candles (4:00-9:30 ET) of the intervals that divide
    # the open, under the regular hours' (spec 30)
    premarket_candles: bool = False
    # The liquidity map: rows per side asked of IB for the book, and the
    # seconds between samples of it
    liq_depth_rows: int = 50
    liq_sample_seconds: float = 2.0
    # Trading (spec 25), read at each order. A percent unset is disabled: no
    # opening by budget without the first, nothing opened without the second,
    # no stop loss or take profit without theirs
    order_budget_percent: float | None = None
    daily_loss_percent: float | None = None
    order_type: str = "LMT"
    order_sl_percent: float | None = None
    order_tp_percent: float | None = None
    # The same four for options, apart from the shares' (they don't inherit
    # ORDER_*)
    opt_budget_percent: float | None = None
    opt_order_type: str = "LMT"
    opt_sl_percent: float | None = None
    opt_tp_percent: float | None = None
    opt_selection: str = "auto"
    # The option selection's filters, environment only (spec 25)
    opt_min_volume: int = 500
    opt_min_delta: float = 0.25
    opt_target_delta: float = 0.40
    opt_num_strikes: int = 20
    opt_allow_0dte: bool = True
    api_port: int = 8000
    log_level: str = "INFO"

    @classmethod
    def from_env(cls, env_file: Path = ENV_FILE) -> "Config":
        """The settings of the environment and env_file (backend/.env, the
        desktop app's own in its data folder)."""
        load_dotenv(env_file)
        return cls(
            ib_host=os.getenv("IB_HOST", cls.ib_host),
            ib_client_id=_env_number("IB_CLIENT_ID", cls.ib_client_id),
            gex_watchlist=_env_tickers("GEX_WATCHLIST", cls.gex_watchlist),
            liq_watchlist=_env_tickers("LIQ_WATCHLIST", cls.liq_watchlist),
            gex_cycle_seconds=_env_number("GEX_CYCLE_SECONDS", cls.gex_cycle_seconds),
            gex_batch_size=_env_number("GEX_BATCH_SIZE", cls.gex_batch_size),
            gex_batch_timeout=_env_number("GEX_BATCH_TIMEOUT", cls.gex_batch_timeout),
            gex_em_multiple=_env_number("GEX_EM_MULTIPLE", cls.gex_em_multiple),
            gex_strike_window_pct=_env_number("GEX_STRIKE_WINDOW_PCT", cls.gex_strike_window_pct),
            gex_db_path=Path(os.getenv("GEX_DB_PATH", str(cls.gex_db_path))),
            candle_history_sessions=_env_number(
                "CANDLE_HISTORY_SESSIONS", cls.candle_history_sessions
            ),
            premarket_candles=_env_bool("PREMARKET_CANDLES", cls.premarket_candles),
            liq_depth_rows=_env_number("LIQ_DEPTH_ROWS", cls.liq_depth_rows),
            liq_sample_seconds=_env_number("LIQ_SAMPLE_SECONDS", cls.liq_sample_seconds),
            order_budget_percent=_env_percent("ORDER_BUDGET_PERCENT"),
            daily_loss_percent=_env_percent("DAILY_LOSS_PERCENT"),
            order_type=_env_choice("ORDER_TYPE", ORDER_TYPES, cls.order_type),
            order_sl_percent=_env_percent("ORDER_SL_PERCENT"),
            order_tp_percent=_env_percent("ORDER_TP_PERCENT"),
            opt_budget_percent=_env_percent("OPT_BUDGET_PERCENT"),
            opt_order_type=_env_choice("OPT_ORDER_TYPE", ORDER_TYPES, cls.opt_order_type),
            opt_sl_percent=_env_percent("OPT_SL_PERCENT"),
            opt_tp_percent=_env_percent("OPT_TP_PERCENT"),
            opt_selection=_env_choice("OPT_SELECTION", OPT_SELECTIONS, cls.opt_selection),
            opt_min_volume=_env_number("OPT_MIN_VOLUME", cls.opt_min_volume),
            opt_min_delta=_env_number("OPT_MIN_DELTA", cls.opt_min_delta),
            opt_target_delta=_env_number("OPT_TARGET_DELTA", cls.opt_target_delta),
            opt_num_strikes=_env_number("OPT_NUM_STRIKES", cls.opt_num_strikes),
            opt_allow_0dte=_env_bool("OPT_ALLOW_0DTE", cls.opt_allow_0dte),
            api_port=_env_number("API_PORT", cls.api_port),
            log_level=os.getenv("LOG_LEVEL", cls.log_level).upper(),
        )
