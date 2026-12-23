"""Managed Trails (spec 74, ADR 0034), through the API: the stop the backend
places and moves behind the live price."""

import time

import pytest
from ib_async import Option, Order, Stock
from test_protect import leg, live, new_orders

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option(
    "SPY", "20261106", 650, "C", "SMART", "100", "USD",
    conId=800650, localSymbol="SPY 261106C650",
)  # fmt: skip
PUT = Option(
    "SPY", "20261106", 640, "P", "SMART", "100", "USD",
    conId=800640, localSymbol="SPY 261106P640",
)  # fmt: skip


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


def wait(condition, seconds: float = 3.0):
    """The app runs on the client's own loop, in another thread."""
    end = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < end, "timed out"
        time.sleep(0.01)


def settle():
    """Time for the engine to look again, for what must not happen."""
    time.sleep(0.6)


def long_spy(ib, last=101.5):
    ib.set_holding(SPY, 10, market_price=last, average_cost=100.0)


def place(api, contract=SPY, price=99.0, quantity=10, mode="$", value=None, **more):
    source = "premium" if contract.secType == "OPT" else "share"
    body = {
        "quantity": quantity, "source": source, "price": price, "mode": mode,
        "value": value, **more,
    }  # fmt: skip
    return api.post(f"/api/trail/{contract.conId}", json=body)


def trails(api):
    return api.get("/api/trails").json()["trails"]


def stop_of(ib):
    (stop,) = live(ib, "STP")
    return stop.order


def last(api, clock, ib, key, price, expect=None):
    """A price a second after the last change; with `expect`, wait for the
    stop to get there."""
    wait(lambda: key in ib.market_data)
    clock.advance(1)
    api.portal.call(lambda: ib.tick(key, last=price))
    if expect is not None:
        wait(lambda: stop_of(ib).auxPrice == expect)


# --- Placing and moving -------------------------------------------------------


def test_the_click_places_a_stop_and_sets_the_distance(api, ib):
    long_spy(ib)

    response = place(api)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["price"], body["distance"], body["action"]) == (99.0, 2.5, "create")
    assert body["notice"].startswith("Trailing from 99.00, 2.50 behind")
    (stop,) = new_orders(ib, "STP")
    assert (stop.action, stop.totalQuantity, stop.auxPrice, stop.tif) == ("SELL", 10, 99.0, "GTC")
    (trail,) = trails(api)
    assert trail["con_id"] == SPY.conId
    assert (trail["mode"], trail["value"], trail["source"], trail["below"]) == ("$", 2.5, "share", True)
    assert (trail["state"], trail["stop"], trail["quantity"], trail["distance"]) == ("trailing", 99.0, 10, 2.5)
    assert [p for _, p in trail["path"]] == [99.0]


def test_the_stop_follows_the_price_up_and_never_down(api, ib, clock):
    long_spy(ib)
    place(api)

    last(api, clock, ib, "SPY", 103.0, expect=100.5)
    last(api, clock, ib, "SPY", 101.0)
    settle()

    assert stop_of(ib).auxPrice == 100.5
    assert [p for _, p in trails(api)[0]["path"]] == [99.0, 100.5]


def test_a_typed_value_rules_and_the_click_only_sets_the_first_stop(api, ib, clock):
    long_spy(ib)

    assert place(api, value=1.0).json()["distance"] == 1.0
    assert stop_of(ib).auxPrice == 99.0
    last(api, clock, ib, "SPY", 101.6, expect=100.6)


def test_a_percent_trail_follows_by_percent(api, ib, clock):
    long_spy(ib, last=100.0)
    place(api, price=98.0, mode="%")

    assert trails(api)[0]["value"] == 2.0
    last(api, clock, ib, "SPY", 110.0, expect=107.8)


def test_a_short_trails_over_the_price_and_only_down(api, ib, clock):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)
    place(api, price=101.0, quantity=-10)
    assert trails(api)[0]["below"] is False

    last(api, clock, ib, "SPY", 97.0, expect=99.0)
    last(api, clock, ib, "SPY", 98.0)
    settle()

    assert stop_of(ib).auxPrice == 99.0


@pytest.mark.parametrize("contract", [CALL, PUT])
def test_an_option_trails_on_its_premium(api, ib, clock, contract):
    ib.set_holding(contract, 2, market_price=5.0, average_cost=400.0)

    response = place(api, contract, price=4.0, quantity=2)

    assert response.status_code == 200, response.text
    assert trails(api)[0]["source"] == "premium"
    last(api, clock, ib, contract.localSymbol, 6.0, expect=5.0)


