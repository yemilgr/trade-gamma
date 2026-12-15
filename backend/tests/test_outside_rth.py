"""Orders of shares in the pre-market and the post-market (spec 66, ADR 0026)."""

import asyncio
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from conftest import NOW
from ib_async import Option, Order, Stock, Ticker
from test_orders import TRADING, open_long, paper_account, preview, with_trading

from src import market_session
from src.config import Config
from src.contracts import Contracts
from src.market_session import MarketClock, limit_past, outside_rth
from src.models import ET
from src.orders import EXTENDED_FRESH_SECONDS, Orders

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)

# A normal day and a half day, as IB writes them
REGULAR = "20261022:0930-20261022:1600;20261023:0930-20261023:1300;20261024:CLOSED"
EXTENDED = "20261022:0400-20261022:2000;20261023:0400-20261023:1700;20261024:CLOSED"

PRE = datetime(2026, 10, 22, 8, 0, tzinfo=ET)
POST = datetime(2026, 10, 22, 17, 0, tzinfo=ET)
NIGHT = datetime(2026, 10, 22, 2, 0, tzinfo=ET)


@pytest.fixture
def hours(ib):
    ib.liquid_hours["SPY"], ib.trading_hours["SPY"] = REGULAR, EXTENDED


@pytest.fixture
def api(serve, ports, ib, clock, hours):
    """The app in the pre-market, with SPY quoted."""
    clock.at = PRE
    ib.accounts = ["DU815011"]
    ib.snapshot_data["SPY"] = {"bid": 100.0, "ask": 100.2, "last": 100.1}
    with serve(ports.listen()) as client:
        yield client


def rest(ib, kind, price, quantity=10, perm_id=1, oca="a", action="SELL", **fields):
    order = Order(
        action=action, totalQuantity=quantity, orderType=kind, permId=perm_id, ocaGroup=oca,
        lmtPrice=price if kind == "LMT" else 0.0,
        auxPrice=0.0 if kind == "LMT" else price,
    )  # fmt: skip
    for field, value in fields.items():
        setattr(order, field, value)
    return ib.rest(SPY, order)


def hold(ib, quantity=10, last=101.5, contract=SPY):
    ib.set_holding(contract, quantity, market_price=last, average_cost=100.0)


def close(api, quantity=10, contract=SPY, **body):
    return api.post(f"/api/close/{contract.conId}", json={"quantity": quantity, **body})


def protect(api, kind, price, quantity=10):
    body = {"kind": kind, "price": price, "quantity": quantity}
    return api.post(f"/api/protect/{SPY.conId}", json=body)


def live(ib):
    return [t.order for t in ib.openTrades()]


# --- The session ----------------------------------------------------------------


@pytest.mark.parametrize(
    "at, session",
    [
        ((22, 3, 59), "closed"),
        ((22, 4, 0), "pre"),
        ((22, 9, 29), "pre"),
        ((22, 9, 30), "open"),
        ((22, 16, 0), "post"),
        ((22, 20, 0), "closed"),
        ((23, 12, 59), "open"),
        ((23, 13, 0), "post"),  # a half day
        ((23, 17, 0), "closed"),
        ((24, 10, 0), "closed"),
    ],
)
async def test_the_session_is_the_one_of_ibs_hours(ib, hours, at, session):
    day, hour, minute = at
    now = datetime(2026, 10, day, hour, minute, tzinfo=ET)
    clock = MarketClock(Contracts(ib, 3.0, 2.0, now=lambda: now), "SPY", lambda: now)

    assert await clock.session() == session


@pytest.mark.parametrize(
    "at, session",
    [
        ((20, 20, 30), "closed"),
        ((20, 22, 0), "pre"),
        ((21, 8, 0), "pre"),
        ((21, 9, 30), "open"),
        ((21, 16, 0), "post"),
        ((21, 20, 0), "closed"),
    ],
)
async def test_a_day_listed_as_all_regular_still_has_its_pre_market(ib, at, session):
    """As IB listed Monday 21 Dec 2026, on the 15th."""
    ib.liquid_hours["SPY"] = "20261218:0930-20261218:1600;20261220:2100-20261221:2000"
    ib.trading_hours["SPY"] = "20261217:2100-20261218:2000;20261220:2100-20261221:2000"
    day, hour, minute = at
    now = datetime(2026, 12, day, hour, minute, tzinfo=ET)
    contracts = Contracts(ib, 3.0, 2.0, now=lambda: now)

    assert await MarketClock(contracts, "SPY", lambda: now).session() == session
    spy = await contracts.underlying("SPY")
    assert await contracts.in_regular_hours(spy, now) is (session == "open")


