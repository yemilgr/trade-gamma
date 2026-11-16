from types import SimpleNamespace

from src.subscriptions import Subscriptions


def subscriptions(market_open: bool, candle_heard: float, spot_heard: float):
    """A Subscriptions with one ticker's candle stream and spot, nothing from IB."""
    found = Subscriptions.__new__(Subscriptions)
    found.market_open = market_open
    restarted: list[str] = []
    found._candles = {
        ("SPY", "5m"): SimpleNamespace(
            heard=candle_heard, restart=lambda: restarted.append("SPY")
        )
    }
    found._spots = {"SPY": SimpleNamespace(heard=spot_heard)}
    return found, restarted


def test_a_candle_stream_silent_while_the_price_moves_is_requested_again():
    found, restarted = subscriptions(True, candle_heard=100, spot_heard=190)
    assert found.revive_stalled_candles(now=200) == [("SPY", "5m")]
    assert restarted == ["SPY"]


def test_a_recent_candle_is_left_alone():
    found, restarted = subscriptions(True, candle_heard=190, spot_heard=199)
    assert found.revive_stalled_candles(now=200) == []
    assert restarted == []


def test_no_price_since_the_last_candle_is_no_stall():
    found, restarted = subscriptions(True, candle_heard=100, spot_heard=90)
    assert found.revive_stalled_candles(now=200) == []
    assert restarted == []


def test_with_the_market_closed_nothing_is_requested_again():
    found, restarted = subscriptions(False, candle_heard=100, spot_heard=190)
    assert found.revive_stalled_candles(now=200) == []
    assert restarted == []
