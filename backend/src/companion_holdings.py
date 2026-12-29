"""A ticker's holdings as the companion's briefing says them (spec 57): built
field by field from the account message, so no account number or balance goes."""

from datetime import datetime

from .account import TICKER_TYPES
from .futures import is_continuous, root_of
from .models import ET
from .protective import kind_of_row


def contract_name(row: dict) -> str:
    if row["sec_type"] != "OPT":
        return f"{row['symbol']} shares" if row["sec_type"] == "STK" else f"{row['symbol']} {row['sec_type']}"
    expiry = row["expiry"] or ""
    return f"{row['symbol']} {expiry[:4]}-{expiry[4:6]}-{expiry[6:]} {row['strike']:g} {row['right']}"


def _price(row: dict) -> float | None:
    """What a share, or a share of an option, is at: the value of the holding
    over what it cost, times what it cost each."""
    if row["market_value"] is None or not row["cost"]:
        return None
    return round(row["avg_price"] * row["market_value"] / row["cost"], 4)


def _how(trail: dict) -> dict:
    """How a Managed Trail moves a stop (spec 74), in words."""
    value, interval = trail["value"], trail["interval"]
    extreme = "low" if trail["below"] else "high"
    behind = {
        "$": f"${value:,.2f}",
        "%": f"{value:g}%",
        "atr": f"{value:g}x the {interval} candle ATR",
        "candles": f"at the {extreme} of the last {value:g} closed {interval} candles",
    }[trail["mode"]]
    state = trail["state"]
    if state == "waiting":
        state = f"waiting to start once the price reaches {trail['start_price']:,.2f}"
    elif state == "paused":
        state = "paused, not moving"
    elif trail["lost"]:
        state = "not moving: no price to follow"
    follows = {"share": "share price", "premium": "premium", "underlying": "underlying"}
    return {
        "behind": behind,
        "follows": f"the {follows[trail['source']]}",
        "moves": f"at each {interval} candle close" if trail["move"] == "close" else "with the live price",
        "state": state,
    }


def _exits(orders: list[dict], held: dict, trail: dict | None) -> tuple[list[dict], list[dict]]:
    """The stops and take profits on a holding. A leg of an entry still to
    fill (its parent is alive) protects nothing yet. An underlying stop has no
    `price`, which is the holding's own, but the underlying's (spec 69)."""
    pending = {order["order_id"] for order in orders if order["con_id"] == held["id"] and order["order_id"]}
    closing = "SELL" if held["qty"] > 0 else "BUY"
    stops, takes = [], []
    for order in orders:
        if order["con_id"] != held["id"] or order["side"] != closing or order["parent_id"] in pending:
            continue
        quantity = order["remaining"]
        kind = kind_of_row(order)
        if kind in ("stop", "trail"):
            trailing = kind == "trail" or trail is not None
            stops.append({"price": order["stop"], "quantity": quantity, "trailing": trailing})
            if trail is not None and kind == "stop":
                stops[-1]["trail"] = _how(trail)
        elif kind == "underlying_stop":
            stop = order["underlying_stop"]
            side = "at_or_above" if stop["above"] else "at_or_below"
            # One with only a target has no stop to tell of
            if stop["price"] is not None:
                stops.append(
                    {f"underlying_{side}": stop["price"], "quantity": quantity, "trailing": trail is not None}
                )
                if trail is not None:
                    stops[-1]["trail"] = _how(trail)
            if "target" in stop:
                past = "at_or_below" if stop["above"] else "at_or_above"
                takes.append({f"underlying_{past}": stop["target"], "quantity": quantity})
        elif kind == "take_profit":
            price = order["limit"] if order["type"] == "LMT" else order["stop"]
            takes.append({"price": price, "quantity": quantity})
    return stops, takes


def exits_followed(holdings: list[dict] | None, price: float | None) -> dict | None:
    """What the journal measures a recommendation on a holding against (spec
    70), of the ticker's holdings as holdings_of gives them: which way it gains
    as the ticker rises (`side`), and its stop and take profit that are prices
    of the ticker, the nearest to `price` if several. `option`: it is one.
    `premium`: an option whose stop, if any, isn't such a price. Of several holdings, the shares (or
    a future), else an option with an underlying stop, else the first. None
    with no holding."""
    if not holdings:
        return None

    def is_option(held: dict) -> bool:
        return held["contract"].endswith((" C", " P"))

    def underlying(held: dict, orders: str = "stops") -> list[float]:
        return [
            price
            for stop in held[orders]
            for key, price in stop.items()
            if key.startswith("underlying_")
        ]

    held = min(holdings, key=lambda held: 0 if not is_option(held) else 1 if underlying(held) else 2)
    long = (held["quantity"] > 0) != held["contract"].endswith(" P")
    if is_option(held):
        # Its take profits are premiums, but those at a price of its underlying
        stops, takes = underlying(held), underlying(held, "take_profits")
        premium = not stops
    else:
        stops = [stop["price"] for stop in held["stops"] if stop.get("price") is not None]
        takes = [take["price"] for take in held["take_profits"] if "price" in take]
        premium = False

    def nearest(prices: list[float]) -> float | None:
        return min(prices, key=lambda one: abs(one - (price or 0)), default=None)

    return {
        "side": "long" if long else "short",
        "stop": nearest(stops),
        "target": nearest(takes),
        "option": is_option(held),
        "premium": premium,
    }


def holdings_of(account: dict | None, symbol: str, trails: list[dict] = []) -> list[dict] | None:
    """What the account holds of a ticker, its options too, their stops with
    how the Managed Trails of `trails` move them; None while that isn't known
    (nothing heard of the account, or IB dropped)."""
    if account is None or not account["available"] or account["stale"]:
        return None
    holdings = []
    for row in account["positions"]:
        if row["underlying"] != symbol or not row["qty"]:
            continue
        trail = next((one for one in trails if one["con_id"] == row["id"]), None)
        stops, takes = _exits(account["orders"], row, trail)
        holdings.append(
            {
                "contract": contract_name(row),
                "quantity": row["qty"],
                "average_price": round(row["avg_price"], 4),
                "price": _price(row),
                "stops": stops,
                "take_profits": takes,
                "unrealized_pnl": row["unrealized"],
                "unrealized_pnl_percent": row["unrealized_pct"],
            }
        )
    return holdings


def _of_ticker(execution: dict, symbol: str) -> bool:
    if is_continuous(symbol):
        return execution["sec_type"] == "FUT" and execution["symbol"] == root_of(symbol)
    return execution["sec_type"] in TICKER_TYPES and execution["symbol"] == symbol


def executions_of(executions: list[dict], symbol: str) -> list[dict]:
    """A ticker's executions (its options' too), of the store's."""
    return [execution for execution in executions if _of_ticker(execution, symbol)]


def as_told(execution: dict) -> dict:
    """An execution as the briefing says it: no quantity."""
    return {
        "time": f"{datetime.fromtimestamp(execution['time'], ET):%H:%M:%S} ET",
        "side": execution["action"].lower(),
        "contract": contract_name(execution),
        "price": round(execution["price"], 4),
    }
