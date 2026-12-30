"""Round Trips worked out from the executions kept (spec 77)."""

import pytest

from src.round_trips import Execution, Expiry, Gap, round_trips, told

SHARES = {"symbol": "SPY", "sec_type": "STK", "multiplier": 1.0}
CALL = {"symbol": "SPY", "sec_type": "OPT", "multiplier": 100.0}


def execution(n, action, shares, price, realized=0.0, commission=1.0, contract=SHARES, con_id=1, exec_id=None):
    return Execution(exec_id or f"x.{n}.01", n, con_id, contract, action, shares, price, commission, realized)


def test_from_flat_to_flat_is_one_trade_with_its_partials_and_what_was_added():
    [trip] = round_trips(
        [
            execution(1, "BUY", 10, 100),
            execution(2, "BUY", 10, 102),
            execution(3, "SELL", 5, 104, realized=14),
            execution(4, "SELL", 15, 103, realized=29),
        ]
    )

    assert (trip.opened, trip.closed, trip.long, trip.entered) == (1, 4, True, 20)
    assert trip.pnl == 43
    assert trip.entry_of_last(10) == 102
    assert trip.entry_of_last(15) == pytest.approx((10 * 102 + 5 * 100) / 15)


def test_an_execution_that_reverses_the_holding_closes_a_trade_and_opens_another():
    first, second = round_trips(
        [
            execution(1, "BUY", 5, 100),
            execution(2, "SELL", 10, 101, realized=3),
            execution(3, "BUY", 5, 99, realized=8),
        ]
    )

    assert (first.long, first.closed, first.pnl, first.exits) == (True, 2, 3, [(5, 101)])
    assert (second.long, second.opened, second.closed, second.pnl) == (False, 2, 3, 8)
    assert second.entries == [("x.2:r", 5, 101)]
    assert first.id != second.id


def test_contracts_are_trades_apart_and_one_not_flat_is_open():
    trips = round_trips([execution(1, "BUY", 1, 10), execution(2, "SELL", 1, 10, con_id=2)])

    assert [(t.con_id, t.closed, t.position) for t in trips] == [(1, None, 1), (2, None, -1)]


def test_a_correction_takes_the_place_of_what_it_corrects():
    [trip] = round_trips(
        [
            execution(1, "BUY", 5, 100, exec_id="a.b.01"),
            execution(2, "SELL", 5, 101, realized=5, exec_id="c.d.01"),
            execution(1, "BUY", 5, 99, exec_id="a.b.02"),
            execution(2, "SELL", 5, 101, realized=10, exec_id="c.d.02"),
        ]
    )

    assert (trip.id, trip.entered, trip.entry_of_last(5), trip.pnl) == ("a.b", 5, 99, 10)


def test_without_ibs_report_of_a_close_the_pnl_is_not_known():
    [trip] = round_trips([execution(1, "BUY", 5, 100), execution(2, "SELL", 5, 101, realized=None)])

    assert trip.closed == 2
    assert trip.pnl is None


def test_the_closes_of_what_was_entered_before_the_journal_are_a_trade_with_its_pnl():
    before, after = round_trips(
        [
            execution(1, "SELL", 3, 100, realized=12),
            execution(1.5, "SELL", 2, 100, realized=8),
            execution(2, "BUY", 10, 100),
            execution(3, "SELL", 10, 101, realized=8),
        ]
    )

    assert (before.entry_unknown, before.incomplete, before.long, before.closed) == (True, False, True, 1.5)
    assert (before.pnl, before.exits) == (20, [(3, 100), (2, 100)])
    assert (after.entry_unknown, after.long, after.entered, after.pnl) == (False, True, 10, 8)


def test_what_does_not_add_up_is_incomplete_until_flat():
    trips = round_trips(
        [
            execution(1, "BUY", 5, 100),
            execution(3, "SELL", 15, 100, realized=20),
            execution(4, "BUY", 1, 100),
            execution(5, "SELL", 1, 101, realized=1),
        ],
        [Gap(2, 1, SHARES, 15)],
    )

    assert [(t.incomplete, t.closed, t.pnl) for t in trips] == [(True, 3, None), (False, 5, 1)]


def test_a_holding_with_no_execution_counts_what_its_closes_make():
    [trip] = round_trips([execution(3, "BUY", 5, 100, realized=30)], [Gap(2, 1, SHARES, -5)])

    assert (trip.entry_unknown, trip.incomplete, trip.long) == (True, False, False)
    assert (trip.closed, trip.pnl) == (3, 30)


def test_what_is_left_of_a_holding_partly_closed_is_the_same_trade():
    sales = [execution(1, "SELL", 5, 100, realized=20), execution(300, "SELL", 5, 101, realized=25)]

    [trip] = round_trips(sales, [Gap(130, 1, SHARES, 5)])

    assert (trip.entry_unknown, trip.closed, trip.pnl) == (True, 300, 45)


def test_an_unknown_entry_that_stops_adding_up_is_incomplete():
    [trip] = round_trips([], [Gap(2, 1, SHARES, 5), Gap(3, 1, SHARES, 0)])

    assert (trip.incomplete, trip.closed, trip.pnl) == (True, 3, None)


def test_an_unknown_entry_that_expires_is_incomplete():
    [trip] = round_trips([], [Gap(2, 1, CALL, 1)], [Expiry(9, 1, 0.0)])

    assert (trip.incomplete, trip.pnl) == (True, None)


def test_a_gap_that_adds_up_after_all_changes_nothing():
    [trip] = round_trips([execution(1, "BUY", 5, 100)], [Gap(2, 1, SHARES, 5)])

    assert not trip.incomplete


@pytest.mark.parametrize("value, pnl", [(0.0, -201.0), (3.5, 149.0)])
def test_an_option_that_expires_closes_at_what_it_was_worth(value, pnl):
    [trip] = round_trips([execution(1, "BUY", 1, 2, contract=CALL)], [], [Expiry(9, 1, value)])

    assert trip.expired
    assert (trip.closed, trip.pnl) == (9, pnl)


def test_the_cost_is_all_that_was_entered_by_the_multiplier_and_unknown_with_the_entry():
    [shares] = round_trips([execution(1, "BUY", 10, 100), execution(2, "BUY", 5, 102)])
    [option] = round_trips(
        [execution(1, "SELL", 1, 2, contract=CALL), execution(2, "SELL", 2, 2.5, contract=CALL)]
    )
    [unknown] = round_trips([execution(1, "SELL", 3, 100, realized=12)])

    assert [told(trip, None, None, False)["cost"] for trip in (shares, option, unknown)] == [1510, 700, None]
