"""Opening positions from the app (spec 25, ADR 0006): every order goes through
`Orders`, which applies the rules of the spec whatever the page sends.

An Open is planned (`Plan`: what would be sent, priced and sized) and then,
if it's confirmed, placed as a Bracket. The rules that don't depend on the
instrument (the account, the Daily Loss Limit, the Budget, one order at a
time) and the Bracket itself are shared; the options' Open (ticket 04, the
ranking in `options.py`) only plans its own contract and price. Its contract
is the best of the ranking, or the one the request names by `con_id` (the
manual selection of ticket 05)."""

import asyncio
import logging
import math
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from ib_async import IB, Contract, LimitOrder, MarketOrder, Order, StopOrder, Ticker, Trade
from pydantic import BaseModel, FiniteFloat, Field, model_validator

from .candles import Interval
from .managed_trail import Mode
from .account import AccountStream
from .answers import answered
from .closing import Refused  # one for every order: the API answers it with a 409
from .config import Config
from .contracts import INDICES, Contracts, expiration_of
from .futures import closed_until, is_continuous, is_overnight, month_name, root_of, sizes_of
from .iv_context import IvHistory
from .level1 import Level1Lines
from .margins import Margin, Margins
from .market_session import EXTENDED, SHARE_TICK, Session, outside_rth
from .models import ET
from .options import (
    CONTRACT_MULTIPLIER,
    Criteria,
    Opt,
    at_entry,
    criteria_of,
    iv_capped,
    on_tick,
    opt_of,
    option_tick,
    rank,
    reject_context,
    reject_reason,
    risk_reason,
    tally,
    unavailable_measures,
)
from .protective import (
    ENTRY_REF,
    drawing_of,
    entry_ref,
    refuse_wrong_side_of_target,
    refuse_wrong_side_of_underlying,
    underlying_stop_order,
    wait_for_underlying,
    waiting_entries,
)
from .refused import Refused
from .sent_bracket import SentBracket
from .timing import OrderTiming, Timing as _Timing

Side = Literal["long", "short"]
# Where a waiting entry's price is, of the price now
EntrySide = Literal["above", "below"]

# How long the lines of the option contracts get to bring their quotes and greeks
log = logging.getLogger(__name__)

QUOTE_SECONDS = 3.0
# With a contract that qualifies already, how long the lines can stay silent
# before the choice is made with what has arrived (spec 48, ticket 03)
QUOTE_QUIET_SECONDS = 0.3
# How long the contract an automatic choice picked is kept for the order that
# confirms it (spec 48, ticket 04)
PICK_SECONDS = 10.0
# How recent the last tick of the underlying's open line must be to be its
# price for an option plan (spec 49, ticket 02): a quote frozen by a halt isn't
SPOT_FRESH_SECONDS = 5.0
# The same for the price of an order of shares in the pre-market and the
# post-market, whose quotes move less often; an older one isn't its price
EXTENDED_FRESH_SECONDS = 30.0
# How many 0.1 s a warm-up waits for the line the chart just opened to send a price
WARM_LINE_WAIT_TICKS = 30
# The longest an option plan waits for a warm-up of its symbol in flight
WARM_JOIN_SECONDS = 8.0


class OpenRequest(BaseModel):
    """An Open as the page asks it: the quantity, if none, the Risk's or the
    Budget's, and the stop loss's price, if none, the settings' percent's
    (shares only, spec 51), and the take profit's, if none, the settings'
    (shares only, spec 67). With `option`, a Buy Call or Buy Put of the
    ticker's options (always a long position: `side` is ignored), the contract
    the ranking's best unless `con_id` names one, and `underlying_stop` the
    price of the underlying its stop watches, if none, the settings' percent's
    of the premium (spec 69). With `entry_price`, the price a drawn position
    enters at (spec 75), the Open waits there with the drawing's stop and target,
    one per `drawing_id`, and `entry_side` is the one its preview gave; an
    option's entry and target are prices of the underlying, as its stop. An
    option bought now takes an `underlying_target` too, beside its
    `underlying_stop` and in the same order (spec 79)."""

    symbol: str
    side: Side = "long"
    quantity: int | None = None
    stop_price: FiniteFloat | None = None
    take_profit_price: FiniteFloat | None = None
    option: Literal["call", "put"] | None = None
    con_id: int | None = None
    underlying_stop: FiniteFloat | None = None
    # A future's from the page: the month it shows (202703), which a roll must not change under it
    contract_month: str | None = None
    entry_price: FiniteFloat | None = None
    entry_side: EntrySide | None = None
    drawing_id: str | None = Field(None, pattern=r"^[A-Za-z0-9-]{1,64}$")
    underlying_target: FiniteFloat | None = None


class CloseRequest(BaseModel):
    """What the Close and Close Half dialog confirms: the holding as shown
    (signed)."""

    quantity: FiniteFloat
    half: bool = False
    # 1–99 % of the holding, rounded up (the Shift+digit partials); not with `half`
    percent: int | None = Field(None, ge=1, le=99)

    @model_validator(mode="after")
    def _one_fraction(self):
        if self.half and self.percent is not None:
            raise ValueError("Give half or percent, not both")
        return self


class BreakEvenRequest(BaseModel):
    """What the BE Stop dialog confirms: the holding as shown (signed)."""

    quantity: FiniteFloat


class BracketRequest(BaseModel):
    """A Bracket put on a holding (spec 45): the `stop` and the `take_profit`
    prices (at least one) and the holding as shown (signed)."""

    stop: FiniteFloat | None = None
    take_profit: FiniteFloat | None = None
    quantity: FiniteFloat


class ProtectRequest(BaseModel):
    """A protective order placed on the chart (spec 37): the `kind` ('stop',
    'take_profit', 'trail', 'underlying_stop' or 'underlying_target', the last
    two at a price of the option's underlying), its `price` and the holding as shown (signed)."""

    kind: str
    price: FiniteFloat
    quantity: FiniteFloat


class TrailRequest(BaseModel):
    """A Managed Trail placed on the chart (spec 74): the price it follows
    (`source`), the stop it starts with (`price`), how it trails and the holding
    as shown (signed). With no `value` the click sets it: the distance from
    `price` to the market."""

    quantity: FiniteFloat
    source: Literal["share", "premium", "underlying"]
    price: FiniteFloat
    mode: Mode
    value: FiniteFloat | None = None
    interval: Interval = "5m"
    # `close`: at each candle's close, as candles always are
    move: Literal["live", "close"] = "live"
    # On the profit side of the market; None starts it now
    start_price: FiniteFloat | None = None


class TrailEditRequest(BaseModel):
    """A change to a Managed Trail: how it trails, `stop`, where the user
    drags it to, or `start_price`, the price a waiting one starts at (sent as
    null: now; left out: as it was)."""

    quantity: FiniteFloat
    mode: Mode | None = None
    value: FiniteFloat | None = None
    interval: Interval | None = None
    move: Literal["live", "close"] | None = None
    stop: FiniteFloat | None = None
    start_price: FiniteFloat | None = None


class PriceRequest(BaseModel):
    """The new price of a live order, dragged on the contract chart (spec 32);
    with `target`, that of an underlying stop's target (spec 75), not its stop."""

    price: FiniteFloat
    target: bool = False


class QuantityRequest(BaseModel):
    """What a live order, and the rest of its Bracket, is left with to fill."""

    quantity: int = Field(ge=1)


@dataclass(frozen=True)
class Sizing:
    """How the quantity of an Open was decided (specs 51 and 69)."""

    quantity: int
    by: Literal["risk", "budget", "typed"]
    # Sized by the Risk: what it alone would give, the dollars of each cap
    # (None for one that doesn't apply) and the cap that cut it, if one did
    uncapped: int | None = None
    caps: dict[str, float | None] | None = None
    cap: str | None = None


@dataclass(frozen=True)
class UnderlyingStop:
    """An option's stop at a price of its underlying (spec 69, ADR 0028), which
    is at `spot` now."""

    price: float
    underlying: Contract
    # Whether it waits for the underlying over the price (a put's)
    above: bool
    # Where the loss at the stop is reckoned from: the underlying now, or the
    # drawn entry of one that waits
    spot: float
    # And its target on the other side, in the same order
    target: float | None = None


@dataclass(frozen=True)
class Wait:
    """An Open that waits for the price of a drawn entry (spec 75, ADR 0036):
    where that is, which the price `now` hasn't reached."""

    price: float
    drawing_id: str
    now: float
    # Whether the entry is over the price now
    above: bool

    @property
    def side(self) -> EntrySide:
        return "above" if self.above else "below"


