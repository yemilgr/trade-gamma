"""The level of a Managed Trail (spec 74): pure, no IB."""

import pytest

from src.managed_trail import clicked_value, level_of, next_stop, trailed_distance

# `below`: the stop is under the price (a long share or premium), else over it


@pytest.mark.parametrize(
    "mode, value, below, level",
    [
        ("$", 1.5, True, 98.5),
        ("$", 1.5, False, 101.5),
        ("%", 2, True, 98.0),
        ("%", 2, False, 102.0),
    ],
)
def test_the_level_is_behind_the_price_by_the_modes_distance(mode, value, below, level):
    assert level_of(mode, value, 100.0, below) == pytest.approx(level)


@pytest.mark.parametrize(
    "current, level, price, below, sent",
    [
        # Long: up only, rounded down to the tick (away from the market)
        (99.0, 99.509, 101.0, True, 99.5),
        (99.0, 98.5, 100.0, True, None),
        (99.0, 99.0, 100.5, True, None),
        (99.0, 99.004, 100.5, True, None),  # less than a tick better
        (99.0, 99.01, 100.5, True, 99.01),
        # Short: down only, rounded up
        (101.0, 100.491, 99.0, False, 100.5),
        (101.0, 101.5, 99.0, False, None),
        (101.0, 100.996, 99.0, False, None),
    ],
)
def test_the_stop_moves_only_in_the_holdings_favour_on_the_tick(current, level, price, below, sent):
    assert next_stop(current, level, price, 0.01, below) == sent


@pytest.mark.parametrize(
    "current, level, price, below, sent",
    [
        (99.0, 100.0, 100.0, True, None),  # at the market
        (99.0, 99.995, 100.0, True, 99.99),  # a tick behind
        (101.0, 100.0, 100.0, False, None),
        (101.0, 100.005, 100.0, False, 100.01),
        (99.0, 99.8, 99.7, True, None),  # past the market: not sent, the stop stays
    ],
)
def test_a_level_not_a_tick_behind_the_price_is_not_sent(current, level, price, below, sent):
    assert next_stop(current, level, price, 0.01, below) == sent


def test_the_click_sets_the_distance():
    assert clicked_value("$", 99.0, 101.5, 0.01) == 2.5
    assert clicked_value("$", 101.0, 99.5, 0.01) == 1.5
    assert clicked_value("%", 98.0, 100.0, 0.01) == 2.0


def test_what_the_line_says_it_trails_behind_by():
    assert trailed_distance("$", 1.2, 612.40, True, 0.01) == 1.2
    # 2 % under 100 is 98: 2 behind, read off the stop
    assert trailed_distance("%", 2, 98.0, True, 0.01) == 2.0
    assert trailed_distance("%", 2, 102.0, False, 0.01) == 2.0