def test_at_most_one_change_a_second(api, ib, clock):
    long_spy(ib)
    place(api)
    last(api, clock, ib, "SPY", 103.0, expect=100.5)

    api.portal.call(lambda: ib.tick("SPY", last=104.0))
    settle()
    assert stop_of(ib).auxPrice == 100.5

    clock.advance(1)
    wait(lambda: stop_of(ib).auxPrice == 101.5)


def test_less_than_a_tick_sends_nothing(api, ib, clock):
    long_spy(ib)
    place(api)
    sent = len(ib.placed)

    last(api, clock, ib, "SPY", 101.504)
    settle()

    assert len(ib.placed) == sent


def test_an_options_premium_does_not_move_outside_regular_hours(api, ib, clock):
    ib.set_holding(CALL, 2, market_price=5.0, average_cost=400.0)
    place(api, CALL, price=4.0, quantity=2)
    clock.advance(3 * 3600)  # 17:00 in New York

    last(api, clock, ib, CALL.localSymbol, 8.0)
    settle()

    assert stop_of(ib).auxPrice == 4.0


@pytest.mark.parametrize(
    "price, value, error",
    [
        (102.0, None, "below the market"),
        (99.0, -1.0, "above zero"),
    ],
)
def test_a_trail_that_cant_be_placed_says_why_and_sends_nothing(api, ib, price, value, error):
    long_spy(ib)

    response = place(api, price=price, value=value)

    assert response.status_code == 409
    assert error in response.json()["error"]
    assert ib.placed == []
    assert trails(api) == []


def test_the_preview_sends_nothing(api, ib):
    long_spy(ib)

    body = api.get(
        f"/api/trail/{SPY.conId}", params={"source": "share", "price": 99.004, "mode": "$"}
    ).json()

    assert (body["eligible"], body["price"], body["action"]) == (True, 99.0, "create")
    assert (body["value"], body["distance"], body["last"]) == (2.5, 2.5, 101.5)
    assert ib.placed == []


# --- The take profit, and the holding rather than the order id -----------------


def the_target(ib):
    (target,) = live(ib, "LMT")
    return target.order


def test_the_take_profit_beside_it_is_kept_and_born_in_one_group(api, ib, clock):
    long_spy(ib)
    leg(ib, SPY, "LMT", 10, price=110.0, oca="")

    assert place(api).status_code == 200

    assert stop_of(ib).ocaGroup and stop_of(ib).ocaGroup == the_target(ib).ocaGroup
    last(api, clock, ib, "SPY", 103.0, expect=100.5)
    assert the_target(ib).lmtPrice == 110.0


def test_a_take_profit_added_sends_the_stop_again_and_the_trail_follows_it(api, ib, clock):
    long_spy(ib)
    place(api)
    first = stop_of(ib).orderId

    response = api.post(
        f"/api/protect/{SPY.conId}",
        json={"kind": "take_profit", "price": 110.0, "quantity": 10},
    )

    assert response.status_code == 200, response.text
    assert stop_of(ib).orderId != first
    last(api, clock, ib, "SPY", 103.0, expect=100.5)
    assert trails(api)[0]["state"] == "trailing"


def test_it_waits_while_another_action_runs_on_the_holding(api, ib, clock):
    long_spy(ib)
    place(api)
    wait(lambda: "SPY" in ib.market_data)

    # Held as an action does, between a cancel and a send
    closer = api.app.state.closer
    holding = closer.working(SPY.conId)
    api.portal.call(holding.__aenter__)
    last(api, clock, ib, "SPY", 103.0)
    settle()
    assert stop_of(ib).auxPrice == 99.0

    api.portal.call(holding.__aexit__, None, None, None)
    wait(lambda: stop_of(ib).auxPrice == 100.5)


# --- Stops moved elsewhere, rejected changes -----------------------------------


def moved_in_tws(api, ib, price):
    (trade,) = live(ib, "STP")

    def move():
        trade.order.auxPrice = price
        ib.openOrderEvent.emit(trade)

    api.portal.call(move)


