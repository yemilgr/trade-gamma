"""What the trades and the book of a ticker have in common: their status, the
message that tells it, and the pace of retrying what IB limited."""

from typing import Literal

# What a ticker's trades (or book) are doing: taken, not taken, refused for
# lack of a subscription, or for IB's limit
Status = Literal["ok", "off", "no-subscription", "limit"]

# A request IB rejected for its limit is made again every minute
RETRY_SECONDS = 60


def liquidity_message(symbol: str, trades: Status, book: Status = "off") -> dict:
    return {"type": "liquidity", "symbol": symbol, "book": book, "trades": trades}