@pytest.mark.parametrize(
    "now, session", [(PRE, "pre"), (NOW, "open"), (POST, "post"), (NIGHT, "closed"),
                     (PRE + timedelta(days=2), "closed")]
)  # fmt: skip
async def test_without_ibs_hours_the_session_goes_by_the_fixed_ones(ib, now, session):
    ib.contract_details_errors = 1
    clock = MarketClock(Contracts(ib, 3.0, 2.0, now=lambda: now), "SPY", lambda: now)

    assert await clock.session() == session


async def test_an_order_does_not_wait_for_hours_ib_does_not_answer(ib, monkeypatch):
    monkeypatch.setattr(market_session, "HOURS_SECONDS", 0.01)
    ib.unanswered.add("SPY")
    clock = MarketClock(Contracts(ib, 3.0, 2.0, now=lambda: PRE), "SPY", lambda: PRE)

    assert await asyncio.wait_for(clock.session(), 1) == "pre"


# --- The orders' form -------------------------------------------------------------


@pytest.mark.parametrize(
    "action, price, percent, limit",
    [("SELL", 100.0, 0.5, 99.5), ("BUY", 100.0, 0.5, 100.5),
     # A tick away at least, and never under one
     ("SELL", 0.5, 0.05, 0.49), ("BUY", 0.5, 0.05, 0.51), ("SELL", 0.01, 5, 0.01)],
)  # fmt: skip
def test_the_limit_is_past_the_price_on_the_side_that_fills(action, price, percent, limit):
    assert limit_past(action, price, percent) == limit


def test_a_trailing_stop_has_no_form_outside_regular_hours():
    trail = outside_rth(Order(action="SELL", orderType="TRAIL", auxPrice=1.0), 0.5)

    assert (trail.orderType, trail.outsideRth) == ("TRAIL", False)


# --- Open -------------------------------------------------------------------------


@pytest.mark.parametrize("at", [PRE, POST])
@pytest.mark.parametrize("order_type", ["LMT", "MKT"])
def test_an_open_outside_regular_hours_is_a_bracket_that_works_then(
    serve, ports, ib, clock, hours, at, order_type
):
    clock.at = at
    paper_account(ib)
    with serve(ports.listen(), order_type=order_type, **TRADING) as client:
        with_trading(ib, client)
        told = preview(client).json()
        response = open_long(client)

    assert response.status_code == 200
    assert (told["order_type"], told["outside_rth_offset"]) == ("LMT", 0.5)
    assert told["session"] == ("pre" if at is PRE else "post")
    parent, stop, target = [order for _, order in ib.placed]
    assert (parent.orderType, parent.lmtPrice) == ("LMT", 100.0)
    assert (stop.orderType, stop.auxPrice, stop.lmtPrice) == ("STP LMT", 99.0, 98.5)
    assert (target.orderType, target.lmtPrice) == ("LMT", 102.0)
    assert all(o.outsideRth and o.tif == "GTC" for o in (parent, stop, target))
    assert [o.transmit for o in (parent, stop, target)] == [False, False, True]


def test_a_short_opens_at_the_bid_with_its_stops_limit_over_the_trigger(
    serve, ports, ib, clock, hours
):
    clock.at = PRE
    paper_account(ib)
    offset = {"order_outside_rth_offset_percent": 1.0}
    with serve(ports.listen(), **TRADING, **offset) as client:
        with_trading(ib, client)
        client.post("/api/orders", json={"symbol": "SPY", "side": "short"})

    parent, stop, _ = [order for _, order in ib.placed]
    assert (parent.action, parent.lmtPrice) == ("SELL", 99.9)
    assert (stop.action, stop.auxPrice, stop.lmtPrice) == ("BUY", 100.9, 101.91)


@pytest.mark.parametrize("at", [NOW, NIGHT])
def test_in_regular_hours_and_with_the_market_closed_an_open_is_as_ever(
    serve, ports, ib, clock, hours, at
):
    clock.at = at
    paper_account(ib)
    with serve(ports.listen(), order_type="MKT", **TRADING) as client:
        with_trading(ib, client)
        open_long(client)

    orders = [order for _, order in ib.placed]
    assert [o.orderType for o in orders] == ["MKT", "STP", "LMT"]
    assert not any(o.outsideRth for o in orders)


