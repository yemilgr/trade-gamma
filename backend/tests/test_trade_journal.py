"""The trading journal (spec 77, ADR 0038), through the API."""

import asyncio
import time
from datetime import datetime, timedelta

import pytest
from conftest import NOW, make_fill
from ib_async import BarData, Option, Order, Stock

from src.models import ET
from src.protective import underlying_stop_order
from src.store import Store
from src.trade_journal import TradeJournal

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("QQQ", "20261106", 670, "C", "SMART", "100", "USD", conId=928276543)


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


def wait_for(condition, timeout=3.0):
    end = time.monotonic() + timeout
    while not (found := condition()):
        assert time.monotonic() < end, "timed out"
        time.sleep(0.01)
    return found


def trades(api):
    return api.get("/api/trading-journal").json()["trades"]


def fill(contract, exec_id, side, shares, price, realized=0.0, at=NOW, order_id=0, client_id=11):
    made = make_fill(contract, side, shares, price, realized, time=at, exec_id=exec_id)
    made.commissionReport.commission = 1.0
    made.execution.orderId, made.execution.clientId = order_id, client_id
    return made


def heard(api, ib, *fills):
    """IB sends them, and keeps them."""

    def send():
        for one in fills:
            ib.kept_fills.append(one)
            ib.execDetailsEvent.emit(None, one)

    api.portal.call(send)


def leg(ib, contract, parent_id, **order):
    return ib.rest(contract, Order(action="SELL", totalQuantity=10, parentId=parent_id, **order))


def test_a_trade_is_kept_from_flat_to_flat_with_ibs_pnl(api, ib):
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600), fill(SPY, "a.2.01", "SLD", 10, 601, realized=8))

    [trade] = wait_for(lambda: [t for t in trades(api) if t["closed"]])

    assert api.get("/api/trading-journal").json()["mode"] == "paper"
    assert (trade["symbol"], trade["side"], trade["quantity"]) == ("SPY", "long", 10)
    assert (trade["entry"], trade["exit"], trade["pnl"]) == (600, 601, 8)
    assert (trade["risk"], trade["setup"], trade["incomplete"]) == (None, None, False)


def test_the_report_that_comes_after_the_execution_gives_the_pnl(api, ib):
    late = fill(SPY, "a.2.01", "SLD", 10, 601, realized=None)
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600), late)
    wait_for(lambda: trades(api) and trades(api)[0]["closed"])
    assert trades(api)[0]["pnl"] is None

    def report():
        late.commissionReport.execId = "a.2.01"
        late.commissionReport.realizedPNL = 8.0
        ib.commissionReportEvent.emit(None, late, late.commissionReport)

    api.portal.call(report)

    wait_for(lambda: trades(api)[0]["pnl"] == 8)


def test_what_ib_only_answers_with_is_kept_and_other_accounts_and_currencies_are_not(api, ib):
    foreign = fill(SPY, "f.1.01", "BOT", 1, 1)
    foreign.execution.acctNumber = "DU999"
    ib.kept_fills = [fill(SPY, "a.1.01", "BOT", 10, 600), foreign]

    wait_for(lambda: trades(api))

    assert [t["quantity"] for t in trades(api)] == [10]


def test_the_journal_outlives_the_backend_and_belongs_to_its_account(serve, ports, ib):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    with serve(port) as api:
        heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600), fill(SPY, "a.2.01", "SLD", 10, 601, realized=8))
        [kept] = wait_for(lambda: [t for t in trades(api) if t["closed"]])
    ib.kept_fills = []
    with serve(port) as api:
        assert wait_for(lambda: trades(api)) == [kept]


def test_r_is_what_the_brackets_stop_risked_and_moving_it_changes_nothing(api, ib):
    stop = leg(ib, SPY, 41, orderType="STP", auxPrice=598)
    leg(ib, SPY, 41, orderType="LMT", lmtPrice=606)
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600, order_id=41))
    wait_for(lambda: trades(api) and trades(api)[0]["risk"] == 20)

    stop.order.auxPrice = 603
    heard(api, ib, fill(SPY, "a.2.01", "SLD", 10, 603, realized=28))

    [trade] = wait_for(lambda: [t for t in trades(api) if t["closed"]])
    assert trade["risk"] == 20


