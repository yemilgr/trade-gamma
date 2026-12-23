"""A futures holding managed on its own tick (spec 72, ticket 02), through the API."""

import time
from datetime import datetime

import pytest
from conftest import make_fill, make_trade
from ib_async import Order, Stock

from src.closing import Closer
from src.contracts import Contracts
from src.futures import closed_until
from src.models import ET
from src.refused import Refused

MICROS = {
    # root: tick, multiplier
    "MNQ": (0.25, "2"),
    "M2K": (0.1, "5"),
    "MYM": (1.0, "0.5"),
}


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    for root, (tick, multiplier) in MICROS.items():
        ib.add_future(root, tick=tick, multiplier=multiplier)
    with serve(ports.listen()) as client:
        yield client


def hold(ib, root="MNQ", quantity=2, average=25000.0, last=25100.0, month=0):
    """Contracts held as IB's portfolio says: its average cost counts the multiplier."""
    contract = ib.future_month(root, month)
    ib.set_holding(
        contract, quantity, market_price=last,
        average_cost=average * float(contract.multiplier),
    )  # fmt: skip
    return contract


def leg(ib, contract, kind, price, quantity=2, action="SELL", perm_id=1, oca="a", **fields):
    order = Order(
        action=action, totalQuantity=quantity, orderType=kind, permId=perm_id, ocaGroup=oca,
        tif="GTC", outsideRth=False,
        lmtPrice=price if kind == "LMT" else 0.0,
        auxPrice=price if kind in ("STP", "TRAIL") else 0.0,
    )  # fmt: skip
    for field, value in fields.items():
        setattr(order, field, value)
    return ib.rest(contract, order)


def act(api, path, contract, **body):
    return api.post(f"/api/{path}/{contract.conId}", json=body)


# --- BE Stop and BE Trail ---------------------------------------------------------


@pytest.mark.parametrize(
    "root, quantity, average, last, stop",
    [
        ("MNQ", 2, 25000.31, 25100.0, 25000.5),
        ("MNQ", -2, 25000.31, 24900.0, 25000.25),
        ("M2K", 2, 2400.01, 2410.0, 2400.1),
        ("M2K", -2, 2400.09, 2390.0, 2400.0),
        ("MYM", 2, 48000.2, 48100.0, 48001.0),
    ],
)
def test_be_stop_goes_on_the_products_tick_towards_the_profit(
    api, ib, root, quantity, average, last, stop
):
    held = hold(ib, root, quantity, average, last)

    response = act(api, "break-even-stop", held, quantity=quantity)

    assert response.status_code == 200, response.json()
    assert response.json()["break_even"] == stop
    ((contract, order),) = ib.placed
    assert (order.orderType, order.auxPrice) == ("STP", stop)
    # It works all of the future's session, and goes to its own exchange
    assert order.outsideRth is True
    assert contract.exchange == "CME"


def test_be_stop_moves_the_stop_a_holding_has_to_the_tick(api, ib):
    held = hold(ib, average=25000.31)
    stop = leg(ib, held, "STP", 24900.0)

    response = act(api, "break-even-stop", held, quantity=2)

    assert response.json()["action"] == "move"
    assert stop.order.auxPrice == 25000.5
    # As it was placed in TWS it only worked in IB's regular hours
    assert ib.placed[0][1].outsideRth is True


def test_be_trail_trails_on_the_tick_through_the_whole_session(api, ib):
    held = hold(ib, average=25000.31, last=25100.1)

    response = act(api, "break-even-trail", held, quantity=2)

    assert response.status_code == 200, response.json()
    ((_, order),) = ib.placed
    assert (order.orderType, order.trailStopPrice, order.auxPrice) == ("TRAIL", 25000.5, 99.5)
    assert order.outsideRth is True


# --- Protective orders, a Bracket and changes of a live order ----------------------


