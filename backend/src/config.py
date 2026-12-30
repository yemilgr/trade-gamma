"""Settings read from backend/.env; real environment variables take precedence."""

import math
import os
from collections.abc import Callable
from dataclasses import dataclass, field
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


def _env_optional_number(name: str) -> float | None:
    """The variable as a number, None if unset or not a finite one."""
    try:
        value = float(os.getenv(name, ""))
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def _env_cap(
    name: str,
    valid: Callable[[float], bool],
    wanted: str,
    warnings: list[str],
    what: str = "cap",
    then: str = "disabled",
) -> float | None:
    """Like `_env_optional_number`, None too for a number that isn't valid as
    a cap. One set but not valid adds to warnings: its cap is off unnoticed."""
    value = _env_optional_number(name)
    if value is not None and valid(value):
        return value
    if text := os.getenv(name, "").strip():
        warnings.append(f"{name}={text!r} is not {wanted}: that {what} is {then}")
    return None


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
# Where an Open of shares, or of a future, is set and sent from (specs 67 and 72)
ORDER_TICKETS = ("dialog", "chart")
# What `order_outside_rth_offset_percent` may be
OFFSET_PERCENT_MIN, OFFSET_PERCENT_MAX = 0.05, 10
# The highest losing streak and most Opens a day, and the longest pause, a day
BRAKE_MOST = 1000
BRAKE_PAUSE_MOST = 1440


