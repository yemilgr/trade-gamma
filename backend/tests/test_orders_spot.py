"""Where an option plan reads the underlying's price from (spec 49, ticket 02)."""

from datetime import timedelta

import pytest
from conftest import NOW
from ib_async import Stock, Ticker

from src.orders import Orders
from src.refused import Refused


def stock() -> Stock:
    return Stock("SPY", "SMART", "USD", conId=756733)


def line(at=NOW, **prices) -> Ticker:
    ticker = Ticker(contract=stock())
    for field, value in prices.items():
        setattr(ticker, field, value)
    ticker.time = at
    return ticker


class Hours:
    def __init__(self, regular: bool):
        self.regular = regular

    async def in_regular_hours(self, contract, now) -> bool:
        return self.regular


def orders(ib, ticker: Ticker | None, regular: bool = True) -> Orders:
    return Orders(
        ib, Hours(regular), None, lambda: None, now=lambda: NOW, level_1=lambda contract: ticker
    )


async def test_a_streaming_underlying_is_read_without_asking_ib(ib):
    ib.snapshot_data["SPY"] = {"last": 1.0}

    spot = await orders(ib, line(last=100.5))._spot(stock())

    assert spot == 100.5
    assert ib.snapshot_requests == []


async def test_without_a_line_the_snapshot_is_used(ib):
    ib.snapshot_data["SPY"] = {"last": 99.0}

    assert await orders(ib, None)._spot(stock()) == 99.0
    assert ib.snapshot_requests == ["SPY"]


async def test_a_stale_line_is_not_the_price(ib):
    ib.snapshot_data["SPY"] = {"last": 99.0}
    stale = line(at=NOW - timedelta(seconds=6), last=100.5)

    assert await orders(ib, stale)._spot(stock()) == 99.0
    assert ib.snapshot_requests == ["SPY"]


async def test_with_the_market_closed_a_stale_line_is_still_the_price(ib):
    ib.snapshot_data["SPY"] = {"last": 99.0}
    stale = line(at=NOW - timedelta(hours=15), last=100.5)

    assert await orders(ib, stale, regular=False)._spot(stock()) == 100.5
    assert ib.snapshot_requests == []


async def test_a_line_that_has_not_ticked_yet_is_not_the_price(ib):
    ib.snapshot_data["SPY"] = {"last": 99.0}
    empty = Ticker(contract=stock())

    assert await orders(ib, empty)._spot(stock()) == 99.0


async def test_an_index_line_with_no_bid_or_ask_gives_the_last_else_the_close(ib):
    assert await orders(ib, line(last=5000.0, close=4990.0))._spot(stock()) == 5000.0
    assert await orders(ib, line(close=4990.0))._spot(stock()) == 4990.0
    assert ib.snapshot_requests == []


async def test_the_middle_of_the_quote_without_a_last(ib):
    quote = line(bid=100.0, ask=101.0, bidSize=1, askSize=1)

    assert await orders(ib, quote)._spot(stock()) == 100.5


async def test_a_fresh_line_with_no_price_falls_back_to_the_snapshot(ib):
    ib.snapshot_data["SPY"] = {"last": 99.0}

    assert await orders(ib, line())._spot(stock()) == 99.0


async def test_with_no_price_anywhere_the_open_is_refused(ib):
    with pytest.raises(Refused, match="No price available for SPY"):
        await orders(ib, None)._spot(stock())


# The entry of an Open of shares (spec 52, ticket 03)


async def test_a_fresh_line_gives_the_entry_without_asking_ib(ib):
    ib.snapshot_data["SPY"] = {"ask": 1.0}

    assert await orders(ib, line(ask=100.1, bid=100.0, last=100.05))._entry(stock(), "long") == 100.1
    assert await orders(ib, line(ask=100.1, bid=100.0, last=100.05))._entry(stock(), "short") == 100.0
    assert ib.snapshot_requests == []


async def test_a_line_without_the_sides_price_gives_its_last(ib):
    assert await orders(ib, line(last=100.05))._entry(stock(), "long") == 100.05
    assert ib.snapshot_requests == []


async def test_a_stale_line_during_the_session_is_not_the_entry(ib):
    ib.snapshot_data["SPY"] = {"ask": 99.0, "last": 98.9}
    stale = line(at=NOW - timedelta(seconds=6), ask=100.1, last=100.0)

    assert await orders(ib, stale)._entry(stock(), "long") == 99.0
    assert ib.snapshot_requests == ["SPY"]


async def test_a_stale_line_with_the_market_closed_is_the_entry(ib):
    stale = line(at=NOW - timedelta(hours=5), ask=100.1, last=100.0)

    assert await orders(ib, stale, regular=False)._entry(stock(), "long") == 100.1
    assert ib.snapshot_requests == []


async def test_without_a_line_or_a_price_on_it_the_snapshot_is_the_entry(ib):
    ib.snapshot_data["SPY"] = {"ask": 99.0}

    assert await orders(ib, None)._entry(stock(), "long") == 99.0
    assert await orders(ib, line())._entry(stock(), "long") == 99.0
    assert ib.snapshot_requests == ["SPY", "SPY"]


async def test_with_no_price_anywhere_the_open_is_refused(ib):
    ib.snapshot_data["SPY"] = {}

    with pytest.raises(Refused, match="No price available for SPY; order not sent"):
        await orders(ib, None)._entry(stock(), "long")