@pytest.mark.parametrize(
    "kind, price, sent",
    [("stop", 24960.13, 24960.25), ("take_profit", 25200.1, 25200.0), ("trail", 24999.9, 25000.0)],
)
def test_a_protective_order_goes_on_the_tick_in_a_form_the_future_keeps(api, ib, kind, price, sent):
    held = hold(ib)

    response = act(api, "protect", held, kind=kind, price=price, quantity=2)

    assert response.status_code == 200, response.json()
    assert response.json()["price"] == sent
    ((_, order),) = ib.placed
    assert order.orderType == {"stop": "STP", "take_profit": "LMT", "trail": "TRAIL"}[kind]
    # A limit goes without the mark: IB ignores it there and warns of it (2109)
    assert order.outsideRth is (kind != "take_profit")


def test_at_night_a_futures_stop_is_a_plain_stop_not_a_stop_limit(api, ib, clock):
    clock.at = datetime(2026, 10, 22, 20, 0, tzinfo=ET)
    held = hold(ib)

    response = act(api, "protect", held, kind="stop", price=24960, quantity=2)

    ((_, order),) = ib.placed
    assert (order.orderType, order.outsideRth) == ("STP", True)
    assert response.json()["notice"] == "Stop at 24,960.00"


def test_a_bracket_goes_on_the_tick(api, ib):
    held = hold(ib)

    response = act(api, "bracket", held, stop=24960.13, take_profit=25200.1, quantity=2)

    assert response.status_code == 200, response.json()
    stop, target = [o for _, o in ib.placed]
    assert (stop.orderType, stop.auxPrice) == ("STP", 24960.25)
    assert (target.orderType, target.lmtPrice) == ("LMT", 25200.0)
    assert [o.outsideRth for _, o in ib.placed] == [True, False]


def test_the_bracket_preview_gives_the_products_tick(api, ib):
    held = hold(ib)

    told = api.get(f"/api/bracket/{held.conId}").json()

    assert (told["tick"], told["average"], told["last"]) == (0.25, 25000.0, 25100.0)


def test_a_take_profit_sent_again_beside_a_new_stop_works_at_night_too(api, ib):
    held = hold(ib)
    leg(ib, held, "LMT", 25200.0)

    act(api, "protect", held, kind="stop", price=24960, quantity=2)

    assert [(o.orderType, o.outsideRth) for _, o in ib.placed] == [("STP", True), ("LMT", False)]


def test_a_price_dragged_lands_on_the_tick(api, ib):
    held = hold(ib)
    stop = leg(ib, held, "STP", 24900.0, perm_id=7)

    response = api.put("/api/orders/7/price", json={"price": 24950.13})

    assert response.json()["price"] == 24950.25
    assert (stop.order.auxPrice, ib.placed[0][1].outsideRth) == (24950.25, True)


def test_a_wrong_side_is_told_in_the_ticks_decimals(api, ib):
    held = hold(ib)

    response = act(api, "protect", held, kind="stop", price=25100.13, quantity=2)

    assert response.status_code == 409
    assert response.json()["error"] == "A stop must be below the market (25,100.00)"


# --- Which month, which product ----------------------------------------------------


def test_a_month_that_is_not_the_front_one_is_managed_the_same(api, ib):
    held = hold(ib, month=1, average=25200.31, last=25300.0)

    response = act(api, "break-even-stop", held, quantity=2)

    assert response.json()["break_even"] == 25200.5
    assert ib.placed[0][0].conId == held.conId


def test_a_product_that_is_not_an_indexs_keeps_its_finer_tick(api, ib):
    ib.add_future("ZN", exchange="CBOT", tick=0.015625, multiplier="1000")
    held = hold(ib, "ZN", average=110.02, last=110.5)

    response = act(api, "break-even-stop", held, quantity=2)

    # 110 and 2/64, the first tick over 110.02
    assert response.json()["break_even"] == 110.03125
    assert response.json()["notice"].startswith("Stop at 110.031250")
    assert ib.placed[0][0].exchange == "CBOT"


