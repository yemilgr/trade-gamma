"""Which price of the underlying's ticker is the spot."""

import pytest
from ib_async import Stock, Ticker

from src.answers import NoAnswer
from src.spot import current_spot, spot_price


def ticker(**prices) -> Ticker:
    # Ticker resets its prices in __post_init__, so they're set afterwards
    ticker = Ticker()
    for field, value in prices.items():
        setattr(ticker, field, value)
    return ticker


def test_the_spot_is_the_last_price_while_there_is_one():
    quote = ticker(last=763.53, bid=763.50, bidSize=300, ask=763.52, askSize=200)

    assert spot_price(quote) == 763.53


def test_without_a_last_price_the_spot_is_the_midpoint():
    quote = ticker(bid=763.50, bidSize=300, ask=763.60, askSize=200, close=760.00)

    assert spot_price(quote) == pytest.approx(763.55)


def test_without_a_last_price_or_a_quote_the_spot_is_the_close():
    # IB sends -1 for a bid and ask it doesn't have
    quote = ticker(bid=-1, bidSize=0, ask=-1, askSize=0, close=760.00)

    assert spot_price(quote) == 760.00


def test_without_any_price_there_is_no_spot():
    assert spot_price(ticker()) is None


def test_a_last_price_of_minus_1_is_no_last_price():
    # What IB sends, and ib_async keeps, while nothing has traded
    quote = ticker(last=-1, bid=763.50, bidSize=300, ask=763.60, askSize=200)

    assert spot_price(quote) == pytest.approx(763.55)


async def test_a_price_ib_never_answers_for_is_no_answer(ib, quick_answers):
    ib.unanswered_snapshots.add("SPY")
    spy = Stock("SPY", "SMART", "USD", conId=1)

    with pytest.raises(NoAnswer, match="the price of SPY"):
        await current_spot(ib, spy)