async def test_an_old_quote_is_not_the_entry_outside_regular_hours(ib):
    ib.snapshot_data["SPY"] = {"ask": 99.0}

    def entry(age: float):
        ticker = Ticker(contract=SPY)
        ticker.ask, ticker.bid = 100.1, 100.0
        ticker.time = PRE - timedelta(seconds=age)
        orders = Orders(ib, None, None, lambda: None, now=lambda: PRE, level_1=lambda _: ticker)
        return orders._entry(SPY, "long", True)

    assert await entry(EXTENDED_FRESH_SECONDS) == 100.1
    assert await entry(EXTENDED_FRESH_SECONDS + 1) == 99.0


# --- Close ------------------------------------------------------------------------


def test_a_close_is_a_limit_under_the_bid_that_works_outside_regular_hours(api, ib):
    hold(ib)
    stop = rest(ib, "STP", 95.0)
    ib.order_status = "Filled"

    response = close(api)

    assert response.status_code == 200
    body = response.json()
    assert (body["limit"], body["filled"], body["notice"]) == (99.5, True, None)
    assert stop.isDone()
    [(_, order)] = ib.placed
    assert (order.action, order.totalQuantity, order.orderType) == ("SELL", 10, "LMT")
    assert (order.lmtPrice, order.outsideRth, order.tif) == (99.5, True, "DAY")


def test_closing_a_short_buys_over_the_ask(api, ib):
    hold(ib, -10)

    close(api, -10)

    [(_, order)] = ib.placed
    assert (order.action, order.lmtPrice) == ("BUY", 100.7)


def test_a_close_that_rests_is_told_and_the_next_one_takes_its_place(api, ib):
    hold(ib)

    notice = close(api).json()["notice"]
    ib.snapshot_data["SPY"] = {"bid": 98.0, "ask": 98.2, "last": 98.1}
    again = close(api, half=True)

    assert "has not filled yet" in notice and "no stop" in notice
    assert again.status_code == 200
    [order] = live(ib)
    assert (order.totalQuantity, order.lmtPrice) == (5, 97.51)


def test_with_no_price_a_close_leaves_the_bracket_as_it_was(api, ib):
    hold(ib)
    stop = rest(ib, "STP", 95.0)
    ib.snapshot_data["SPY"] = {}

    response = close(api)

    assert response.status_code == 409
    assert "No price available for SPY" in response.json()["error"]
    assert not stop.isDone()
    assert ib.placed == []


def test_a_close_ib_turns_down_says_so(api, ib):
    hold(ib)
    ib.rejects_orders = True

    response = close(api)

    assert response.status_code == 409
    assert "IB did not accept the Close of SPY" in response.json()["error"]


def test_a_close_half_keeps_the_rest_of_the_bracket(api, ib):
    hold(ib)
    stop = rest(ib, "STP LMT", 95.0, lmtPrice=94.5, outsideRth=True)

    close(api, half=True)

    assert stop.order.totalQuantity == 5
    assert ib.placed[-1][1].orderType == "LMT"


def test_options_close_at_market_whatever_the_hour(api, ib):
    hold(ib, 2, 3.0, CALL)

    body = close(api, 2, CALL).json()

    assert "limit" not in body
    [(_, order)] = ib.placed
    assert (order.orderType, order.outsideRth) == ("MKT", False)


def test_nothing_protects_a_holding_while_its_close_rests(api, ib):
    hold(ib)
    close(api)

    responses = [
        protect(api, "stop", 99.0),
        api.post(f"/api/break-even-stop/{SPY.conId}", json={"quantity": 10}),
        api.post(f"/api/bracket/{SPY.conId}", json={"stop": 99.0, "quantity": 10}),
    ]

    assert [r.status_code for r in responses] == [409, 409, 409]
    assert all("still resting" in r.json()["error"] for r in responses)
    assert api.get(f"/api/bracket/{SPY.conId}").json()["eligible"] is False


# --- Protective orders ------------------------------------------------------------


def test_a_stop_from_the_chart_is_a_stop_limit_that_works_outside_regular_hours(api, ib):
    hold(ib)

    body = protect(api, "stop", 98.0).json()

    [order] = live(ib)
    assert (order.orderType, order.auxPrice, order.lmtPrice) == ("STP LMT", 98.0, 97.51)
    assert order.outsideRth
    assert "Pre-market: the stop is a stop limit" in body["notice"]