@pytest.mark.parametrize(
    "path, body",
    [
        ("break-even-stop", {}),
        ("break-even-trail", {}),
        ("protect", {"kind": "stop", "price": 24960}),
        ("bracket", {"stop": 24960}),
        ("close", {}),
    ],
)
def test_nothing_is_sent_while_ib_does_not_give_the_tick(
    api, ib, quick_answers, path, body
):
    held = hold(ib)
    ib.unanswered_con_ids.add(held.conId)

    response = act(api, path, held, quantity=2, **body)

    assert response.status_code == 409
    assert response.json()["error"] == "IB did not give the tick of MNQZ6; nothing was sent"
    assert ib.placed == [] and ib.cancelled == []


# --- Close ------------------------------------------------------------------------


@pytest.mark.parametrize("hour", [3, 11, 16, 20])
def test_a_close_is_at_market_at_any_hour_the_future_trades(api, ib, clock, hour):
    clock.at = datetime(2026, 10, 22, hour, 30, tzinfo=ET)
    held = hold(ib)
    stop = leg(ib, held, "STP", 24900.0)

    response = act(api, "close", held, quantity=2)

    assert response.status_code == 200, response.json()
    assert response.json().get("notice") is None
    ((contract, order),) = ib.placed
    assert (order.orderType, order.action, order.totalQuantity) == ("MKT", "SELL", 2)
    # IB ignores the mark on a market order and warns of it (2109), so it has none
    assert (order.tif, order.outsideRth, contract.exchange) == ("DAY", False, "CME")
    assert stop.isDone()


@pytest.mark.parametrize(
    "at, opens",
    [
        (datetime(2026, 10, 22, 17, 30, tzinfo=ET), "Thu 18:00 ET"),
        (datetime(2026, 10, 24, 12, 0, tzinfo=ET), "Sun 18:00 ET"),
    ],
)
def test_a_close_while_the_future_is_closed_waits_and_says_so(api, ib, clock, at, opens):
    clock.at = at
    held = hold(ib)

    response = act(api, "close", held, quantity=2)

    assert response.status_code == 200, response.json()
    assert response.json()["notice"] == (
        f"Close MNQ Dec26: sell 2 waits for the market to open ({opens}). "
        "What it closes has no stop meanwhile"
    )


def test_a_close_that_waits_is_replaced_by_the_next_and_keeps_stops_away(api, ib, clock):
    clock.at = datetime(2026, 10, 24, 12, 0, tzinfo=ET)
    held = hold(ib)
    act(api, "close", held, quantity=2, half=True)

    beside = act(api, "protect", held, kind="stop", price=24960, quantity=2)
    act(api, "close", held, quantity=2, half=True)

    assert beside.status_code == 409
    assert "still resting" in beside.json()["error"]
    # One contract waits to be sold, not two
    assert [t.order.totalQuantity for t in ib.openTrades()] == [1]


def test_close_half_shrinks_the_stop_and_keeps_it_working_at_night(api, ib):
    held = hold(ib, quantity=4)
    leg(ib, held, "STP", 24900.0, quantity=4)

    response = act(api, "close", held, quantity=4, half=True)

    assert response.status_code == 200, response.json()
    assert [(o.orderType, o.totalQuantity, o.outsideRth) for _, o in ib.placed] == [
        ("STP", 2, True),
        ("MKT", 2, False),
    ]


def test_a_share_keeps_its_cent_and_its_regular_hours(api, ib):
    spy = Stock("SPY", "SMART", "USD", conId=756733)
    ib.set_holding(spy, 10, market_price=101.0, average_cost=100.004)

    assert act(api, "break-even-stop", spy, quantity=10).json()["break_even"] == 100.01
    assert ib.placed[0][1].outsideRth is False


# --- The account's rows ------------------------------------------------------------