def test_a_stop_moved_elsewhere_pauses_the_trail_until_resumed(api, ib, clock):
    long_spy(ib)
    place(api)

    moved_in_tws(api, ib, 97.0)
    wait(lambda: trails(api)[0]["state"] == "paused")
    last(api, clock, ib, "SPY", 105.0)
    settle()

    (trail,) = trails(api)
    assert (trail["pause_reason"], trail["stop"], stop_of(ib).auxPrice) == ("moved", 97.0, 97.0)
    assert api.post(f"/api/trail/{SPY.conId}/resume").status_code == 200
    last(api, clock, ib, "SPY", 105.0, expect=102.5)


def test_three_changes_turned_down_in_a_row_pause_it_the_stop_staying_put(api, ib, clock):
    long_spy(ib)
    place(api)
    ib.modification_error = (201, "Order rejected")

    last(api, clock, ib, "SPY", 103.0)
    for _ in range(2):
        settle()
        assert trails(api)[0]["state"] == "trailing"
        clock.advance(1)
    wait(lambda: trails(api)[0]["state"] == "paused")

    (trail,) = trails(api)
    assert (trail["pause_reason"], trail["stop"], stop_of(ib).auxPrice) == ("rejected", 99.0, 99.0)


def test_a_change_taken_after_one_turned_down_starts_the_count_again(api, ib, clock):
    long_spy(ib)
    place(api)
    for price in (103.0, 104.0):
        ib.modification_error = (201, "Order rejected")
        sent = len(ib.placed)
        last(api, clock, ib, "SPY", price)
        wait(lambda: len(ib.placed) > sent)
        settle()
        ib.modification_error = None
        clock.advance(1)
        wait(lambda: stop_of(ib).auxPrice == price - 2.5)

    assert trails(api)[0]["state"] == "trailing"


# --- Restart and reconnection --------------------------------------------------


def test_a_restart_resumes_it_from_the_price_then(serve, ports, ib, clock):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        place(api)
        last(api, clock, ib, "SPY", 103.0, expect=100.5)
    ib.market_data.clear()
    ib.lines_at_ib.clear()
    ib._tickers.clear()

    with serve(port) as api:
        wait(lambda: "SPY" in ib.market_data)
        (trail,) = trails(api)
        assert (trail["state"], trail["stop"], trail["lost"]) == ("trailing", 100.5, True)
        assert [p for _, p in trail["path"]] == [99.0, 100.5]
        last(api, clock, ib, "SPY", 104.0, expect=101.5)


def test_a_waiting_trail_is_still_waiting_after_a_restart(serve, ports, ib, clock):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        place(api, start_price=105.0)
    ib.market_data.clear()
    ib.lines_at_ib.clear()
    ib._tickers.clear()

    with serve(port) as api:
        (trail,) = trails(api)
        assert (trail["state"], trail["start_price"]) == ("waiting", 105.0)
        last(api, clock, ib, "SPY", 106.0, expect=103.5)


def test_a_stop_moved_while_the_app_was_closed_pauses_it(serve, ports, ib, clock):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        place(api)
    stop_of(ib).auxPrice = 95.0

    with serve(port) as api:
        wait(lambda: trails(api)[0]["state"] == "paused")
        assert trails(api)[0]["stop"] == 95.0


def test_with_ib_gone_it_stops_following_and_resumes_by_itself(serve, ports, ib, clock):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        place(api)
        last(api, clock, ib, "SPY", 103.0, expect=100.5)
        # ib_async forgets the account and the holdings with the connection
        holdings = dict(ib.holdings)

        def drop():
            ports.stop(port)  # TWS stays away
            ib.drop()
            ib.accounts = []
            ib.holdings.clear()

        api.portal.call(drop)
        settle()
        (trail,) = trails(api)
        assert (trail["lost"], trail["stop"], trail["quantity"]) == (True, 100.5, 10)
        ib.accounts = ["DU815011"]
        ib.holdings.update(holdings)
        ports.listen(port)
        api.post("/api/ib/reconnect")

        wait(lambda: "SPY" in ib.market_data)
        last(api, clock, ib, "SPY", 104.0, expect=101.5)
        assert (trails(api)[0]["state"], trails(api)[0]["lost"]) == ("trailing", False)