def test_a_stop_that_waits_for_the_open_is_replaced_with_its_take_profit(api, ib):
    hold(ib)
    stop, target = rest(ib, "STP", 95.0), rest(ib, "LMT", 110.0, perm_id=2)

    told = api.get(f"/api/protect/{SPY.conId}", params={"kind": "stop", "price": 98.0}).json()
    body = protect(api, "stop", 98.0).json()

    assert told["action"] == body["action"] == "replace"
    assert told["note"].startswith("Pre-market")
    assert stop.isDone() and target.isDone()
    new, resent = live(ib)
    assert (new.orderType, new.auxPrice) == ("STP LMT", 98.0)
    assert (resent.orderType, resent.lmtPrice) == ("LMT", 110.0)
    assert new.outsideRth and resent.outsideRth
    assert new.ocaGroup == resent.ocaGroup


def test_moving_a_stop_limit_takes_its_limit_along(api, ib):
    hold(ib)
    stop = rest(ib, "STP LMT", 95.0, lmtPrice=94.5, outsideRth=True)

    assert protect(api, "stop", 98.0).json()["action"] == "move"

    assert (stop.order.auxPrice, stop.order.lmtPrice) == (98.0, 97.5)


def test_dragging_a_stop_limit_takes_its_limit_along(api, ib):
    hold(ib)
    stop = rest(ib, "STP LMT", 95.0, lmtPrice=94.5, outsideRth=True)

    assert api.put("/api/orders/1/price", json={"price": 97.0}).status_code == 200

    assert (stop.order.auxPrice, stop.order.lmtPrice) == (97.0, 96.5)


def test_be_stop_replaces_a_stop_that_waits_for_the_open(api, ib):
    hold(ib)
    stop = rest(ib, "STP", 95.0)

    told = api.get(f"/api/break-even-stop/{SPY.conId}").json()
    body = api.post(f"/api/break-even-stop/{SPY.conId}", json={"quantity": 10}).json()

    assert (told["action"], told["uncovered"]) == ("replace", 0)
    assert body["action"] == "replace"
    assert stop.isDone()
    [order] = live(ib)
    assert (order.orderType, order.auxPrice, order.lmtPrice) == ("STP LMT", 100.0, 99.5)


def test_a_bracket_on_a_holding_works_outside_regular_hours(api, ib):
    hold(ib)

    body = {"stop": 98.0, "take_profit": 110.0, "quantity": 10}
    response = api.post(f"/api/bracket/{SPY.conId}", json=body)

    assert response.status_code == 200
    assert [(o.orderType, o.outsideRth) for o in live(ib)] == [("STP LMT", True), ("LMT", True)]


def test_a_trailing_stop_says_it_waits_for_regular_hours(api, ib):
    hold(ib)

    told = api.get(f"/api/break-even-trail/{SPY.conId}").json()
    body = protect(api, "trail", 99.0).json()

    assert "only works in regular hours" in told["note"]
    assert "only works in regular hours" in body["notice"]


# --- What IB says, and the setting --------------------------------------------------


@pytest.mark.parametrize(
    "code, text",
    [(399, "Order Message:\nWarning: your order will not be placed at the exchange until 09:30"),
     (2109, "Order Event Warning: Attribute 'Outside Regular Trading Hours' is ignored")],
)  # fmt: skip
def test_an_order_ib_holds_or_whose_mark_it_ignores_is_told(api, ib, code, text):
    trade = rest(ib, "LMT", 100.0, orderId=41)
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        api.portal.call(ib.errorEvent.emit, 41, code, text, SPY)
        while (message := ws.receive_json())["type"] != "order_delayed":
            assert message["type"] != "order_rejected"

    assert (message["order_id"], message["code"], message["message"]) == (41, code, text)
    assert not trade.isDone()


def test_the_offset_is_read_from_the_environment_and_out_of_range_ignored(monkeypatch):
    monkeypatch.setenv("ORDER_OUTSIDE_RTH_OFFSET_PERCENT", "1.5")
    assert Config.from_env(Path("/nonexistent")).order_outside_rth_offset_percent == 1.5

    monkeypatch.setenv("ORDER_OUTSIDE_RTH_OFFSET_PERCENT", "50")
    config = Config.from_env(Path("/nonexistent"))
    assert config.order_outside_rth_offset_percent == 0.5
    assert config.env_warnings == (
        "ORDER_OUTSIDE_RTH_OFFSET_PERCENT='50' is not a number from 0.05 to 10: "
        "that setting is ignored",
    )