def account_with(client, condition):
    """The account once it meets the condition."""
    for _ in range(100):
        response = client.get("/api/account")
        if response.status_code == 200 and condition(told := response.json()):
            return told
        time.sleep(0.02)
    raise AssertionError("the account never told that")


def test_the_rows_of_a_future_carry_its_month_its_multiplier_and_its_tick(serve, ports, ib):
    ib.accounts = ["DU815011"]
    ib.add_future("MNQ")
    held = hold(ib, average=25000.0, last=25100.0)
    ib.open_orders = [make_trade(held, "SELL", 2, "STP", stop=24900.0)]
    ib.kept_fills = [make_fill(held, shares=2, price=25000.0)]
    spy = Stock("SPY", "SMART", "USD", conId=756733)
    ib.set_holding(spy, 10, market_price=101.0, average_cost=100.0)

    with serve(ports.listen()) as client:
        told = account_with(
            client,
            lambda m: any(p.get("tick") for p in m["positions"]) and m["orders"] and m["trades"],
        )

    named = {"contract_month": "202612", "multiplier": 2.0, "tick": 0.25}
    rows = {p["symbol"]: p for p in told["positions"]}
    for row in (rows["MNQ"], told["orders"][0], told["trades"][0]):
        assert {key: row[key] for key in named} == named
    assert (rows["MNQ"]["avg_price"], rows["MNQ"]["market_value"]) == (25000.0, 100400.0)
    assert "tick" not in rows["SPY"]


def test_the_account_is_shown_while_ib_does_not_say_what_the_future_is(serve, ports, ib, quick_answers):
    ib.accounts = ["DU815011"]
    ib.add_future("MNQ")
    held = hold(ib)
    ib.unanswered_con_ids.add(held.conId)

    with serve(ports.listen()) as client:
        told = account_with(client, lambda m: m["positions"])

    row = told["positions"][0]
    assert (row["qty"], row["contract_month"], row["tick"]) == (2, None, None)


async def test_a_holding_that_changes_while_ib_says_what_it_is_is_not_closed(ib, clock):
    ib.accounts = ["DU815011"]
    ib.connected_port = 7497
    ib.add_future("MNQ")
    held = hold(ib)
    contracts = Contracts(ib, 3.0, 2.0, now=clock.now)

    async def slow(contract):
        info = await contracts.future_month(contract)
        hold(ib, quantity=1)  # one of the two was sold in TWS meanwhile
        return info

    closer = Closer(ib, lambda: 11, now=clock.now, sleep=clock.sleep, future=slow)

    with pytest.raises(Refused, match="now 1, not 2"):
        await closer.close(held.conId, 2, half=False)
    assert ib.placed == []


def test_a_quantity_changed_keeps_the_order_working_at_night(api, ib):
    held = hold(ib)
    leg(ib, held, "STP", 24900.0, perm_id=7)

    response = api.put("/api/orders/7/quantity", json={"quantity": 1})

    assert response.status_code == 200, response.json()
    ((_, order),) = ib.placed
    assert (order.totalQuantity, order.auxPrice, order.outsideRth) == (1, 24900.0, True)


@pytest.mark.parametrize(
    "at, opens",
    [
        (datetime(2026, 10, 22, 11, 0, tzinfo=ET), None),
        (datetime(2026, 10, 22, 17, 0, tzinfo=ET), datetime(2026, 10, 22, 18, 0, tzinfo=ET)),
        (datetime(2026, 10, 22, 18, 0, tzinfo=ET), None),
        (datetime(2026, 10, 23, 17, 0, tzinfo=ET), datetime(2026, 10, 25, 18, 0, tzinfo=ET)),
        (datetime(2026, 10, 25, 17, 59, tzinfo=ET), datetime(2026, 10, 25, 18, 0, tzinfo=ET)),
    ],
)
def test_the_fixed_hours_tell_when_a_future_opens_if_ib_lists_none(at, opens):
    assert closed_until([], at) == opens