def test_another_accounts_trail_is_neither_touched_nor_shown(serve, ports, ib, clock):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    long_spy(ib)
    with serve(port) as api:
        place(api)
    orders, holdings = list(ib.my_trades), dict(ib.holdings)
    ib.accounts = ["U1234567"]
    ib.my_trades.clear()
    ib.holdings.clear()

    with serve(port) as api:
        settle()
        assert trails(api) == []
    ib.accounts = ["DU815011"]
    ib.my_trades.extend(orders)
    ib.holdings.update(holdings)

    with serve(port) as api:
        settle()
        assert [t["stop"] for t in trails(api)] == [99.0]


# --- When it ends --------------------------------------------------------------


def close_holding(api, ib):
    api.portal.call(ib.set_holding, SPY, 0)


def fill_stop(api, ib):
    (trade,) = live(ib, "STP")

    def fill():
        trade.orderStatus.status = "Filled"
        ib.orderStatusEvent.emit(trade)

    api.portal.call(fill)


def cancel_stop(api, ib):
    api.delete(f"/api/orders/{stop_of(ib).orderId}")


def replace_with(kind, price):
    def replace(api, ib):
        response = api.post(
            f"/api/protect/{SPY.conId}", json={"kind": kind, "price": price, "quantity": 10}
        )
        assert response.status_code == 200, response.text

    return replace


def break_even_stop(api, ib):
    response = api.post(f"/api/break-even-stop/{SPY.conId}", json={"quantity": 10})
    assert response.status_code == 200, response.text


def break_even_trail(api, ib):
    response = api.post(f"/api/break-even-trail/{SPY.conId}", json={"quantity": 10})
    assert response.status_code == 200, response.text


def close_it(api, ib):
    api.post(f"/api/close/{SPY.conId}", json={"quantity": 10, "half": False})


def put_bracket(api, ib):
    response = api.post(
        f"/api/bracket/{SPY.conId}", json={"stop": 98.0, "take_profit": 110.0, "quantity": 10}
    )
    assert response.status_code == 200, response.text


@pytest.mark.parametrize(
    "ending",
    [
        close_holding,
        fill_stop,
        cancel_stop,
        replace_with("stop", 98.0),
        replace_with("trail", 98.0),
        break_even_stop,
        break_even_trail,
        close_it,
        put_bracket,
    ],
)
def test_it_ends_when_its_stop_or_its_holding_does(api, ib, ending):
    long_spy(ib)
    place(api)

    ending(api, ib)

    wait(lambda: trails(api) == [])
    wait(lambda: "SPY" not in ib.market_data)


# --- Edit, pause, resume, end ---------------------------------------------------


def edit(api, **body):
    return api.put(f"/api/trail/{SPY.conId}", json={"quantity": 10, **body})


def test_a_paused_trail_does_not_move_until_resumed(api, ib, clock):
    long_spy(ib)
    place(api)

    assert api.post(f"/api/trail/{SPY.conId}/pause").status_code == 200
    last(api, clock, ib, "SPY", 105.0)
    settle()
    assert stop_of(ib).auxPrice == 99.0
    assert (trails(api)[0]["state"], trails(api)[0]["pause_reason"]) == ("paused", "user")

    api.post(f"/api/trail/{SPY.conId}/resume")
    last(api, clock, ib, "SPY", 105.0, expect=102.5)


def test_an_edit_changes_how_far_behind_it_trails(api, ib, clock):
    long_spy(ib)
    place(api)
    last(api, clock, ib, "SPY", 101.5)

    assert edit(api, value=1.0).status_code == 200

    wait(lambda: stop_of(ib).auxPrice == 100.5)
    assert edit(api, mode="%").status_code == 409  # a new mode needs its value
    assert edit(api, mode="%", value=10).status_code == 200
    settle()
    assert stop_of(ib).auxPrice == 100.5  # a wider one never takes the stop back


def test_a_stop_dragged_away_from_the_market_changes_the_distance(api, ib):
    long_spy(ib)
    place(api)

    assert edit(api, stop=96.5).status_code == 200

    assert stop_of(ib).auxPrice == 96.5
    assert (trails(api)[0]["value"], trails(api)[0]["state"]) == (5.0, "trailing")
    assert edit(api, stop=102.0).status_code == 409
    assert stop_of(ib).auxPrice == 96.5