def test_what_is_added_adds_what_it_risks(api, ib):
    leg(ib, SPY, 41, orderType="STP", auxPrice=598)
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600, order_id=41))
    wait_for(lambda: trades(api) and trades(api)[0]["risk"] == 20)

    leg(ib, SPY, 51, orderType="STP", auxPrice=599)
    heard(api, ib, fill(SPY, "a.2.01", "BOT", 10, 602, order_id=51))

    wait_for(lambda: trades(api)[0]["risk"] == 50)


@pytest.mark.parametrize("stop, risk", [(597, 30), (605, None)])
def test_a_first_stop_put_later_counts_if_it_stops_a_loss(api, ib, stop, risk):
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600))
    api.portal.call(lambda: ib.set_holding(SPY, 10, market_price=606, average_cost=600))
    wait_for(lambda: trades(api))
    assert trades(api)[0]["risk"] is None

    late = ib.rest(SPY, Order(action="SELL", totalQuantity=10, orderType="STP", auxPrice=stop))
    api.portal.call(ib.openOrderEvent.emit, late)
    if risk is None:
        # The one that follows isn't its first
        time.sleep(0.3)
        late.order.auxPrice = 590
        api.portal.call(ib.openOrderEvent.emit, late)
        time.sleep(0.3)
        assert trades(api)[0]["risk"] is None
    else:
        wait_for(lambda: trades(api)[0]["risk"] == risk)


def test_a_holding_the_executions_do_not_explain_has_its_entry_unknown_after_a_while(api, ib, clock):
    api.portal.call(lambda: ib.set_holding(SPY, 10, market_price=600, average_cost=598))
    wait_for(lambda: (r := api.get("/api/account")).status_code == 200 and r.json()["positions"])
    time.sleep(0.2)
    assert trades(api) == []

    clock.advance(121)

    [trade] = wait_for(lambda: trades(api))
    assert (trade["entry_unknown"], trade["quantity"], trade["closed"]) == (True, 10, None)


def test_an_option_no_longer_held_once_expired_closes_at_its_intrinsic_value(api, ib, clock):
    close = datetime(2026, 11, 6, 16, tzinfo=ET)
    ib.session_bars = [BarData(date=close - timedelta(seconds=2), close=673.0)]
    heard(api, ib, fill(CALL, "a.1.01", "BOT", 1, 2.0))
    wait_for(lambda: trades(api))

    clock.at = close + timedelta(minutes=20)

    [trade] = wait_for(lambda: [t for t in trades(api) if t["closed"]])
    assert (trade["expired"], trade["exit"], trade["pnl"]) == (True, 3.0, 99.0)
    assert trade["closed"] == int(close.timestamp())


def test_an_expired_option_whose_underlyings_close_is_unknown_is_incomplete(api, ib, clock):
    ib.session_bars = []
    heard(api, ib, fill(CALL, "a.1.01", "BOT", 1, 2.0))
    wait_for(lambda: trades(api))

    clock.at = datetime(2026, 11, 6, 16, 20, tzinfo=ET)

    [trade] = wait_for(lambda: [t for t in trades(api) if t["closed"]])
    assert (trade["incomplete"], trade["pnl"]) == (True, None)


def test_the_users_setup_wins_over_the_one_detected(api, ib):
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600))
    [trade] = wait_for(lambda: trades(api))
    path = f"/api/trading-journal/{trade['id']}/setup"

    assert api.put(path, json={"setup": "E2", "detected": True}).status_code == 204
    assert (trades(api)[0]["setup"], trades(api)[0]["setup_chosen"]) == ("E2", False)
    api.put(path, json={"setup": "none"})
    api.put(path, json={"setup": "E1", "detected": True})

    assert (trades(api)[0]["setup"], trades(api)[0]["setup_chosen"]) == ("none", True)
    assert api.put("/api/trading-journal/no/setup", json={"setup": "E1"}).status_code == 404
    assert api.put(path, json={"setup": "E9"}).status_code == 422