@dataclass(frozen=True)
class Plan:
    """What an Open would send."""

    contract: Contract
    symbol: str
    side: Side
    order_type: str
    entry: float
    quantity: int
    stop_loss: float | None
    take_profit: float | None
    # Shares per unit, and the option's contract data if it's one
    multiplier: float = 1
    option: dict | None = None
    # An index future's (spec 72): {root, contract_month, multiplier}, and the
    # margin and commission of one of its contracts
    future: dict | None = None
    margin: Margin = Margin()
    # What the legs were worked out from, so a page quoting the entry live can
    # work them out again
    stop_loss_percent: float | None = None
    take_profit_percent: float | None = None
    tick: float = 0.01
    # An Open of shares' (spec 51): the stop typed and the stop distances the
    # take profit is at
    stop_price: float | None = None
    take_profit_price: float | None = None
    take_profit_multiple: float | None = None
    # The Risk ({dollars, percent}, None when off) and the sizing
    risk: dict | None = None
    sizing: Sizing | None = None
    # An option's, what the IV filter says (`Orders._iv_report`), its
    # underlying stop, which takes the place of `stop_loss`, and what a
    # contract loses at its stop, or whole with none
    iv: dict = field(default_factory=dict)
    underlying_stop: UnderlyingStop | None = None
    loss_per_contract: float | None = None
    # Shares' (spec 66): the market's session and, outside regular hours, how
    # far past its trigger the stop's limit is, in %
    session: Session = "open"
    outside_rth_offset: float | None = None
    # One that waits for a drawn entry (spec 75); None enters at the price now
    wait: Wait | None = None

    @property
    def action(self) -> str:
        return "BUY" if self.side == "long" else "SELL"

    def told(self, mode: str) -> dict:
        told = {
            "symbol": self.symbol,
            "side": self.side,
            "mode": mode,
            "order_type": self.order_type,
            "entry": self.entry,
            "quantity": self.quantity,
            "cost": round(self.quantity * self.entry * self.multiplier, 2),
            "stop_loss": self.stop_loss,
            "take_profit": self.take_profit,
            "stop_loss_percent": self.stop_loss_percent or None,
            "take_profit_percent": self.take_profit_percent or None,
            "tick": self.tick,
        }
        if self.wait:
            told |= {
                "entry_price": self.wait.price,
                "entry_side": self.wait.side,
                "price": self.wait.now,
                "drawing_id": self.wait.drawing_id,
            }
        sizing = self.sizing
        if sizing is None:
            return told
        loss = self.loss_at_stop
        told |= {
            "loss_at_stop": None if loss is None else round(self.quantity * loss, 2),
            "risk": self.risk,
            "sized_by": sizing.by,
            "cap": sizing.cap and {"by": sizing.cap, "dollars": sizing.caps[sizing.cap]},
            # For the page to size it again from the live prices
            "caps": sizing.caps,
        }
        if self.option:
            stop = self.underlying_stop
            return told | self.iv | {
                "option": self.option,
                "underlying_stop": stop and stop.price,
                "underlying_target": stop and stop.target,
                "spot": self.wait.now if self.wait else stop and stop.spot,
                "loss_per_contract": self.loss_per_contract,
            }
        if self.future:
            per, commission = self.margin
            # Opening and closing: two orders a contract
            each = None if commission is None else round(2 * commission, 4)
            told |= {
                "margin": None if per is None else round(self.quantity * per, 2),
                "margin_per_contract": per,
                "commission": None if each is None else round(self.quantity * each, 2),
                "commission_per_contract": each,
                "future": self.future,
                "notional": round(self.quantity * self.entry * self.multiplier, 2),
                "loss_per_contract": self.loss_per_contract,
            }
        return told | {
            "stop_price": self.stop_price,
            "take_profit_price": self.take_profit_price,
            "take_profit_multiple": self.take_profit_multiple,
            "session": self.session,
            "outside_rth_offset": self.outside_rth_offset,
        }

    @property
    def loss_at_stop(self) -> float | None:
        """What a share or a contract loses at its stop; None with no stop."""
        if self.future:
            return self.loss_per_contract
        if not self.option:
            return self.stop_distance
        if self.underlying_stop is None and self.stop_loss is None:
            return None
        return self.loss_per_contract

    @property
    def stop_distance(self) -> float | None:
        return None if self.stop_loss is None else _distance(self.entry, self.stop_loss)

    def risk_math(self) -> str | None:
        """The Risk's sizing in a line, for the log; None if it wasn't used."""
        sizing = self.sizing
        if sizing is None or sizing.by != "risk":
            return None
        if self.future:
            math_of = f"{self.stop_distance:,.2f} pts × {self.multiplier:g}"
            loss = f"${self.loss_per_contract:,.2f} per contract ({math_of})"
        elif self.option:
            loss = f"${self.loss_per_contract:,.2f} per contract ({self._loss_math()})"
        else:
            loss = f"${self.stop_distance:,.2f} per share"
        line = (
            f"Risk ${self.risk['dollars']:,.2f} ({self.risk['percent']:g}%)"
            f" / {loss} = {self._units(sizing.uncapped)}"
        )
        if sizing.cap:
            line += f"; capped by {CAP_NAMES[sizing.cap]} ${sizing.caps[sizing.cap]:,.2f}"
            line += f" to {self._units(sizing.quantity)}"
        return line

    def _units(self, quantity: int) -> str:
        if not self.option and not self.future:
            return f"{quantity} sh"
        return f"{quantity} contract{'' if quantity == 1 else 's'}"

    def _loss_math(self) -> str:
        """Where an option's loss per contract comes from."""
        stop = self.underlying_stop
        if stop is None:
            if self.stop_loss is None:
                return "no stop: the whole premium"
            return f"stop at ${self.stop_loss:,.2f} of the premium"
        delta, distance = abs(self.option["delta"]), _distance(stop.spot, stop.price)
        most = ", at most the premium" if delta * distance > self.entry else ""
        return f"delta {delta:.2f} × ${distance:,.2f}{most}"


def options_config(config: Config) -> Config:
    """The config an Open of options reads: its own Budget, Risk, order type,
    stop loss and take profit in the fields the shares' are in, so the rest of
    the planning is the same; the take profit as a multiple of the stop
    distance is the shares' alone."""
    return replace(
        config,
        order_budget_percent=config.opt_budget_percent,
        order_type=config.opt_order_type,
        order_sl_percent=config.opt_sl_percent,
        order_tp_percent=config.opt_tp_percent,
        order_risk_percent=config.opt_risk_percent,
        order_tp_r=None,
    )


def daily_loss_reached(config: Config, message: dict) -> tuple[float, float] | None:
    """The day's P&L and the Daily Loss Limit it has reached, as money lost;
    None while it hasn't, or can't be told."""
    net_liquidation = message.get("net_liquidation")
    if not config.daily_loss_percent or net_liquidation is None or net_liquidation <= 0:
        return None
    limit = round(net_liquidation * config.daily_loss_percent / 100, 2)
    pnl = message.get("daily_pnl") or 0.0
    return (pnl, -limit) if pnl <= -limit else None


def futures_config(config: Config) -> Config:
    """The config an Open of an index future reads (spec 72), as
    `options_config` does: its own settings in the fields the shares' are in,
    with nothing of theirs where one is unset."""
    return replace(
        config,
        order_budget_percent=config.fut_budget_percent,
        order_type=config.fut_order_type,
        order_sl_percent=config.fut_sl_percent,
        order_tp_percent=config.fut_tp_percent,
        order_risk_percent=config.fut_risk_percent,
        order_tp_r=config.fut_tp_r,
    )


CAP_NAMES = {
    "budget": "Budget",
    "buying_power": "buying power",
    "available_funds": "available funds",
}


def _distance(entry: float, stop: float) -> float:
    """The dollars per share between the entry and the stop, without the
    noise of the subtraction (300.1 - 300 isn't 0.1)."""
    return round(abs(entry - stop), 4)


def _refuse_untradable_future(request: OpenRequest, symbol: str):
    """An index future is the only future the app trades (spec 72, ADR 0032),
    and not its options."""
    root = root_of(symbol)
    if sizes_of(root) is None:
        raise Refused(
            f"{symbol} is charted only: the app trades index futures "
            "(ES, NQ, RTY, YM, their micros and nanos)"
        )
    if request.option is not None or request.underlying_stop is not None:
        raise Refused(f"{symbol}: Options on futures aren't supported")


def _smaller_size(
    symbol: str,
    loss: float,
    margin: float | None,
    risk: float | None,
    budget: float | None,
    funds: float | None,
) -> str:
    """`; try MNQ1!`: the largest smaller size of the index whose contract fits
    every limit, or nothing. An estimate, each size a tenth of the one before:
    opening it asks for its own margin."""
    root = root_of(symbol)
    sizes = sizes_of(root)
    assert sizes is not None
    for steps, smaller in enumerate(sizes[sizes.index(root) + 1 :], start=1):
        tenth = 10**steps
        fits = risk is None or round(loss / tenth, 6) <= risk
        if margin is not None:
            fits = fits and all(
                limit is None or round(margin / tenth, 6) <= limit for limit in (budget, funds)
            )
        if fits:
            return f"; try {smaller}1!"
    return ""


def _refuse_wrong_side(symbol: str, side: Side, entry: float, stop: float | None):
    """Refuse a stop at or past the entry: it would fire at once."""
    if stop is None or (stop < entry if side == "long" else stop > entry):
        return
    where = "below" if side == "long" else "above"
    raise Refused(
        f"{symbol}: stop ${stop:,.2f} must be {where} the entry ${entry:,.2f} for a {side}"
    )


def _loss_at_underlying(entry: float, delta: float, spot: float, stop: float) -> float:
    """What a contract is estimated to lose with the underlying at the stop, in
    dollars: its delta by the distance, never over the premium (ADR 0028)."""
    move = min(abs(delta) * _distance(spot, stop), entry)
    # Half a cent up, as the page works it out, without the product's noise
    return math.floor(round(move * CONTRACT_MULTIPLIER * 100, 6) + 0.5) / 100


def _loss_on_premium(entry: float, stop: float | None) -> float:
    """What a contract loses at a stop of its premium, in dollars: all of it
    with none."""
    return round((entry - (stop or 0.0)) * CONTRACT_MULTIPLIER, 2)


def _waiting_the_other_way(symbol: str, row: dict, what: str) -> Refused:
    way = "long" if row["qty"] > 0 else "short"
    qty = f"{abs(row['qty']):,.0f}"
    if row["sec_type"] == "OPT":
        qty += f" {'call' if row['right'] == 'C' else 'put'}{'' if qty == '1' else 's'}"
    return Refused(
        f"{symbol}: an entry to go {way} {qty} is waiting; cancel it before opening {what}"
    )