def test_a_stop_in_profit_is_moved_as_any_orders_line_is(api, ib, clock):
    long_spy(ib)
    place(api)
    last(api, clock, ib, "SPY", 110.0, expect=107.5)
    api.portal.call(ib.set_holding, SPY, 10, 110.0, 100.0)

    # A plain stop may not be dragged past what the holding cost
    response = api.put(f"/api/orders/{stop_of(ib).orderId}/price", json={"price": 105.0})

    assert response.status_code == 200, response.text
    assert stop_of(ib).auxPrice == 105.0
    assert (trails(api)[0]["value"], trails(api)[0]["state"]) == (5.0, "trailing")


def test_ending_a_trail_leaves_its_stop(api, ib, clock):
    long_spy(ib)
    place(api)

    assert api.delete(f"/api/trail/{SPY.conId}").status_code == 204

    assert trails(api) == []
    assert stop_of(ib).auxPrice == 99.0
    assert api.post(f"/api/trail/{SPY.conId}/pause").status_code == 409


# --- The page -----------------------------------------------------------------


def test_the_trails_reach_the_page_through_the_websocket(api, ib, clock):
    long_spy(ib)

    def next_trails(ws):
        while True:
            message = ws.receive_json()
            if message["type"] == "trails":
                return message["trails"]

    with api.websocket_connect("/ws") as ws:
        ws.send_json({"type": "watch_account"})
        assert next_trails(ws) == []
        place(api)
        (trail,) = next_trails(ws)
        assert trail["stop"] == 99.0
        last(api, clock, ib, "SPY", 103.0, expect=100.5)
        while trail["stop"] != 100.5:
            (trail,) = next_trails(ws)


# --- Several stops, late answers, toasts ----------------------------------------


def stop_prices(ib):
    return sorted(t.order.auxPrice for t in live(ib, "STP"))


def test_two_stops_move_together_and_resume_brings_them_back_together(api, ib, clock):
    long_spy(ib)
    leg(ib, SPY, "STP", 6, price=95.0, perm_id=1, oca="a")
    leg(ib, SPY, "STP", 4, price=94.0, perm_id=2, oca="b")
    place(api)
    assert (stop_prices(ib), trails(api)[0]["quantity"]) == ([99.0, 99.0], 10)

    def move():
        trade = live(ib, "STP")[0]
        trade.order.auxPrice = 97.0
        ib.openOrderEvent.emit(trade)

    api.portal.call(move)
    wait(lambda: trails(api)[0]["state"] == "paused")
    settle()
    path = trails(api)[0]["path"]
    settle()
    assert trails(api)[0]["path"] == path  # it settles on one price

    api.post(f"/api/trail/{SPY.conId}/resume")

    assert stop_prices(ib) == [99.0, 99.0]
    assert trails(api)[0]["state"] == "trailing"


def test_a_change_ib_takes_late_is_the_apps_own(api, ib, clock):
    long_spy(ib)
    place(api)
    ib.ignores_modifications = True
    last(api, clock, ib, "SPY", 103.0)
    wait(lambda: len(ib.placed) >= 2)
    api.portal.call(lambda: ib.tick("SPY", last=101.5))  # nothing to try again
    wait(lambda: len(ib.placed) >= 3)  # not confirmed: put back

    moved_in_tws(api, ib, 100.5)

    settle()
    assert (trails(api)[0]["state"], trails(api)[0]["stop"]) == ("trailing", 100.5)


def test_only_the_change_that_pauses_it_is_told_as_a_rejection(api, ib, clock):
    long_spy(ib)
    place(api)
    told = []
    with api.websocket_connect("/ws") as ws:
        ws.send_json({"type": "watch_account"})
        ib.modification_error = (201, "Order rejected")
        last(api, clock, ib, "SPY", 103.0)
        for _ in range(2):
            settle()
            clock.advance(1)
        wait(lambda: trails(api)[0]["state"] == "paused")
        api.portal.call(ib.errorEvent.emit, -1, 1100, "sentinel", None)
        api.portal.call(ib.set_daily_pnl, 12.0)
        while True:
            message = ws.receive_json()
            if message["type"] == "order_rejected":
                told.append(message)
            if message["type"] == "account" and message["daily_pnl"] == 12.0:
                break
    # The change's and its putting back, as for a dragged line
    assert len(told) == 2


# --- Starting at a price (ticket 03) ------------------------------------------


