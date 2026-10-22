"""Resolving the ticker typed in the UI to the underlying contract IB knows."""

import pytest

from src.contracts import Contracts, UnknownTicker


@pytest.mark.parametrize("typed, symbol", [("spy", "SPY"), ("AAPL", "AAPL")], ids=["etf", "stock"])
async def test_a_stock_or_etf_resolves_to_a_smart_routed_usd_stock(ib, typed, symbol):
    contracts = Contracts(ib)

    contract = await contracts.underlying(typed)

    assert (contract.secType, contract.symbol) == ("STK", symbol)
    assert (contract.exchange, contract.currency) == ("SMART", "USD")
    assert contract.conId


async def test_a_ticker_ib_does_not_recognise_is_unknown(ib):
    ib.unknown_symbols.add("ZZZZ")
    contracts = Contracts(ib)

    with pytest.raises(UnknownTicker, match="ZZZZ"):
        await contracts.underlying("ZZZZ")