@dataclass(frozen=True)
class Config:
    ib_host: str = "127.0.0.1"
    # Not trade-kit's (1), so both can be connected at once
    ib_client_id: int = 11
    # Tickers recorded in their regular hours with no client connected. Set
    # in Settings only (no environment variable): none until then
    gex_watchlist: tuple[str, ...] = ()
    # Stocks and ETFs whose trades are recorded while the market is open,
    # with no client connected. Set in Settings only: none until then
    liq_watchlist: tuple[str, ...] = ()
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
    db_path: Path = Path("data/tradegamma.sqlite")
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
    # The Trading Brake (spec 80): the losses in a row that pause the Opens, for
    # how long, and the most Opens a day. None switches a rule off
    brake_losing_streak: int | None = None
    brake_pause_minutes: int = 30
    brake_max_opens: int | None = None
    # The shares' only (spec 51): the % of net liquidation a blank quantity
    # risks at the stop, and the take profit as that many stop distances
    order_risk_percent: float | None = None
    order_tp_r: float | None = None
    # Where Open Long / Open Short of shares are set and sent (spec 67): the
    # page reads it, no order does
    order_ticket: str = "dialog"
    # The shares' orders outside regular hours (spec 66): how far past a stop's
    # trigger, or past the quote a Close reads, its limit is, in %
    order_outside_rth_offset_percent: float = 0.5
    # The same four for options, apart from the shares' (they don't inherit
    # ORDER_*)
    opt_budget_percent: float | None = None
    opt_order_type: str = "LMT"
    opt_sl_percent: float | None = None
    opt_tp_percent: float | None = None
    # The % of net liquidation a blank quantity of options risks (spec 69)
    opt_risk_percent: float | None = None
    opt_selection: str = "auto"
    # Where Buy Call / Buy Put are set and sent, as `order_ticket` (spec 79);
    # with the manual selection the page always takes the dialog
    opt_order_ticket: str = "dialog"
    # The index futures' (spec 72), apart from the shares': unset is off, never
    # theirs
    fut_order_type: str = "LMT"
    # Where their Open Long / Open Short are set and sent, as `order_ticket`
    fut_order_ticket: str = "dialog"
    fut_sl_percent: float | None = None
    fut_tp_percent: float | None = None
    fut_tp_r: float | None = None
    # A future's Budget is counted in margin, of the cash; its Risk is of the
    # net liquidation, as the shares'
    fut_budget_percent: float | None = None
    fut_risk_percent: float | None = None
    # The option selection's filters, environment only (spec 25)
    opt_min_volume: int = 500
    opt_min_delta: float = 0.25
    opt_target_delta: float = 0.40
    opt_num_strikes: int = 10
    opt_allow_0dte: bool = True
    # The IV filter on what Buy Call / Buy Put buys (spec 36); unset disables
    opt_max_iv_rank: float | None = None  # 0 to 1
    opt_max_iv_hv_ratio: float | None = None  # over 0
    # The companion's automatic calls (spec 57): the least between two of a
    # ticker, how often a held one is looked at again, the day's cap, and the
    # % of the subscription's 5-hour window from which there are none
    companion_min_interval_minutes: int = 3
    companion_review_minutes: int = 10
    companion_daily_calls: int = 60
    companion_max_usage_percent: int = 80
    api_port: int = 8000
    log_level: str = "INFO"
    # What of the environment was ignored, for setup_logging to say: it's read
    # before there are logs
    env_warnings: tuple[str, ...] = field(default=(), compare=False)

    @classmethod
    def from_env(cls, env_file: Path = ENV_FILE) -> "Config":
        """The settings of the environment and env_file (backend/.env, the
        desktop app's own in its data folder)."""
        load_dotenv(env_file)
        warnings: list[str] = []
        max_iv_rank = _env_cap(
            "OPT_MAX_IV_RANK", lambda cap: 0 <= cap <= 1, "a number from 0 to 1", warnings
        )
        max_iv_hv_ratio = _env_cap(
            "OPT_MAX_IV_HV_RATIO", lambda cap: cap > 0, "a number over 0", warnings
        )
        # Out of range they'd size an order, or place a leg, nobody asked for
        risk_percent, tp_r, opt_risk_percent = (
            _env_cap(
                name, lambda n: 0 < n <= 100, "a number over 0, up to 100", warnings, "setting"
            )
            for name in ("ORDER_RISK_PERCENT", "ORDER_TP_R", "OPT_RISK_PERCENT")
        )
        fut_tp_r, fut_risk_percent = (
            _env_cap(
                name, lambda n: 0 < n <= 100, "a number over 0, up to 100", warnings, "setting"
            )
            for name in ("FUT_TP_R", "FUT_RISK_PERCENT")
        )
        outside_rth_offset = _env_cap(
            "ORDER_OUTSIDE_RTH_OFFSET_PERCENT",
            lambda n: OFFSET_PERCENT_MIN <= n <= OFFSET_PERCENT_MAX,
            f"a number from {OFFSET_PERCENT_MIN:g} to {OFFSET_PERCENT_MAX:g}",
            warnings,
            "setting",
            "ignored",
        )
        streak, pause, max_opens = (
            _env_cap(
                name,
                lambda n, most=most: n == int(n) and 1 <= n <= most,
                f"a whole number from 1 to {most}",
                warnings,
                "setting",
                then,
            )
            for name, most, then in (
                ("BRAKE_LOSING_STREAK", BRAKE_MOST, "disabled"),
                ("BRAKE_PAUSE_MINUTES", BRAKE_PAUSE_MOST, "ignored"),
                ("BRAKE_MAX_OPENS", BRAKE_MOST, "disabled"),
            )
        )
        return cls(
            ib_host=os.getenv("IB_HOST", cls.ib_host),
            ib_client_id=_env_number("IB_CLIENT_ID", cls.ib_client_id),
            gex_cycle_seconds=_env_number("GEX_CYCLE_SECONDS", cls.gex_cycle_seconds),
            gex_batch_size=_env_number("GEX_BATCH_SIZE", cls.gex_batch_size),
            gex_batch_timeout=_env_number("GEX_BATCH_TIMEOUT", cls.gex_batch_timeout),
            gex_em_multiple=_env_number("GEX_EM_MULTIPLE", cls.gex_em_multiple),
            gex_strike_window_pct=_env_number("GEX_STRIKE_WINDOW_PCT", cls.gex_strike_window_pct),
            db_path=Path(os.getenv("DB_PATH", str(cls.db_path))),
            candle_history_sessions=_env_number(
                "CANDLE_HISTORY_SESSIONS", cls.candle_history_sessions
            ),
            premarket_candles=_env_bool("PREMARKET_CANDLES", cls.premarket_candles),
            liq_depth_rows=_env_number("LIQ_DEPTH_ROWS", cls.liq_depth_rows),
            liq_sample_seconds=_env_number("LIQ_SAMPLE_SECONDS", cls.liq_sample_seconds),
            order_budget_percent=_env_optional_number("ORDER_BUDGET_PERCENT"),
            daily_loss_percent=_env_optional_number("DAILY_LOSS_PERCENT"),
            brake_losing_streak=None if streak is None else int(streak),
            brake_pause_minutes=cls.brake_pause_minutes if pause is None else int(pause),
            brake_max_opens=None if max_opens is None else int(max_opens),
            order_type=_env_choice("ORDER_TYPE", ORDER_TYPES, cls.order_type),
            order_sl_percent=_env_optional_number("ORDER_SL_PERCENT"),
            order_tp_percent=_env_optional_number("ORDER_TP_PERCENT"),
            order_risk_percent=risk_percent,
            order_tp_r=tp_r,
            order_ticket=_env_choice("ORDER_TICKET", ORDER_TICKETS, cls.order_ticket),
            order_outside_rth_offset_percent=(
                outside_rth_offset or cls.order_outside_rth_offset_percent
            ),
            opt_budget_percent=_env_optional_number("OPT_BUDGET_PERCENT"),
            opt_order_type=_env_choice("OPT_ORDER_TYPE", ORDER_TYPES, cls.opt_order_type),
            opt_sl_percent=_env_optional_number("OPT_SL_PERCENT"),
            opt_tp_percent=_env_optional_number("OPT_TP_PERCENT"),
            opt_risk_percent=opt_risk_percent,
            opt_selection=_env_choice("OPT_SELECTION", OPT_SELECTIONS, cls.opt_selection),
            opt_order_ticket=_env_choice("OPT_ORDER_TICKET", ORDER_TICKETS, cls.opt_order_ticket),
            fut_order_ticket=_env_choice("FUT_ORDER_TICKET", ORDER_TICKETS, cls.fut_order_ticket),
            fut_order_type=_env_choice("FUT_ORDER_TYPE", ORDER_TYPES, cls.fut_order_type),
            fut_sl_percent=_env_optional_number("FUT_SL_PERCENT"),
            fut_tp_percent=_env_optional_number("FUT_TP_PERCENT"),
            fut_tp_r=fut_tp_r,
            fut_budget_percent=_env_optional_number("FUT_BUDGET_PERCENT"),
            fut_risk_percent=fut_risk_percent,
            opt_min_volume=_env_number("OPT_MIN_VOLUME", cls.opt_min_volume),
            opt_min_delta=_env_number("OPT_MIN_DELTA", cls.opt_min_delta),
            opt_target_delta=_env_number("OPT_TARGET_DELTA", cls.opt_target_delta),
            opt_num_strikes=_env_number("OPT_NUM_STRIKES", cls.opt_num_strikes),
            opt_allow_0dte=_env_bool("OPT_ALLOW_0DTE", cls.opt_allow_0dte),
            opt_max_iv_rank=max_iv_rank,
            opt_max_iv_hv_ratio=max_iv_hv_ratio,
            companion_min_interval_minutes=_env_number(
                "COMPANION_MIN_INTERVAL_MINUTES", cls.companion_min_interval_minutes
            ),
            companion_review_minutes=_env_number(
                "COMPANION_REVIEW_MINUTES", cls.companion_review_minutes
            ),
            companion_daily_calls=_env_number("COMPANION_DAILY_CALLS", cls.companion_daily_calls),
            companion_max_usage_percent=_env_number(
                "COMPANION_MAX_USAGE_PERCENT", cls.companion_max_usage_percent
            ),
            env_warnings=tuple(warnings),
            api_port=_env_number("API_PORT", cls.api_port),
            log_level=os.getenv("LOG_LEVEL", cls.log_level).upper(),
        )