def test_it_waits_for_the_start_price_and_once_started_never_goes_back(api, ib, clock):
    long_spy(ib)

    response = place(api, start_price=105.0)

    assert response.status_code == 200, response.text
    assert response.json()["notice"] == (
        "Stop at 99.00; trails 2.50 behind once the price reaches 105.00"
    )
    (trail,) = trails(api)
    assert (trail["state"], trail["start_price"], trail["value"]) == ("waiting", 105.0, 2.5)
    last(api, clock, ib, "SPY", 104.99)
    settle()
    assert stop_of(ib).auxPrice == 99.0

    last(api, clock, ib, "SPY", 105.0, expect=102.5)
    (trail,) = trails(api)
    assert (trail["state"], trail["start_price"]) == ("trailing", None)

    # Back under the start price: it stays started
    last(api, clock, ib, "SPY", 103.0)
    last(api, clock, ib, "SPY", 106.0, expect=103.5)


def test_a_short_starts_under_the_market(api, ib, clock):
    ib.set_holding(SPY, -10, market_price=99.0, average_cost=100.0)
    place(api, price=101.0, quantity=-10, start_price=95.0)

    last(api, clock, ib, "SPY", 96.0)
    settle()
    assert stop_of(ib).auxPrice == 101.0

    last(api, clock, ib, "SPY", 95.0, expect=97.0)


@pytest.mark.parametrize("start", [101.5, 100.0, -1.0])
def test_a_start_price_off_the_profit_side_is_refused_and_nothing_sent(api, ib, start):
    long_spy(ib)

    response = place(api, start_price=start)

    assert response.status_code == 409
    assert response.json()["error"] == "The trail's start must be above the market (101.50)"
    assert new_orders(ib, "STP") == []
    preview = api.get(
        f"/api/trail/{SPY.conId}", params={"price": 99.0, "mode": "$", "start_price": start}
    ).json()
    assert (preview["eligible"], preview["reason"]) == (False, response.json()["error"])


def test_the_start_price_is_moved_while_waiting_only_on_the_profit_side(api, ib, clock):
    long_spy(ib)
    place(api, start_price=105.0)

    assert edit(api, start_price=101.0).status_code == 409
    assert edit(api, start_price=103.0).status_code == 200
    assert trails(api)[0]["start_price"] == 103.0

    last(api, clock, ib, "SPY", 103.0, expect=100.5)
    refused = edit(api, start_price=110.0)
    assert refused.json()["error"] == "The trail has already started"
    # Saying "now" of a started one changes nothing
    assert edit(api, start_price=None).status_code == 200


def test_starting_now_drops_the_wait_and_an_edit_without_it_keeps_it(api, ib, clock):
    long_spy(ib)
    place(api, start_price=105.0)
    last(api, clock, ib, "SPY", 101.5)

    edit(api, mode="$", value=1.0)
    assert trails(api)[0]["state"] == "waiting"
    edit(api, start_price=None)

    wait(lambda: stop_of(ib).auxPrice == 100.5)
    assert (trails(api)[0]["state"], trails(api)[0]["start_price"]) == ("trailing", None)


def test_paused_while_waiting_it_does_not_start_and_resumes_waiting(api, ib, clock):
    long_spy(ib)
    place(api, start_price=105.0)

    api.post(f"/api/trail/{SPY.conId}/pause")
    last(api, clock, ib, "SPY", 106.0)
    settle()
    assert (trails(api)[0]["state"], stop_of(ib).auxPrice) == ("paused", 99.0)
    last(api, clock, ib, "SPY", 101.0)
    api.post(f"/api/trail/{SPY.conId}/resume")

    assert trails(api)[0]["state"] == "waiting"


def test_an_option_does_not_start_outside_regular_hours(api, ib, clock):
    ib.set_holding(CALL, 2, market_price=5.0, average_cost=400.0)
    assert place(api, CALL, price=4.0, quantity=2, start_price=6.0).status_code == 200
    wait(lambda: CALL.localSymbol in ib.market_data)

    clock.advance(3 * 3600)  # 17:00 in New York
    api.portal.call(lambda: ib.tick(CALL.localSymbol, last=7.0))
    settle()

    assert trails(api)[0]["state"] == "waiting"


def test_a_percent_trail_dragged_changes_its_percent_and_the_wrong_side_is_refused(api, ib):
    long_spy(ib, last=100.0)
    place(api, price=98.0, mode="%")
    assert edit(api, stop=95.0).json()["value"] == 5.0
    assert edit(api, stop=100.5).json()["error"] == "A stop must be below the market (100.00)"
    assert stop_of(ib).auxPrice == 95.0