def _wait(
    request: OpenRequest, symbol: str, entry: float, price: float, stop: float, target: float
) -> Wait:
    """The wait for a drawn entry, with the price now. Refused with the entry's
    stop or target on the wrong side of it, the price past either, or the entry
    on another side of the price than the preview said. A call is a long, a put
    a short."""
    long = request.side == "long" if request.option is None else request.option == "call"
    side: Side = "long" if long else "short"
    _refuse_wrong_side(symbol, side, entry, stop)
    _refuse_losing_target(symbol, side, entry, target)
    # A short's stop is over the price and its target under it
    way = 1 if long else -1
    for what, level, past in (
        ("stop", stop, (price - stop) * way <= 0),
        ("target", target, (price - target) * way >= 0),
    ):
        if past:
            raise Refused(f"{symbol}: the price, ${price:,.2f}, is past the {what} ${level:,.2f}")
    # At the entry a long counts as under it and a short as over: neither waits to break through
    above = price < entry if long else price <= entry
    assert request.drawing_id is not None
    wait = Wait(entry, request.drawing_id, price, above)
    if request.entry_side not in (None, wait.side):
        raise Refused(
            f"{symbol}: the price crossed the entry since the preview; nothing sent, preview again"
        )
    return wait


def _waiting_type(side: Side, wait: Wait) -> str:
    """A limit where the price has to come back to the entry, a stop where it
    has to break through it."""
    return "STP" if wait.above == (side == "long") else "LMT"


def _refuse_losing_target(symbol: str, side: Side, entry: float, target: float | None):
    """Refuse a typed take profit at or short of the entry: it would fill at
    once, at a loss."""
    if target is None or (target > entry if side == "long" else target < entry):
        return
    where = "above" if side == "long" else "below"
    raise Refused(
        f"{symbol}: take profit ${target:,.2f} must be {where} the entry ${entry:,.2f}"
        f" for a {side}"
    )


def _typed_price(price: float | None, what: str, tick: float = SHARE_TICK) -> float | None:
    """A price of shares as typed (a leg's, or an option's underlying stop), put
    on the tick; refused if it isn't positive there."""
    if price is None:
        return None
    if price <= 0:
        raise Refused(f"{what} must be positive (got {price:g})")
    price = on_tick(price, tick)
    if price < tick:
        raise Refused(f"{what} must be at least ${tick:.2f}")
    return price


def _percent_leg(
    side: Side, entry: float, percent: float | None, direction: int, what: str, tick: float
) -> float | None:
    """The price `percent` away from the entry, on the tick: with the trade
    (`direction` 1) or against it (-1). None for no percent; under one tick
    (a stop of 100 % under a long) is refused."""
    if not percent:
        return None
    sign = 1 if side == "long" else -1
    price = on_tick(entry * (1 + direction * sign * percent / 100), tick)
    if price < tick:
        raise Refused(
            f"{what} of {percent:g}% from {entry:,.2f} gives {price:.2f}: "
            "lower it in Settings, Trading"
        )
    return price


def target_price(
    side: Side, entry: float, stop: float | None, config: Config, tick: float = 0.01
) -> float | None:
    """The take profit of an Open at entry: with `order_tp_r` and a stop, that
    many stop distances from the entry (spec 51), else the settings'
    percentage; None with neither."""
    if stop is None or not config.order_tp_r:
        return _percent_leg(side, entry, config.order_tp_percent, 1, "Take profit", tick)
    sign = 1 if side == "long" else -1
    target = on_tick(entry + sign * config.order_tp_r * _distance(entry, stop), tick)
    if target < tick:
        raise Refused(
            f"Take profit of {config.order_tp_r:g}× the stop distance from ${entry:,.2f}"
            f" gives {target:.2f}: lower it in Settings, Trading, or bring the stop closer"
        )
    return target


def leg_prices(
    side: Side, entry: float, config: Config, tick: float = 0.01
) -> tuple[float | None, float | None]:
    """The stop loss and the take profit prices of an Open at entry that the
    settings give (stop under a long's, over a short's), each on the
    instrument's `tick` like the entry (IB turns down a leg off it after the
    parent was sent); None for each one unset."""
    stop = _percent_leg(side, entry, config.order_sl_percent, -1, "Stop loss", tick)
    return stop, target_price(side, entry, stop, config, tick)


# The orderRef of an Open's parent order; one that waits for a drawn entry has
# its drawing's instead (`protective.entry_ref`)
OPEN_REF = "tk:open"


def opens(ref: str | None) -> bool:
    """Whether an order with this orderRef is an Open's parent."""
    return ref == OPEN_REF or (ref or "").startswith(ENTRY_REF)


def bracket(ib: IB, plan: Plan) -> list[Order]:
    """The Open and its stop loss and take profit (the ones the plan has) as
    orders: the legs hang from the first, and only the last transmits, so IB
    activates the Bracket at once."""
    if plan.order_type == "MKT":
        parent: Order = MarketOrder(plan.action, plan.quantity)
    elif plan.order_type == "STP":
        parent = StopOrder(plan.action, plan.quantity, plan.entry)
    else:
        parent = LimitOrder(plan.action, plan.quantity, plan.entry)
    # Tells the fill marks this order opens a position (not the legs, nor a Close)
    parent.orderRef = OPEN_REF if plan.wait is None else entry_ref(plan.wait.drawing_id)
    if plan.wait and plan.underlying_stop is not None:
        # An option's: bought at market once its underlying is at the entry
        stop = plan.underlying_stop
        wait_for_underlying(parent, plan.wait.price, stop.underlying, plan.wait.above)
    protective = "SELL" if plan.action == "BUY" else "BUY"
    legs: list[Order] = [parent]
    if plan.underlying_stop is not None:
        stop = plan.underlying_stop
        legs.append(
            underlying_stop_order(
                protective, plan.quantity, stop.price, stop.underlying, stop.above, stop.target
            )
        )
    elif plan.stop_loss is not None:
        legs.append(StopOrder(protective, plan.quantity, plan.stop_loss))
    if plan.take_profit is not None:
        legs.append(LimitOrder(protective, plan.quantity, plan.take_profit))
    parent.orderId = ib.client.getReqId()
    for leg in legs:
        # A waiting entry lasts the session; what protects it, until cancelled
        leg.tif = "DAY" if leg is parent and plan.wait else "GTC"
        leg.transmit = False
        if leg is not parent:
            leg.orderId = ib.client.getReqId()
            leg.parentId = parent.orderId
        if plan.outside_rth_offset is not None:
            outside_rth(leg, plan.outside_rth_offset)
    legs[-1].transmit = True
    return legs


def _price_of(ticker: Ticker) -> float | None:
    """The last price, else the middle of a quote with both sides, else the
    close; None if the ticker has none."""
    mid = (ticker.bid + ticker.ask) / 2 if ticker.bid > 0 and ticker.ask > 0 else math.nan
    for price in (ticker.last, mid, ticker.close):
        if price is not None and not math.isnan(price) and price > 0:
            return price
    return None


def _entry_price(ticker: Ticker, side: Side) -> float | None:
    """The side's price of the ticker (the ask for a long, the bid for a
    short), else its last; None if it has neither."""
    side_price = ticker.ask if side == "long" else ticker.bid
    for price in (side_price, ticker.last):
        if price is not None and not math.isnan(price) and price > 0:
            return price
    return None