def test_the_page_is_told_when_a_trade_changes(api, ib):
    with api.websocket_connect("/ws") as ws:
        ws.receive_json()
        heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600))
        while ws.receive_json()["type"] != "trading_journal":
            pass


# An option's stop at a price of its underlying (spec 69)


@pytest.mark.parametrize("sent, risk", [(65.0, 130.0), (None, 160.0)])
def test_an_underlying_stop_risks_what_the_open_reckoned_or_its_delta_by_the_distance(db_path, ib, sent, risk):
    async def run():
        async def spot(symbol, at):
            return 670.0

        async def delta(con_id):
            return 0.4

        ib.accounts = ["DU815011"]
        journal = TradeJournal(
            ib, Store(db_path), lambda: None, lambda message: None, lambda: NOW, spot, delta, lambda order_id: sent
        )
        order = underlying_stop_order("SELL", 2, 668, Stock("QQQ", "SMART", "USD", conId=320227571), False)
        order.parentId = 41
        ib.rest(CALL, order)
        ib.kept_fills = [fill(CALL, "a.1.01", "BOT", 2, 2.0, order_id=41)]
        journal.start()
        journal.wake()
        while not (found := (await journal.told())["trades"]) or found[0]["risk"] is None:
            await asyncio.sleep(0.01)
        journal.stop()
        return found[0]["risk"]

    assert asyncio.run(asyncio.wait_for(run(), 3)) == risk


CAPITAL = "/api/trading-journal/capital"


def put(api, starting=10_000, movements=(), mode="paper"):
    body = {"mode": mode, "starting": starting, "movements": [{"date": d, "amount": a} for d, a in movements]}
    return api.put(CAPITAL, json=body)


def test_the_capital_entered_is_kept_whole_by_account(serve, ports, ib):
    ib.accounts = ["DU815011"]
    port = ports.listen()
    today, yesterday = (day.date().isoformat() for day in (NOW, NOW - timedelta(days=1)))
    with serve(port) as api:
        heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600, at=NOW - timedelta(days=1)))
        wait_for(lambda: trades(api))
        assert api.get(CAPITAL).json()["starting"] is None
        assert put(api, 9_000, [(today, 1)]).status_code == 204
        assert put(api, 10_000, [(today, -500), (yesterday, 9_000)]).status_code == 204
    with serve(port) as api:
        wait_for(lambda: trades(api))
        kept = api.get(CAPITAL).json()
    assert (kept["starting"], kept["first_day"]) == (10_000, yesterday)
    # Oldest first
    assert kept["movements"] == [{"date": yesterday, "amount": 9_000}, {"date": today, "amount": -500}]

    ib.accounts = ["U815011"]
    with serve(port) as api:
        live = wait_for(lambda: (found := api.get(CAPITAL).json())["mode"] == "live" and found)
        assert (live["starting"], live["movements"]) == (None, [])
        # A page that still shows the paper account's
        assert put(api).status_code == 409


def test_a_movement_out_of_the_journals_days_is_refused(api, ib):
    today = NOW.date().isoformat()
    # The journal is empty: there is no first day
    assert put(api, movements=[(today, 100)]).status_code == 409
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600))
    wait_for(lambda: trades(api))

    for day in (NOW - timedelta(days=1), NOW + timedelta(days=1)):
        assert put(api, movements=[(day.date().isoformat(), 100)]).status_code == 409
    assert put(api, movements=[(today, 0)]).status_code == 409
    assert put(api, starting=0).status_code == 422
    assert api.get(CAPITAL).json()["starting"] is None
    assert put(api, movements=[(today, 100)]).status_code == 204


def test_the_starting_capital_proposed_is_without_the_journals_pnl(api, ib):
    assert api.get(CAPITAL).json()["proposed"] is None
    heard(api, ib, fill(SPY, "a.1.01", "BOT", 10, 600), fill(SPY, "a.2.01", "SLD", 10, 601, realized=8))
    wait_for(lambda: [t for t in trades(api) if t["closed"]])

    api.portal.call(lambda: ib.set_account_value("NetLiquidationByCurrency", "1008"))

    wait_for(lambda: api.get(CAPITAL).json()["proposed"] == 1000)