# --- Products that aren't an index's --------------------------------------------------


@pytest.mark.parametrize(
    "root, tick, average, last, stop",
    [
        ("ZF", 0.0078125, 107.0078125, 107.5, 107.0078125),  # 1/128
        ("ZT", 0.00390625, 103.00390625, 103.5, 103.00390625),  # 1/256
        ("6J", 0.0000005, 0.0065125, 0.0066, 0.0065125),
    ],
)
def test_the_finest_ticks_are_kept_whole(api, ib, root, tick, average, last, stop):
    ib.add_future(root, exchange="CBOT", tick=tick, multiplier="1000")
    held = hold(ib, root, average=average, last=last)

    response = act(api, "break-even-stop", held, quantity=2)

    assert response.status_code == 200, response.json()
    assert ib.placed[0][1].auxPrice == stop


def test_a_product_quoted_in_cents_breaks_even_at_its_quoted_price(api, ib):
    # Corn at 450.10 cents a bushel, 5,000 bushels: IB says its average cost in dollars, 22,505, and its tick
    # too, 0.0025 (as TWS answered on 2026-12-21), which is a quarter of a cent
    ib.add_future("ZC", exchange="CBOT", tick=0.0025, multiplier="5000", magnifier=100)
    held = ib.future_month("ZC")
    corn = {"market_price": 400.0, "average_cost": 22_505.0, "market_value": -20_000.0}
    api.portal.call(lambda: ib.set_holding(held, -1, **corn))  # on the app's loop, as IB would

    preview = api.get(f"/api/bracket/{held.conId}").json()
    response = act(api, "break-even-stop", held, quantity=-1)

    assert (preview["average"], preview["last"], preview["tick"]) == (pytest.approx(450.1), 400.0, 0.25)
    assert response.json()["break_even"] == 450.0
    assert (ib.placed[0][1].action, ib.placed[0][1].auxPrice) == ("BUY", 450.0)
    told = account_with(api, lambda m: any(p["multiplier"] for p in m["positions"]))
    [row] = told["positions"]
    # What a point of the price is worth
    assert (row["avg_price"], row["multiplier"], row["tick"]) == (pytest.approx(450.1), 50.0, 0.25)


def test_a_fill_says_which_month_was_traded(api, ib):
    held = hold(ib)
    act(api, "break-even-stop", held, quantity=2)  # IB has said what it is
    trade = ib.rest(held, Order(action="SELL", totalQuantity=2, orderType="MKT"))

    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        fill = make_fill(held, side="SLD", shares=2, price=25100.0)
        api.portal.call(ib.execDetailsEvent.emit, trade, fill)
        while (told := ws.receive_json())["type"] != "order_filled":
            pass

    assert (told["symbol"], told["contract_month"]) == ("MNQ", "202612")


@pytest.mark.parametrize("month, followed", [(0, True), (1, False)])
def test_a_row_says_whether_its_month_is_the_one_its_continuous_future_follows(serve, ports, ib, month, followed):
    ib.accounts = ["DU815011"]
    ib.add_future("MNQ")
    held = hold(ib, month=month)
    ib.open_orders = [make_trade(held, "SELL", 2, "STP", stop=24900.0)]

    with serve(ports.listen()) as client:
        told = account_with(client, lambda m: any(p.get("tick") for p in m["positions"]) and m["orders"])

    assert (told["positions"][0]["followed"], told["orders"][0]["followed"]) == (followed, followed)


def test_a_limit_resting_with_the_mark_loses_it_when_it_is_changed(api, ib):
    held = hold(ib)
    leg(ib, held, "LMT", 25200.0, perm_id=7, outsideRth=True)

    api.put("/api/orders/7/price", json={"price": 25210})

    assert [(o.lmtPrice, o.outsideRth) for _, o in ib.placed] == [(25210.0, False)]
