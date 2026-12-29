"""The lines of a waiting entry (spec 75, ticket 08): its price changed and, of a
held option, its target of the underlying removed, through the API."""

import pytest
from ib_async import PriceCondition
from test_orders import account_of, wait_for
from test_underlying_stop import client  # noqa: F401
from test_underlying_stop import rows
from test_underlying_target import held, the_order, told  # noqa: F401
from test_waiting_open import client as shares_client  # noqa: F401
from test_waiting_open import place as open_shares
from test_waiting_option import BREAKOUT, CALL, PUT, refusal, place
from test_waiting_option import client as waiting_client  # noqa: F401


def entry_of(client, ib):
    """The waiting entry's trade and the id its row goes by."""
    trade = ib.my_trades[0]
    client.portal.call(ib.openOrderEvent.emit, trade)
    return trade, trade.order.permId or trade.order.orderId


def move(client, order_id, price):
    return client.put(f"/api/orders/{order_id}/price", json={"price": price})


@pytest.mark.parametrize(("drawn", "price"), [(CALL, 396.5), (BREAKOUT, 399.0), (PUT, 399.5)])
def test_an_option_s_entry_is_moved_as_a_price_of_the_underlying(waiting_client, ib, drawn, price):
    place(waiting_client, drawn)
    entry, order_id = entry_of(waiting_client, ib)
    above = entry.order.conditions[0].isMore
    child = list(ib.my_trades[1].order.conditions)

    response = move(waiting_client, order_id, price)

    assert response.status_code == 200, response.text
    [condition] = entry.order.conditions
    assert (condition.price, condition.isMore, entry.order.totalQuantity) == (price, above, 2)
    assert ib.my_trades[1].order.conditions == child


@pytest.mark.parametrize(
    ("drawn", "price", "words"),
    [
        # TSLA at 398
        (CALL, 398.0, "below the market"),
        (CALL, 399.0, "below the market"),
        (CALL, 395.5, "stop"),
        (BREAKOUT, 397.9, "above the market"),
        (BREAKOUT, 402.0, "target"),
        (PUT, 397.0, "above the market"),
        (PUT, 400.5, "stop"),
    ],
)
def test_an_option_s_entry_can_t_cross_the_market_its_stop_or_its_target(
    waiting_client, ib, drawn, price, words
):
    place(waiting_client, drawn)
    entry, order_id = entry_of(waiting_client, ib)
    before = entry.order.conditions[0].price

    assert words in refusal(move(waiting_client, order_id, price))
    assert entry.order.conditions[0].price == before


def test_the_account_says_a_waiting_option_s_entry_can_be_moved(waiting_client, ib):
    place(waiting_client, CALL)
    entry, _ = entry_of(waiting_client, ib)
    wait_for(lambda: len(account_of(waiting_client)["orders"]) == 2)

    [row] = [o for o in account_of(waiting_client)["orders"] if o["drawing_id"]]

    assert row["modifiable"] is True


@pytest.mark.parametrize(
    ("entry", "price", "words"),
    [
        # SPY at 99.90 / 100.00: a limit under it, a stop over it
        (98.0, 100.0, "below the market"),
        (101.0, 100.0, "above the market"),
    ],
)
def test_an_entry_of_shares_stays_on_its_side_of_the_market(shares_client, ib, entry, price, words):
    open_shares(shares_client, entry_price=entry)
    trade, order_id = entry_of(shares_client, ib)

    assert words in refusal(move(shares_client, order_id, price))
    assert (trade.order.lmtPrice if trade.order.orderType == "LMT" else trade.order.auxPrice) == entry


def test_an_entry_of_shares_is_moved_short_of_the_market(shares_client, ib):
    open_shares(shares_client)
    trade, order_id = entry_of(shares_client, ib)

    assert move(shares_client, order_id, 99.0).status_code == 200
    assert (trade.order.lmtPrice, trade.order.totalQuantity) == (99.0, 10)


# --- Removing the target ------------------------------------------------------------


def test_the_target_of_a_held_option_is_removed_alone(client, ib, held):
    response = client.delete("/api/orders/1?target=true")

    assert response.status_code == 200, response.text
    order = the_order(ib)
    assert told(order) == [(False, 396.0, "a")]
    assert (order.orderRef, order.totalQuantity) == ("tk:underlying-stop", 4)
    # IB changes no number of conditions in a live order: another takes its place
    assert held.isDone() and order.orderId != held.order.orderId
    client.portal.call(ib.orderStatusEvent.emit, ib.my_trades[-1])
    wait_for(lambda: list(rows(client).values()) == [{"price": 396.0, "above": False}])


def test_there_is_no_target_to_remove_twice(client, ib, held):
    again = client.delete("/api/orders/1?target=true").json()["order_id"]

    assert "no target" in refusal(client.delete(f"/api/orders/{again}?target=true"))


def test_a_waiting_entry_s_target_is_not_removed_alone(waiting_client, ib):
    place(waiting_client, CALL)
    child = ib.my_trades[1]
    client_id = child.order.permId or child.order.orderId
    waiting_client.portal.call(ib.openOrderEvent.emit, child)

    assert "cancel" in refusal(waiting_client.delete(f"/api/orders/{client_id}?target=true"))
    assert len(child.order.conditions) == 2


def test_a_partly_filled_option_s_entry_is_not_moved(waiting_client, ib):
    place(waiting_client, CALL)
    entry, order_id = entry_of(waiting_client, ib)
    entry.orderStatus.filled = 1

    assert "partly filled" in refusal(move(waiting_client, order_id, 396.5))
    assert entry.order.conditions[0].price == 396.0
