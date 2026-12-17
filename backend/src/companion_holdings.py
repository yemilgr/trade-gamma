"""A ticker's holdings as the companion's briefing says them (spec 57): built
field by field from the account message, so no account number or balance goes."""

from .protective import kind_of_row


def _contract(row: dict) -> str:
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


def _exits(orders: list[dict], held: dict) -> tuple[list[dict], list[dict]]:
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
            trailing = kind == "trail"
            stops.append({"price": order["stop"], "quantity": quantity, "trailing": trailing})
        elif kind == "underlying_stop":
            stop = order["underlying_stop"]
            side = "at_or_above" if stop["above"] else "at_or_below"
            stops.append(
                {f"underlying_{side}": stop["price"], "quantity": quantity, "trailing": False}
            )
        elif kind == "take_profit":
            price = order["limit"] if order["type"] == "LMT" else order["stop"]
            takes.append({"price": price, "quantity": quantity})
    return stops, takes


def holdings_of(account: dict | None, symbol: str) -> list[dict] | None:
    """What the account holds of a ticker, its options too; None while that
    isn't known (nothing heard of the account, or IB dropped)."""
    if account is None or not account["available"] or account["stale"]:
        return None
    holdings = []
    for row in account["positions"]:
        if row["underlying"] != symbol or not row["qty"]:
            continue
        stops, takes = _exits(account["orders"], row)
        holdings.append(
            {
                "contract": _contract(row),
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
