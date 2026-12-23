"""What a Managed Trail tells of itself (spec 74, ticket 08): the notices of
what matters in it, and what the companion reads of its moves."""

import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

from test_companion import BRIEFING, account, sent  # noqa: F401  (fixture)
from test_fills import make_fill
from test_trail_engine import (  # noqa: F401  (fixture)
    SPY,
    api,
    last,
    long_spy,
    place,
    settle,
    stop_of,
    trails,
    wait,
)


@contextmanager
def watching(api):
    """A page on the account; closed even when a test fails, which would hang."""
    with api.websocket_connect("/ws") as ws:
        ws.send_json({"type": "watch_account"})
        yield ws


def next_message(ws, kind, seconds: float = 3.0):
    """The next of a kind, failing rather than waiting for ever."""
    pool = ThreadPoolExecutor(1)

    def read():
        while (message := ws.receive_json())["type"] != kind:
            pass
        return message

    try:
        return pool.submit(read).result(seconds)
    finally:
        pool.shutdown(wait=False)


def next_notice(ws):
    message = next_message(ws, "trail_notice")
    return (message["event"], message["text"])


def test_pausing_and_resuming_are_told_and_a_move_is_not(api, ib, clock):
    long_spy(ib)
    with watching(api) as ws:
        place(api)
        last(api, clock, ib, "SPY", 103.0, expect=100.5)

        api.post(f"/api/trail/{SPY.conId}/pause")
        # The move and the placing told nothing before it
        assert next_notice(ws) == ("paused", "Trail on SPY paused by you. Its stop stays at 100.50")
        api.post(f"/api/trail/{SPY.conId}/resume")
        assert next_notice(ws) == ("resumed", "Trail on SPY resumed")


def test_a_stop_moved_elsewhere_says_that_is_why_it_paused(api, ib, clock):
    long_spy(ib)
    with watching(api) as ws:
        place(api)

        api.portal.call(lambda: setattr(stop_of(ib), "auxPrice", 98.0))

        assert next_notice(ws) == ("paused", "Trail on SPY paused: its stop was moved. It is at 98.00")


def test_three_changes_turned_down_say_that_is_why_it_paused(api, ib, clock):
    long_spy(ib)
    with watching(api) as ws:
        place(api)
        ib.modification_error = (201, "Order rejected")

        for price in (103.0, 104.0, 105.0):
            last(api, clock, ib, "SPY", price)
            settle()

        assert next_notice(ws) == (
            "paused",
            "Trail on SPY paused: IB turned down 3 changes. Its stop stays at 99.00",
        )


def test_a_waiting_trail_says_when_it_starts(api, ib, clock):
    long_spy(ib)
    with watching(api) as ws:
        place(api, value=1.0, start_price=103.0)

        last(api, clock, ib, "SPY", 103.5, expect=102.5)

        assert next_notice(ws) == ("started", "Trail on SPY started: the price reached 103.00")


def test_losing_the_price_and_having_it_again_are_told(serve, ports, ib, clock):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        with watching(api) as ws:
            place(api)
            last(api, clock, ib, "SPY", 101.5)
            holdings = dict(ib.holdings)

            def drop():
                ports.stop(port)
                ib.drop()
                ib.accounts = []
                ib.holdings.clear()

            api.portal.call(drop)
            assert next_notice(ws) == ("lost", "Trail on SPY: price lost. Its stop stays at 99.00")
            ib.accounts = ["DU815011"]
            ib.holdings.update(holdings)
            ports.listen(port)
            api.post("/api/ib/reconnect")
            wait(lambda: "SPY" in ib.market_data)
            last(api, clock, ib, "SPY", 104.0, expect=101.5)

            assert next_notice(ws) == ("resumed", "Trail on SPY: following the price again")


def test_the_fill_of_a_trailed_stop_is_told_once_as_the_trails(api, ib, clock):
    long_spy(ib)
    with watching(api) as ws:
        place(api)
        last(api, clock, ib, "SPY", 103.0, expect=100.5)
        (trade,) = [t for t in ib.openTrades() if t.order.orderType == "STP"]

        def fill():
            trade.orderStatus.status = "Filled"
            ib.set_holding(SPY, 0)
            ib.execDetailsEvent.emit(trade, make_fill(SPY, side="SLD", shares=10, price=100.5))

        api.portal.call(fill)

        assert next_message(ws, "order_filled")["trailing"] is True


def test_a_fill_of_a_stop_whose_trail_was_ended_is_not_the_trails(api, ib):
    long_spy(ib)
    with watching(api) as ws:
        place(api)
        api.delete(f"/api/trail/{SPY.conId}")
        (trade,) = [t for t in ib.openTrades() if t.order.orderType == "STP"]

        api.portal.call(ib.execDetailsEvent.emit, trade, make_fill(SPY, side="SLD"))

        assert "trailing" not in next_message(ws, "order_filled")


# --- The companion ------------------------------------------------------------


def user_stop(api):
    return trails(api)[0]["user_stop"]


def test_only_the_users_own_stop_is_said_to_be_theirs(api, ib, clock):
    long_spy(ib)
    place(api)
    assert user_stop(api) == 99.0

    last(api, clock, ib, "SPY", 103.0, expect=100.5)
    assert user_stop(api) == 99.0  # the trail's move

    api.put(f"/api/trail/{SPY.conId}", json={"quantity": 10, "stop": 98.0})
    assert user_stop(api) == 98.0

    api.portal.call(lambda: setattr(stop_of(ib), "auxPrice", 97.0))  # moved in TWS
    wait(lambda: trails(api)[0]["state"] == "paused")
    assert user_stop(api) == 97.0


def test_the_briefing_says_the_stop_is_trailing_and_how(account, ib):  # noqa: F811
    from test_companion import FakeEngine

    long_spy(ib)
    engine = FakeEngine()
    client = account(engine)
    place(client, value=1.0, start_price=103.0)
    client.portal.call(lambda: setattr(ib, "open_orders", list(ib.openTrades())))
    wait(lambda: client.get("/api/account").json()["orders"])

    client.post("/api/companion/analyze", json=BRIEFING)

    [held] = sent(engine)["holdings"]
    assert held["stops"] == [
        {
            "price": 99.0,
            "quantity": 10,
            "trailing": True,
            "trail": {
                "behind": "$1.00",
                "follows": "the share price",
                "moves": "with the live price",
                "state": "waiting to start once the price reaches 103.00",
            },
        }
    ]
    assert "moved by the app" in engine.calls[-1][0]