class Orders:
    """The Opens: previewed (nothing sent) or placed. `config` is the
    effective settings, read at each order."""

    def __init__(
        self,
        ib: IB,
        contracts: Contracts,
        account: AccountStream,
        config: Callable[[], Config],
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        level_1: Callable[[Contract], Ticker | None] = lambda contract: None,
        session: Callable[[], Awaitable[Session]] | None = None,
        lines: Level1Lines | None = None,
        brake: Callable[[], None] = lambda: None,
    ):
        self.ib = ib
        self.contracts = contracts
        self.account = account
        # The lines' one owner, shared with the spots, charts and the GEX:
        # what the quotes of the options open and cancel
        self._lines = lines or Level1Lines(ib)
        self.config = config
        self._now = now
        # The line the chart already streams for a contract, read never requested
        self._level_1 = level_1
        # The market's session (`MarketClock.session`), regular hours without it
        self._session = session
        # Raises while the Trading Brake refuses Opens (spec 80)
        self._brake = brake
        # How expensive each underlying's options are, for the IV filter
        self._iv = IvHistory(ib, now=now)
        # What a contract of a future ties up (spec 72)
        self._margins = Margins(ib, now)
        # What a contract of each option's Open sent loses at its stop, by order id
        self._losses: dict[int, float] = {}
        self._sending = False
        # The Bracket sent that IB hasn't taken yet
        self._sent: SentBracket | None = None
        # The contract each automatic choice picked, for the order that follows
        self._picks: dict[tuple, tuple[float, Contract]] = {}
        # The option windows warmed (spec 49, ticket 03): the session each
        # symbol's was kept for, and the warm-ups in flight
        self._warmed: dict[str, date] = {}
        self._warming: dict[str, asyncio.Task[None]] = {}

    def warm(self, symbol: str):
        """Fill the option window of symbol in the background, so the first
        preview of a call or put doesn't ask IB for its chain and contracts.
        One per symbol in flight, one per session; anything that goes wrong
        is left for the preview to ask again."""
        symbol = symbol.strip().upper()
        if not symbol or symbol in self._warming:
            return
        task = asyncio.create_task(self._warm(symbol))
        self._warming[symbol] = task
        task.add_done_callback(lambda _: self._warming.pop(symbol, None))

    async def _warm_spot(self, contract: Contract) -> float:
        """The spot for a warm-up: the line was just opened, so give it a
        moment to send its first price before asking for a snapshot."""
        for _ in range(WARM_LINE_WAIT_TICKS):
            price = await self._streamed_price(contract)
            if price is not None:
                return price
            await asyncio.sleep(0.1)
        return await self._spot(contract)

    async def _warm(self, symbol: str):
        if is_continuous(symbol):
            await self._warm_margin(symbol)
            return
        try:
            contract = await self.contracts.underlying(symbol)
            session = await self.contracts.session(contract, self._now())
            if self._warmed.get(symbol) == session:
                return
            started = time.monotonic()
            spot = await self._warm_spot(contract)
            await self.contracts.options(contract, spot, session)
            self._warmed[symbol] = session
            log.debug("Warmed the options of %s in %.3fs", symbol, time.monotonic() - started)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - the preview asks again
            log.debug("Not warming the options of %s: %r", symbol, error)

    async def _warm_margin(self, symbol: str):
        """Ask for an index future's margin as its chart shows it, so its Open
        doesn't wait."""
        if sizes_of(root_of(symbol)) is None:
            return
        try:
            mode = self._account()["mode"]
            info = await self.contracts.future(symbol)
            self._margins.warm(info.contract, mode)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - the preview asks again
            log.debug("Not asking for the margin of %s: %r", symbol, error)

    async def preview(self, request: OpenRequest) -> dict:
        """What the Open would send, or why it's refused; sends nothing."""
        message = self._account()
        return (await self._plan(request, message)).told(message["mode"])

    async def place(self, request: OpenRequest) -> dict:
        """Place the Open with its Bracket and return once IB has taken the
        parent. One at a time: another meanwhile is refused."""
        if self._sending:
            raise Refused("Another order is being sent: wait for IB to answer")
        self._sending = True
        what = f"Open {request.symbol.strip().upper()} {request.option or request.side}"
        timing = OrderTiming(what, self.ib)
        try:
            message = self._account()
            if request.entry_price is not None and request.entry_side is None:
                raise Refused("A waiting entry is sent as previewed: preview it first")
            plan = await self._plan(request, message)
            # A trade may have closed while it was planned
            self._brake()
            timing.planned()
            if math_line := plan.risk_math():
                log.info("%s %s: %s", plan.symbol, request.option or plan.side, math_line)
            with SentBracket(self.ib, plan.contract, bracket(self.ib, plan)) as self._sent:
                entry = self._sent.send()
                if plan.option and plan.loss_at_stop is not None:
                    self._losses[entry.order.orderId] = plan.loss_at_stop
                timing.placed(entry)
                await self._sent.accepted()
            return plan.told(message["mode"]) | {"order_id": entry.order.orderId}
        finally:
            self._sent = None
            self._sending = False

    def loss_sent(self, order_id: int) -> float | None:
        """What a contract of the Open sent with this order id was reckoned to
        lose at its stop; None if it had none, or wasn't sent since the start."""
        return self._losses.get(order_id)

    async def delta(self, contract: Contract) -> float | None:
        """An option's delta now, None if IB doesn't send its greeks in time."""
        [opt] = await self._quotes([contract])
        return opt.delta or None

    def holds_rejection(self, order_id: int, code: int) -> bool:
        """Whether `Rejections` should keep quiet about this error: the refusal
        of the Open being sent tells it."""
        return self._sent is not None and self._sent.rejects(order_id, code)

    def refuse_over_daily_loss(self):
        """Raise while no more may be opened: a pending entry grown by hand is
        held to the Daily Loss Limit, as an Open of a typed quantity is."""
        self._daily_loss(self.config(), self._account())

    def _account(self) -> dict:
        """The account as last heard; a ConnectionError (a 503) with none, or
        with IB down: what it says then is stale."""
        message = self.account.last()
        if message is None or not message.get("available"):
            raise ConnectionError("no account data yet")
        if message["stale"]:
            raise ConnectionError("IB is disconnected")
        return message

    async def _plan(self, request: OpenRequest, message: dict) -> Plan:
        """The rules of an Open of shares, in order, and the plan they leave."""
        config = self.config()
        symbol = request.symbol.strip().upper()
        if request.entry_price is None:
            if request.drawing_id is not None or request.entry_side is not None:
                raise Refused("A drawing's Open needs an entry price")
        elif request.drawing_id is None:
            raise Refused("A waiting entry needs the drawing it waits for")
        if request.underlying_target is not None:
            if request.option is None:
                raise Refused("A target of the underlying is for an Open of options only")
            if request.underlying_stop is None and request.entry_price is None:
                raise Refused("A target of the underlying needs an Underlying stop beside it")
        if is_continuous(symbol):
            return await self._plan_future(request, message, futures_config(config), symbol)
        if request.option is not None:
            typed = {"Stop": request.stop_price, "Take profit": request.take_profit_price}
            for what, price in typed.items():
                if price is not None:
                    raise Refused(f"A {what} price is for shares only: this is an Open of options")
            return await self._plan_option(request, message, options_config(config), symbol)
        if request.underlying_stop is not None:
            raise Refused("An Underlying stop is for options only: this is an Open of shares")
        if symbol in INDICES:
            raise Refused(f"{symbol} is an index: it has no shares to open")
        contract = await self.contracts.underlying(symbol)
        self._daily_loss(config, message)
        self._brake()
        self._opposite(symbol, 1 if request.side == "long" else -1, request.side, message)
        if request.quantity is not None and request.quantity <= 0:
            raise Refused(f"Quantity must be positive (got {request.quantity})")
        typed_stop = _typed_price(request.stop_price, "Stop price")
        typed_target = _typed_price(request.take_profit_price, "Take profit price")
        drawn = self._drawn_entry(request, symbol, typed_stop, typed_target, SHARE_TICK)
        blank = request.quantity is None
        risk, budget = self._funds(config, message, blank)
        session: Session = "open" if self._session is None else await self._session()
        # Outside regular hours IB works no market order: the Open is a limit
        # whatever the setting, and its Bracket works then too (spec 66)
        extended = session in EXTENDED
        price = await self._entry(contract, request.side, extended)
        entry = price if drawn is None else drawn
        wait = None
        if drawn is not None:
            assert typed_stop is not None and typed_target is not None
            wait = _wait(request, symbol, drawn, price, typed_stop, typed_target)
        stop_loss = typed_stop
        if stop_loss is None:
            stop_loss = _percent_leg(
                request.side, entry, config.order_sl_percent, -1, "Stop loss", SHARE_TICK
            )
        _refuse_wrong_side(symbol, request.side, entry, stop_loss)
        _refuse_losing_target(symbol, request.side, entry, typed_target)
        if not blank:
            sizing = Sizing(request.quantity, "typed")
        elif risk:
            if stop_loss is None:
                raise Refused(
                    "A Risk-sized Open needs a stop: type a Stop price or set Stop loss % "
                    "in Settings, Trading"
                )
            distance = _distance(entry, stop_loss)
            sizing = self._sized_by_risk(
                risk["dollars"], distance, entry, budget, message["buying_power"],
                f"one share of {symbol} at ${entry:,.2f}",
                f"one share of {symbol}: its stop is ${distance:,.2f} away",
            )  # fmt: skip
        else:
            one = f"one share of {symbol} at ${entry:,.2f}"
            sizing = Sizing(self._affordable("Budget", budget, entry, one), "budget")
        # A typed target rules over both settings (spec 67), which aren't worked out
        take_profit, multiple, percent = typed_target, None, None
        if typed_target is None:
            take_profit = target_price(request.side, entry, stop_loss, config, SHARE_TICK)
            multiple = (config.order_tp_r or None) if stop_loss is not None else None
            percent = config.order_tp_percent if multiple is None else None
        order_type = "LMT" if extended else config.order_type
        if wait:
            order_type = _waiting_type(request.side, wait)
        return Plan(
            contract, symbol, request.side, order_type,
            entry, sizing.quantity, stop_loss, take_profit,
            stop_loss_percent=config.order_sl_percent if typed_stop is None else None,
            take_profit_percent=percent,
            tick=SHARE_TICK,
            stop_price=typed_stop,
            take_profit_price=typed_target,
            take_profit_multiple=multiple,
            risk=risk,
            sizing=sizing,
            session=session,
            outside_rth_offset=config.order_outside_rth_offset_percent if extended else None,
            wait=wait,
        )  # fmt: skip

    async def _plan_future(
        self, request: OpenRequest, message: dict, config: Config, symbol: str
    ) -> Plan:
        """The rules of an Open of an index future, in order (spec 72): its
        front month, the Daily Loss Limit, no holding of the product the other
        way, the typed values on its tick, the market open, its price and a
        stop, which it can't go without."""
        _refuse_untradable_future(request, symbol)
        info = await self.contracts.future(symbol)
        tick, multiplier = info.min_tick, info.multiplier
        root = root_of(symbol)
        if request.contract_month not in (None, info.contract_month):
            now_on = month_name(root, info.contract_month)
            raise Refused(f"{symbol} rolled to {now_on}: nothing sent, start the Open again")
        self._daily_loss(config, message)
        self._brake()
        self._opposite_future(symbol, root, request.side, message)
        if request.quantity is not None and request.quantity <= 0:
            raise Refused(f"Quantity must be positive (got {request.quantity})")
        typed_stop = _typed_price(request.stop_price, "Stop price", tick)
        typed_target = _typed_price(request.take_profit_price, "Take profit price", tick)
        drawn = self._drawn_entry(request, symbol, typed_stop, typed_target, tick)
        blank = request.quantity is None
        risk = self._risk(config, message)
        budget = None
        if blank:
            if risk and risk["dollars"] is None:
                raise Refused("Net liquidation is unknown: no Risk to size the order")
            if config.order_budget_percent:
                budget = self._budget(config, message)
            elif not risk:
                raise Refused(
                    "Budget is not set: type a quantity or set it in Settings, Trading, Futures"
                )
        now = self._now()
        if (opens := closed_until(info.sessions, now)) is not None:
            opens = opens.astimezone(ET)
            raise Refused(f"{symbol} is closed: it opens {opens:%b} {opens.day}, {opens:%H:%M} ET")
        price = await self._future_entry(info.contract, symbol, request.side, info.sessions)
        entry = price if drawn is None else drawn
        wait = None
        if drawn is not None:
            assert typed_stop is not None and typed_target is not None
            wait = _wait(request, symbol, drawn, price, typed_stop, typed_target)
        stop_loss = typed_stop
        if stop_loss is None:
            stop_loss = _percent_leg(
                request.side, entry, config.order_sl_percent, -1, "Stop loss", tick
            )
        # Always, whatever sizes it: a leveraged position never goes unprotected
        if stop_loss is None:
            raise Refused(
                "An Open of a future needs a stop: type a Stop price or set Stop loss % "
                "in Settings, Trading, Futures"
            )
        _refuse_wrong_side(symbol, request.side, entry, stop_loss)
        _refuse_losing_target(symbol, request.side, entry, typed_target)
        loss = round(_distance(entry, stop_loss) * multiplier, 2)
        action = "BUY" if request.side == "long" else "SELL"
        margin = await self._margins.of(info.contract, action, message["mode"])
        if request.quantity is not None:
            sizing = Sizing(request.quantity, "typed")
        else:
            sizing = self._sized_future(
                symbol, loss, margin.initial, risk, budget, message.get("available_funds")
            )
        take_profit, multiple, percent = typed_target, None, None
        if typed_target is None:
            take_profit = target_price(request.side, entry, stop_loss, config, tick)
            multiple = config.order_tp_r or None
            percent = config.order_tp_percent if multiple is None else None
        order_type = _waiting_type(request.side, wait) if wait else config.order_type
        return Plan(
            info.contract, symbol, request.side, order_type,
            entry, sizing.quantity, stop_loss, take_profit, multiplier,
            stop_loss_percent=config.order_sl_percent if typed_stop is None else None,
            take_profit_percent=percent,
            tick=tick,
            stop_price=typed_stop,
            take_profit_price=typed_target,
            take_profit_multiple=multiple,
            risk=risk,
            sizing=sizing,
            loss_per_contract=loss,
            margin=margin,
            future={"root": root, "contract_month": info.contract_month, "multiplier": multiplier},
            wait=wait,
        )  # fmt: skip

    def _drawn_entry(
        self,
        request: OpenRequest,
        symbol: str,
        stop: float | None,
        target: float | None,
        tick: float,
    ) -> float | None:
        """The drawn entry on the tick, None for an Open at the price now.
        Refused without the drawing's stop and target, or while the drawing's
        entry is waiting already. Whether they're on their sides of it is the
        caller's to judge."""
        if request.entry_price is None:
            return None
        entry = _typed_price(request.entry_price, "Entry price", tick)
        if stop is None or target is None:
            raise Refused("A waiting entry needs a stop and a target")
        if any(drawing_of(t.order) == request.drawing_id for t in waiting_entries(self.ib)):
            raise Refused(f"{symbol}: an entry of this drawing is already waiting")
        return entry

    def _waiting_rows(self) -> list[dict]:
        """The waiting entries as the holdings they would become, for the rule
        that refuses an Open the other way (ADR 0036)."""
        rows = []
        for trade in waiting_entries(self.ib):
            left = trade.order.totalQuantity - (trade.orderStatus.filled or 0)
            if left > 0:
                rows.append(
                    {
                        "symbol": trade.contract.symbol,
                        "sec_type": trade.contract.secType,
                        "right": trade.contract.right[:1],
                        "qty": left if trade.order.action == "BUY" else -left,
                        "waiting": True,
                    }
                )
        return rows

    async def _future_entry(
        self, contract: Contract, symbol: str, side: Side, sessions: list
    ) -> float:
        """The price of a future's entry: the side's, else the last, from the
        open line if it ticked recently (SPOT_FRESH_SECONDS in regular hours,
        EXTENDED_FRESH_SECONDS overnight), else from a snapshot. A stale line is
        never the price: a future trades all day. With none, what IB says."""
        overnight = is_overnight(self._now(), timedelta(0), sessions)
        fresh = EXTENDED_FRESH_SECONDS if overnight else SPOT_FRESH_SECONDS
        line = self._level_1(contract)
        if line is not None and (price := _entry_price(line, side)) is not None:
            if line.time is not None and (self._now() - line.time).total_seconds() <= fresh:
                return price
        said: list[str] = []

        def on_error(req_id: int, code: int, text: str, refused: Contract | None):
            if refused is not None and refused.conId == contract.conId:
                said.append(text)

        self.ib.errorEvent += on_error
        try:
            [ticker] = await answered(
                self.ib.reqTickersAsync(contract), f"the price of {symbol}"
            )
        finally:
            self.ib.errorEvent -= on_error
        price = _entry_price(ticker, side)
        # ib_async gives a snapshot the line's own Ticker, uncleared: one with no
        # new quote still holds the old one, which its time tells
        if ticker.time is not None and (self._now() - ticker.time).total_seconds() > fresh:
            price = None
        if price is None:
            why = f": {said[0]}" if said else ""
            raise Refused(f"No price available for {symbol}; order not sent{why}")
        return price

    @staticmethod
    def _sized_future(
        symbol: str,
        loss: float,
        margin: float | None,
        risk: dict | None,
        budget: float | None,
        funds: float | None,
    ) -> Sizing:
        """How many contracts a blank quantity opens (spec 72): those that lose
        the Risk at the stop, each `loss` of it, cut to what the Budget and the
        available funds pay for in `margin`; with no Risk, what the Budget
        pays for. Without the margin it's refused if there's a Budget, and
        goes uncapped with a Risk alone. A refusal for not fitting one names
        the largest smaller size of the index that would."""
        dollars = risk and risk["dollars"]
        uncapped = None
        if dollars:
            uncapped = math.floor(round(dollars / loss, 6))
            if uncapped <= 0:
                smaller = _smaller_size(symbol, loss, margin, dollars, budget, funds)
                raise Refused(
                    f"Risk ${dollars:,.2f} can't cover one contract of {symbol}: it loses "
                    f"${loss:,.2f} at its stop{smaller}"
                )
        if margin is None and budget is not None:
            raise Refused(f"IB gave no margin for {symbol}: type a quantity to size the order")
        caps = {"budget": budget, "available_funds": None if margin is None else funds}
        quantity, cut = uncapped, None
        for name, available in caps.items():
            if available is None:
                continue
            assert margin is not None
            pays = max(math.floor(round(available / margin, 6)), 0)
            if pays <= 0:
                what = CAP_NAMES[name][0].upper() + CAP_NAMES[name][1:]
                smaller = _smaller_size(symbol, loss, margin, dollars, budget, funds)
                raise Refused(
                    f"{what} ${available:,.2f} can't afford one contract of {symbol}: its "
                    f"margin is ${margin:,.2f}{smaller}"
                )
            if quantity is None:
                # The Budget sizes it: it isn't a cap of itself
                quantity = pays
            elif pays < quantity:
                quantity, cut = pays, name
        assert quantity is not None
        return Sizing(quantity, "risk" if dollars else "budget", uncapped, caps, cut)

    def _opposite_future(self, symbol: str, root: str, side: Side, message: dict):
        """Refuse an Open against a holding of the same product the other way,
        in any month: it's never netted by the app. A stock of the same symbol
        (ES) is another instrument."""
        way = 1 if side == "long" else -1
        against = [
            row
            for row in [*message["positions"], *self._waiting_rows()]
            if row["sec_type"] == "FUT" and row["symbol"] == root and row["qty"] * way < 0
        ]
        held = [row for row in against if not row.get("waiting")]
        if against and not held:
            raise _waiting_the_other_way(symbol, against[0], side)
        against = held
        if against:
            # Each month is named, so one the roll left behind is told apart
            months = " and ".join(
                f"{abs(row['qty']):,.0f} {month_name(root, row['contract_month'])}"
                if row.get("contract_month")
                else f"{abs(row['qty']):,.0f}"
                for row in sorted(against, key=lambda row: row.get("contract_month") or "")
            )
            described = f"{'long' if against[0]['qty'] > 0 else 'short'} {months}"
            raise Refused(f"{symbol}: already {described}; close it before opening {side}")

    @staticmethod
    def _risk(config: Config, message: dict) -> dict | None:
        """What an Open may lose at its stop (specs 51 and 69): the percent
        of net liquidation and its dollars (None if it's unknown or not
        positive); None with no Risk set."""
        percent = config.order_risk_percent
        if not percent:
            return None
        net_liquidation = message["net_liquidation"]
        known = net_liquidation is not None and net_liquidation > 0
        dollars = round(net_liquidation * percent / 100, 2) if known else None
        return {"dollars": dollars, "percent": percent}

    @classmethod
    def _funds(cls, config: Config, message: dict, blank: bool) -> tuple[dict | None, float | None]:
        """The Risk, if set, and the Budget's dollars when a blank quantity
        needs them: with a Risk the Budget is only a cap, and unset there's
        none. Refused while what sizes it isn't known."""
        risk = cls._risk(config, message)
        if not blank:
            return risk, None
        if risk and risk["dollars"] is None:
            raise Refused("Net liquidation is unknown: no Risk to size the order")
        if risk and not config.order_budget_percent:
            return risk, None
        return risk, cls._budget(config, message)

    @staticmethod
    def _affordable(what: str, dollars: float, price: float, one: str) -> int:
        """The whole units (shares or contracts) the dollars of the Budget, or
        of the buying power, pay for; `one` names one in the refusal."""
        quantity = math.floor(dollars / price)
        if quantity <= 0:
            raise Refused(f"{what} ${dollars:,.2f} can't afford {one}")
        return quantity

    @classmethod
    def _sized_by_risk(
        cls,
        risk: float,
        loss: float,
        price: float,
        budget: float | None,
        buying_power: float | None,
        one: str,
        too_dear: str,
    ) -> Sizing:
        """The Risk Quantity (specs 51 and 69): the units that lose the Risk's
        dollars, each `loss` of them, cut to what the Budget (if set) and the
        buying power (if IB says it) pay for at `price` each. `one` names one
        in the refusal of a cap, and `too_dear` in the Risk's, with why."""
        # Rounded first: 0.3 / 0.1 is 2.9999999999999996
        uncapped = math.floor(round(risk / loss, 6))
        if uncapped <= 0:
            raise Refused(f"Risk ${risk:,.2f} can't cover {too_dear}")
        caps = {"budget": budget, "buying_power": buying_power}
        quantity, cut = uncapped, None
        for name, dollars in caps.items():
            if dollars is None:
                continue
            what = CAP_NAMES[name][0].upper() + CAP_NAMES[name][1:]
            pays = cls._affordable(what, dollars, price, one)
            if pays < quantity:
                quantity, cut = pays, name
        return Sizing(quantity, "risk", uncapped, caps, cut)

    async def _plan_option(
        self, request: OpenRequest, message: dict, config: Config, symbol: str
    ) -> Plan:
        """The rules of a Buy Call / Buy Put: the contract the ranking
        chooses (or the one named) priced at the middle of its quote, the
        quantity the one that loses the Risk at its stop, if one is set
        (spec 69), else what the Budget buys whole."""
        assert request.option is not None
        contract = await self.contracts.underlying(symbol)
        self._daily_loss(config, message)
        self._brake()
        # A call bets on the underlying rising, a put on it falling
        way = 1 if request.option == "call" else -1
        self._opposite(symbol, way, f"a {request.option}", message, long_options_ok=True)
        if request.quantity is not None and request.quantity <= 0:
            raise Refused(f"Quantity must be positive (got {request.quantity})")
        typed_stop = _typed_price(request.underlying_stop, "Underlying stop")
        typed_target = _typed_price(request.underlying_target, "Underlying target")
        drawn = self._drawn_entry(request, symbol, typed_stop, typed_target, SHARE_TICK)
        put = request.option == "put"
        blank = request.quantity is None
        risk, budget = self._funds(config, message, blank)
        try:
            criteria = criteria_of(config)
        except ValueError as error:
            raise Refused(str(error)) from None
        timing = _Timing(f"option plan {symbol} {request.option}")
        spot: float | None = None
        wait: Wait | None = None

        async def judge_stop() -> float:
            """The underlying's price now, the typed or drawn stop and target
            judged by it, or by the drawn entry."""
            nonlocal wait
            assert typed_stop is not None
            price = await self._spot(contract)
            if drawn is None:
                refuse_wrong_side_of_underlying(symbol, put, price, typed_stop)
                if typed_target is not None:
                    refuse_wrong_side_of_target(symbol, put, price, typed_target)
            else:
                assert typed_target is not None
                refuse_wrong_side_of_underlying(symbol, put, drawn, typed_stop)
                wait = _wait(request, symbol, drawn, price, typed_stop, typed_target)
            return price

        # A typed stop is judged before a contract is looked for
        if typed_stop is not None:
            spot = await judge_stop()
            timing.stage("spot")
        # What the choice depends on: the same key, the same contract
        key = (
            symbol, request.option, message["mode"], config.opt_min_volume, config.opt_min_delta,
            config.opt_target_delta, config.opt_num_strikes, config.opt_allow_0dte,
            # The Risk leaves contracts out by what they lose at the stop
            risk and (risk["percent"], typed_stop, config.order_sl_percent),
            # The values a waiting one is chosen by are those at its entry
            drawn,
        )  # fmt: skip
        index = symbol in INDICES

        def seen(op: Opt) -> Opt:
            """A contract as it is chosen and sized: as quoted now, or, of one
            that waits, as estimated with the underlying at the entry."""
            if drawn is None:
                return op
            assert spot is not None
            return at_entry(op, drawn - spot)

        def premium_of(op: Opt) -> float:
            return _option_price(op.mid if op.estimate is None else op.estimate, index)

        def loss_of(op: Opt) -> float:
            """What a contract quoted so loses at its stop."""
            op = seen(op)
            entry = premium_of(op)
            if typed_stop is not None:
                assert spot is not None
                reckoned_from = spot if drawn is None else drawn
                return _loss_at_underlying(entry, round(op.delta, 4), reckoned_from, typed_stop)
            try:
                percent = config.order_sl_percent
                tick = option_tick(entry, index)
                stop = _percent_leg("long", entry, percent, -1, "Stop loss", tick)
            except Refused:
                stop = None  # under a tick: refused if it's the one chosen
            return _loss_on_premium(entry, stop)

        def reject(op: Opt) -> str | None:
            """Why the filters, the Risk's among them, leave a contract out."""
            reason = reject_reason(seen(op), budget, criteria)
            # Without it there is no estimate
            if reason is None and drawn is not None and not op.gamma:
                reason = "gamma missing"
            if reason is None and blank and risk:
                reason = risk_reason(loss_of(op), risk["dollars"])
            return reason

        # A named contract is chosen among the offered; else the one the last
        # choice picked, if recent, is quoted again
        picked = None if request.con_id is not None else self._pick(key)
        offered: list[Contract] = []
        # The strikes offered are those around a waiting one's entry
        around = spot if drawn is None else drawn
        if picked is None:
            offered = await self._offered(contract, request, config, timing, around)
        # The IV filter, for a remembered pick too (a cap may have been set
        # since), and before any quote: IB can take 30 s to answer it, and the
        # order is priced with what is quoted after
        iv = await self._iv_report(contract, criteria, timing)
        # Of the IV filter, a contract named is the user's own choice: only warned
        if request.con_id is None and iv.get("iv_reject"):
            raise Refused(f"{symbol} {iv['iv_reject']}: options are expensive; order not sent")
        chosen = None
        if request.con_id is not None:
            [chosen] = await self._quotes(offered[:1], timing)
            if chosen.mid <= 0:
                what = f"{symbol} {request.option}"
                raise Refused(f"No quote for the {what} chosen; order not sent")
            # The filters rule the user's choice too, at the quote it's bought at
            if (reason := reject(chosen)) is not None:
                raise Refused(
                    f"{symbol} {request.option} chosen fails a filter: {reason}; order not sent"
                )
        elif picked is not None:
            chosen = await self._requoted(key, picked, reject, timing)
            if chosen is None:  # it fails the filters now: choose again
                offered = await self._offered(contract, request, config, timing, around)
        if chosen is None:
            chosen = await self._best(
                offered, symbol, request.option, budget, criteria, reject, seen, timing
            )
            self._picks[key] = (time.monotonic(), chosen.contract)
        timing.done()
        if typed_stop is not None:
            # Read again: the choice can take seconds, and a stop the underlying
            # has crossed meanwhile would sell what is bought at once
            spot = await judge_stop()
        estimated = seen(chosen)
        entry = premium_of(estimated)
        tick = option_tick(entry, index)
        underlying_stop = None
        stop_percent, target_percent = config.order_sl_percent, config.order_tp_percent
        if typed_stop is not None:
            assert spot is not None
            reckoned_from = spot if drawn is None else drawn
            underlying_stop = UnderlyingStop(typed_stop, contract, put, reckoned_from, typed_target)
            # The only leg: the holding has no other stop, and beside this one
            # IB holds a take profit back for margin, as a short sale, so it
            # would never fill (spec 69, ticket 03)
            stop_percent = target_percent = None
        stop_loss, take_profit = leg_prices(
            "long",
            entry,
            replace(config, order_sl_percent=stop_percent, order_tp_percent=target_percent),
            tick,
        )
        loss = loss_of(chosen)
        sizing = self._sized_contracts(
            request.quantity, entry, loss, risk, budget, message["buying_power"]
        )
        bought = chosen.contract
        # What a waiting one is quoted at now, beside the estimate at its entry
        quoted_now = {} if drawn is None else {
            "premium_now": _option_price(chosen.mid, index),
            "delta_now": round(chosen.delta, 4),
        }
        return Plan(
            bought, symbol, "long", "MKT" if wait else config.order_type, entry, sizing.quantity, stop_loss, take_profit,
            CONTRACT_MULTIPLIER,
            {
                "expiration": expiration_of(bought).isoformat(),
                "strike": bought.strike,
                "right": bought.right,
                "delta": round(estimated.delta, 4),
                "con_id": bought.conId,
                **quoted_now,
            },
            stop_loss_percent=stop_percent,
            take_profit_percent=target_percent,
            tick=tick,
            risk=risk,
            sizing=sizing,
            iv=iv,
            underlying_stop=underlying_stop,
            loss_per_contract=loss,
            wait=wait,
        )  # fmt: skip

    @classmethod
    def _sized_contracts(
        cls,
        typed: int | None,
        entry: float,
        loss: float,
        risk: dict | None,
        budget: float | None,
        buying_power: float | None,
    ) -> Sizing:
        """How many contracts an Open of options buys, each losing `loss`
        dollars at its stop: the quantity typed, else the Risk's, if one is
        set, else the Budget's."""
        if typed is not None:
            return Sizing(typed, "typed")
        one = f"one contract at ${entry:,.2f}"
        # 0.07 x 100 is 7.000000000000001
        price = round(entry * CONTRACT_MULTIPLIER, 2)
        if not risk:
            assert budget is not None
            return Sizing(cls._affordable("Budget", budget, price, one), "budget")
        if loss <= 0:
            raise Refused("A contract loses nothing at its stop: type a quantity to size the order")
        return cls._sized_by_risk(
            risk["dollars"], loss, price, budget, buying_power,
            one, f"{one}: it loses ${loss:,.2f} at its stop",
        )  # fmt: skip

    async def _iv_report(
        self, underlying: Contract, criteria: Criteria, timing: "_Timing"
    ) -> dict:
        """What the IV filter says of the underlying: its IV Rank and IV / HV,
        why its caps reject it, if they do, and which capped measure has no
        data. Empty, with nothing asked of IB, with no cap."""
        if not iv_capped(criteria):
            return {}
        context = await self._iv.of(underlying)
        timing.stage("iv")
        return {
            "iv_rank": None if context.rank is None else round(context.rank, 4),
            "iv_hv_ratio": None if context.ratio is None else round(context.ratio, 2),
            "iv_reject": reject_context(context, criteria),
            "iv_notices": unavailable_measures(context, criteria),
        }

    def _pick(self, key: tuple) -> Contract | None:
        """The contract the last automatic choice of this key picked, if it
        was within PICK_SECONDS. Only which contract is remembered: the price
        and the rules are the order's own."""
        pick = self._picks.get(key)
        if pick is None or time.monotonic() - pick[0] > PICK_SECONDS:
            self._picks.pop(key, None)
            return None
        return pick[1]

    async def _requoted(
        self,
        key: tuple,
        contract: Contract,
        reject: Callable[[Opt], str | None],
        timing: "_Timing",
    ) -> Opt | None:
        """The picked contract quoted again, or None (and forgotten) if it no
        longer passes the filters."""
        [op] = await self._quotes([contract], timing)
        if reject(op) is not None:
            self._picks.pop(key, None)
            return None
        return op

    async def _offered(
        self,
        underlying: Contract,
        request: OpenRequest,
        config: Config,
        timing: "_Timing",
        spot: float | None = None,
    ) -> list[Contract]:
        """The contracts to choose from: the candidates, or the one of them
        the request names. Refused with none. `spot` is the underlying's
        price, if it's known already."""
        assert request.option is not None
        _, candidates = await self._candidates(underlying, request.option, config, timing, spot)
        what = f"{request.symbol.strip().upper()} {request.option}s"
        if request.con_id is not None:
            candidates = [c for c in candidates if c.conId == request.con_id]
            if not candidates:
                raise Refused(f"Contract {request.con_id} is not among {what}")
        elif not candidates:
            raise Refused(f"No {what} to choose from")
        return candidates

    async def _best(
        self,
        candidates: list[Contract],
        symbol: str,
        option: str,
        budget: float | None,
        criteria: Criteria,
        reject: Callable[[Opt], str | None],
        seen: Callable[[Opt], Opt],
        timing: "_Timing",
    ) -> Opt:
        """The candidate the ranking puts first of those `reject` (the filters
        and the Risk's) lets through, each ranked as `seen`, or why none
        qualifies. Returned as quoted."""
        options = await self._quotes(candidates, timing, lambda op: reject(op) is None)
        ranked = rank([seen(op) for op in options if reject(op) is None], budget, criteria)
        timing.stage("rank")
        if not ranked:
            timing.done()
            why = tally(r for op in options if (r := reject(op)))
            raise Refused(f"No {symbol} {option} qualifies: {why}")
        first = ranked[0][0].contract
        return next(op for op in options if op.contract is first)

    async def _candidates(
        self,
        contract: Contract,
        option: str,
        config: Config,
        timing: "_Timing | None" = None,
        spot: float | None = None,
    ) -> tuple[float, list[Contract]]:
        """The underlying's price and the out-of-the-money contracts of the
        side (call or put) of the first two expirations around it: strikes at
        or above the spot for a call, at or below it for a put, the
        `OPT_NUM_STRIKES` nearest to it of each, the nearest first. The ones
        in the money are never asked for: their delta is too high to score."""
        right = "C" if option == "call" else "P"
        # A warm-up of this symbol already asking IB for the window: wait for it
        # rather than ask again
        warming = self._warming.get(contract.symbol)
        if warming is not None:
            await asyncio.wait({warming}, timeout=WARM_JOIN_SECONDS)
        if spot is None:
            spot = await self._spot(contract)
            if timing:
                timing.stage("spot")
        session = await self.contracts.session(contract, self._now())
        window = await self.contracts.options(contract, spot, session)
        if timing:
            timing.stage("window")
        return spot, _nearest_strikes(
            [
                c
                for c in window.contracts
                if c.right == right
                and (config.opt_allow_0dte or expiration_of(c) > session)
                and (c.strike >= spot if right == "C" else c.strike <= spot)
            ],
            spot,
            config.opt_num_strikes,
        )

    async def chain(self, request: OpenRequest) -> dict:
        """The contracts the manual selection (`OPT_SELECTION`) lists: each
        of the first two expirations' strikes around the spot with its quote,
        delta, volume and score (0 to 100, as `auto` ranks them; None if it
        fails the filters), the reason it fails the filters (its Open would be
        refused) and, as `auto_con_id`, the contract `auto` would buy. With a
        cap of the IV filter, what it says of the underlying (`_iv_report`),
        which here only warns. In `auto` there's no chain:
        the page buys what the preview says. Sends nothing; the Open of the
        contract chosen is an ordinary one with its `con_id`."""
        message = self._account()
        config = options_config(self.config())
        symbol = request.symbol.strip().upper()
        if request.option is None:
            raise Refused("The chain is for a call or a put")
        if is_continuous(symbol):
            _refuse_untradable_future(request, symbol)
        if config.opt_selection != "manual":
            return {"selection": "auto"}
        contract = await self.contracts.underlying(symbol)
        self._daily_loss(config, message)
        self._brake()
        try:
            criteria = criteria_of(config)
        except ValueError as error:
            raise Refused(str(error)) from None
        try:
            budget: float | None = self._budget(config, message)
        except Refused:
            budget = None  # the preview says so when it's needed
        timing = _Timing(f"option chain {symbol} {request.option}")
        drawn = _typed_price(request.entry_price, "Entry price")
        now = None if drawn is None else await self._spot(contract)
        around, candidates = await self._candidates(
            contract, request.option, config, timing, drawn
        )
        spot = around if now is None else now
        if not candidates:
            raise Refused(f"No {symbol} {request.option}s to choose from")
        self.contracts.remember(candidates)
        iv = await self._iv_report(contract, criteria, timing)
        options = await self._quotes(candidates, timing)
        seen = options if drawn is None else [at_entry(op, drawn - spot) for op in options]
        # One with no gamma has no estimate to be chosen by
        ranked = rank([op for op in seen if drawn is None or op.gamma], budget, criteria)
        timing.stage("rank")
        timing.done()
        scores = {op.contract.conId: score for op, score in ranked}
        expirations: dict[str, list[dict]] = {}
        index = symbol in INDICES
        for op, there in zip(options, seen, strict=True):
            picked = op.contract
            reason = reject_reason(there, budget, criteria)
            at_the_entry = {}
            if drawn is not None:
                if reason is None and not op.gamma:
                    reason = "gamma missing"
                estimate = there.estimate
                at_the_entry = {
                    "entry_premium": None if estimate is None else _option_price(estimate, index),
                    "entry_delta": round(there.delta, 4),
                }
            expirations.setdefault(expiration_of(picked).isoformat(), []).append(
                {
                    "con_id": picked.conId,
                    "strike": picked.strike,
                    "bid": op.bid,
                    "ask": op.ask,
                    "spread": round(op.spread, 4),
                    "delta": round(op.delta, 4),
                    "volume": op.volume,
                    # 0 to 100, None for a contract that fails a filter
                    "score": (
                        round(scores[picked.conId] * 100) if picked.conId in scores else None
                    ),
                    "reject": reason,
                    **at_the_entry,
                }
            )
        return {
            "selection": "manual",
            "spot": spot,
            "auto_con_id": ranked[0][0].contract.conId if ranked else None,
            "expirations": [
                {"expiration": day, "contracts": sorted(rows, key=lambda r: r["strike"])}
                for day, rows in sorted(expirations.items())
            ],
        } | iv

    async def underlying_price(self, symbol: str) -> float:
        """The price of a ticker now, as an Open with an underlying stop takes
        it; refused with none."""
        return await self._spot(await self.contracts.underlying(symbol))

    async def _spot(self, contract: Contract) -> float:
        """The underlying's price: from the line the chart already streams if
        it ticked within SPOT_FRESH_SECONDS, else from a snapshot. Either way
        the last, else the middle of its quote or its close (an index has no
        bid or ask)."""
        price = await self._streamed_price(contract)
        if price is not None:
            return price
        [ticker] = await answered(
            self.ib.reqTickersAsync(contract), f"the price of {contract.symbol}"
        )
        price = _price_of(ticker)
        if price is None:
            raise Refused(f"No price available for {contract.symbol}; order not sent")
        return price

    async def _streamed_price(self, contract: Contract) -> float | None:
        """The price of the underlying's open line, None without one or when
        it's stale. Stale doesn't count outside regular hours: a closed market
        sends nothing, and its last price or close is the price (the snapshot
        takes ~11 s to say the same). Only read: ib_async keeps one Ticker per
        contract."""
        ticker = await self._usable_line(contract, lambda t: _price_of(t) is not None)
        return None if ticker is None else _price_of(ticker)

    async def _usable_line(
        self, contract: Contract, has_price: Callable[[Ticker], bool], extended: bool = False
    ) -> Ticker | None:
        """The contract's open line if it has the price wanted (`has_price`)
        and ticked within SPOT_FRESH_SECONDS, or any time outside regular
        hours; else None and the snapshot decides. `extended` is for an order
        that will work in the pre-market or the post-market, where shares do
        trade: within EXTENDED_FRESH_SECONDS. Never requests the line."""
        ticker = self._level_1(contract)
        if ticker is None or not has_price(ticker):
            return None
        now = self._now()
        fresh = EXTENDED_FRESH_SECONDS if extended else SPOT_FRESH_SECONDS
        if ticker.time is not None and (now - ticker.time).total_seconds() <= fresh:
            return ticker
        if extended:
            return None
        try:
            closed = not await self.contracts.in_regular_hours(contract, now)
        except Exception:  # noqa: BLE001 - the snapshot decides then
            return None
        return ticker if closed else None

    async def _quotes(
        self,
        contracts: list[Contract],
        timing: "_Timing | None" = None,
        qualifies: Callable[[Opt], bool] | None = None,
    ) -> list[Opt]:
        """The contracts with their quotes and greeks, once every line has
        sent them or QUOTE_SECONDS have passed. With `qualifies` (the
        automatic choice) it needn't wait for the last line: a line that
        quotes nothing is decided too, and once a contract qualifies, so is
        the wait when no line has changed for QUOTE_QUIET_SECONDS. The lines are shared with
        everything else IB limits, so the ones opened here are cancelled before
        returning."""
        # ib_async keeps one Ticker and request id per contract: a line
        # someone else holds (a chart, the GEX's batch) is read as it is,
        # not requested again, and left open
        tickers: list[Ticker] = []
        opened: list[Ticker] = []
        for contract in contracts:
            shared = self._lines.holds(contract)
            ticker = self._lines.hold(contract)
            if not shared:
                opened.append(ticker)
            tickers.append(ticker)
        # Nothing IB sends can arrive before this returns to the event loop
        for ticker in opened:
            _forget(ticker)
        changed = asyncio.Event()
        timed_out = False

        def on_update(_):
            changed.set()

        for ticker in tickers:
            ticker.updateEvent += on_update
        try:
            try:
                async with asyncio.timeout(QUOTE_SECONDS):
                    decided = _decided if qualifies else _sent
                    while not all(decided(ticker) for ticker in tickers):
                        changed.clear()
                        if qualifies is None:
                            await changed.wait()
                            continue
                        try:
                            await asyncio.wait_for(changed.wait(), QUOTE_QUIET_SECONDS)
                        except TimeoutError:
                            # Quiet, with a contract that qualifies: go on with it
                            if any(
                                _sent(ticker) and qualifies(opt_of(ticker)) for ticker in tickers
                            ):
                                break
            except TimeoutError:
                timed_out = True
            if timing:
                timing.stage(
                    "quotes",
                    requested=len(opened),
                    streaming=len(tickers) - len(opened),
                    sent=sum(_sent(ticker) for ticker in tickers),
                    of=len(tickers),
                    timed_out=timed_out,
                )
            return [opt_of(ticker) for ticker in tickers]
        finally:
            for ticker in tickers:
                ticker.updateEvent -= on_update
            # Cancelled unless someone else holds one; not if the connection
            # ended, as IB forgot its lines
            for contract in contracts:
                self._lines.release(contract)

    @staticmethod
    def _daily_loss(config: Config, message: dict):
        """Refuse while the Daily Loss Limit isn't set, can't be checked
        (net liquidation unknown or not positive) or is reached by the day's
        P&L, which IB gives for the whole account, other applications'
        orders included. IB sends none with the market closed and no holding:
        that's no loss."""
        if not config.daily_loss_percent:
            raise Refused("Daily Loss Limit is not set: set it in Settings, Trading")
        net_liquidation = message["net_liquidation"]
        if net_liquidation is None or net_liquidation <= 0:
            why = "unknown" if net_liquidation is None else f"{net_liquidation:,.2f}"
            raise Refused(f"Daily Loss Limit can't be checked: net liquidation is {why}")
        reached = daily_loss_reached(config, message)
        if reached:
            raise Refused(f"Daily Loss Limit reached (day P&L {reached[0]:.2f} of {reached[1]:.2f})")

    def _opposite(
        self, symbol: str, way: int, what: str, message: dict, *, long_options_ok: bool = False
    ):
        """Refuse an Open against a holding of the same underlying the other
        way, which would reduce or flip it: that's a Close. A waiting entry
        counts as the holding it would become. `way` is 1 for
        a bet on the underlying rising (shares long, a call bought or a put
        sold) and -1 for one on it falling (shares short, a put bought or a
        call sold); `what` names the Open. With `long_options_ok` (a Buy Call /
        Buy Put) the options held long don't count: a call and a put of one
        underlying, or at other strikes, may be held together."""
        for row in [*message["positions"], *self._waiting_rows()]:
            if row["symbol"] != symbol or row["sec_type"] not in ("STK", "OPT"):
                continue
            if long_options_ok and row["sec_type"] == "OPT" and row["qty"] > 0:
                continue
            held = 1 if row["qty"] > 0 else -1
            held_way = held if row["sec_type"] == "STK" or row["right"] == "C" else -held
            if held_way == way:
                continue
            if row.get("waiting"):
                raise _waiting_the_other_way(symbol, row, what)
            qty = abs(row["qty"])
            described = f"{'long' if held > 0 else 'short'} {qty:,.0f}"
            if row["sec_type"] == "OPT":
                described += f" {'call' if row['right'] == 'C' else 'put'}{'' if qty == 1 else 's'}"
            raise Refused(f"{symbol}: already {described}; close it before opening {what}")

    @staticmethod
    def _budget(config: Config, message: dict) -> float:
        """What an Open sized by the Budget may spend: its percent of the cash."""
        if not config.order_budget_percent:
            raise Refused("Budget is not set: type a quantity or set it in Settings, Trading")
        cash = message["cash"]
        if cash is None:
            raise Refused("Account cash is unknown: no Budget to size the order")
        if cash <= 0:
            raise Refused(f"Account cash is {cash:,.2f}: no Budget to size the order")
        return round(cash * config.order_budget_percent / 100, 2)

    async def closing_price(self, contract: Contract, action: str) -> float:
        """The price a Close of shares outside regular hours sets its limit
        from: the bid to sell, the ask to buy, else the last. Refused with none."""
        return await self._entry(contract, "long" if action == "BUY" else "short", True)

    async def _entry(self, contract: Contract, side: Side, extended: bool = False) -> float:
        """The price of the entry: the ask for a long, the bid for a short, the
        last if the side has none. From the line the chart already streams when
        it's fresh (spec 52, ticket 03), else from a snapshot."""
        line = await self._usable_line(
            contract, lambda t: _entry_price(t, side) is not None, extended
        )
        if line is not None:
            return _entry_price(line, side)
        [ticker] = await answered(
            self.ib.reqTickersAsync(contract), f"the price of {contract.symbol}"
        )
        price = _entry_price(ticker, side)
        if price is None:
            raise Refused(f"No price available for {contract.symbol}; order not sent")
        return price


def _forget(ticker: Ticker):
    """Clear what ticker holds from an earlier line on its contract: ib_async
    keeps one Ticker per contract."""
    ticker.bid = ticker.ask = ticker.volume = math.nan
    ticker.callOpenInterest = ticker.putOpenInterest = math.nan
    ticker.modelGreeks = None


def _sent(ticker: Ticker) -> bool:
    """Whether the line has brought the quote, the volume and the greeks."""
    return (
        ticker.modelGreeks is not None
        and not math.isnan(ticker.bid)
        and not math.isnan(ticker.ask)
        and not math.isnan(ticker.volume)
    )


def _decided(ticker: Ticker) -> bool:
    """Whether nothing more the line sends can matter: it has sent it all, or
    IB quotes nothing on the contract (a bid or an ask under zero), which
    can't qualify and sends no greeks."""
    if _sent(ticker):
        return True
    bid, ask = ticker.bid, ticker.ask
    return not math.isnan(bid) and not math.isnan(ask) and (bid <= 0 or ask <= 0)


def _nearest_strikes(contracts: list[Contract], spot: float, count: int) -> list[Contract]:
    """Of each expiration, the contracts of the count strikes nearest to the
    spot, the expirations in order and each one's nearest strike first."""
    ordered: list[Contract] = []
    for expiration in sorted({expiration_of(c) for c in contracts}):
        of_it = [c for c in contracts if expiration_of(c) == expiration]
        nearest = sorted({c.strike for c in of_it}, key=lambda strike: abs(strike - spot))
        wanted = {strike: place for place, strike in enumerate(nearest[:count])}
        ordered += sorted(
            (c for c in of_it if c.strike in wanted), key=lambda c: wanted[c.strike]
        )
    return ordered


def _option_price(mid: float, index: bool) -> float:
    """The middle of a quote on the option's tick."""
    return on_tick(mid, option_tick(mid, index))
