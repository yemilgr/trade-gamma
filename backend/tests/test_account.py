"""The account: its header, from IB's account values and P&L of the day."""

import asyncio
from datetime import timedelta

import pytest
from conftest import NOW, make_fill, make_trade, until, warnings
from ib_async import Future, Option, Stock

from src import account
from src.account import AccountStream

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)
ES = Future("ES", "20261218", "CME", currency="USD", conId=9001)
FDAX = Future("FDAX", "20261218", "EUREX", currency="EUR", conId=9002)


@pytest.fixture
def messages():
    """The account messages heard, in order."""
    return []


@pytest.fixture
def stream(ib, clock, messages):
    stream = AccountStream(ib, now=clock.now, sleep=clock.sleep, client_id=lambda: 11)
    stream.add(messages.append)
    return stream


def tws_values(ib):
    """What TWS sends of the account."""
    ib.set_account_value("NetLiquidationByCurrency", "2576.40")
    ib.set_account_value("CashBalance", "2576.40")
    ib.set_account_value("BuyingPower", "17175.10", currency="USD")


async def test_the_header_is_the_accounts_values_and_pnl(ib, stream, messages):
    await stream.start()

    tws_values(ib)
    ib.set_daily_pnl(25.76)
    await until(lambda: messages and messages[-1]["daily_pnl"] == 25.76)

    assert messages[-1] == {
        "type": "account",
        "available": True,
        "stale": False,
        "account": "DU815011",
        "mode": "paper",
        "accounts": 1,
        "currency": "USD",
        "net_liquidation": 2576.40,
        "cash": 2576.40,
        "buying_power": 17175.10,
        "available_funds": None,
        "daily_pnl": 25.76,
        # 25.76 over what the day started with: 2576.40 - 25.76
        "daily_pnl_pct": pytest.approx(1.00994, abs=1e-5),
        "positions": [],
        "orders": [],
        "trades": [],
    }


async def test_gateway_labels_its_ledger_values_apart(ib, stream, messages):
    await stream.start()

    ib.set_account_value("$LEDGER-NetLiquidationByCurrency", "9000.50")
    ib.set_account_value("$LEDGER-CashBalance", "1200")
    ib.set_account_value("BuyingPower", "36002", currency="USD")
    await until(lambda: messages[-1]["buying_power"] == 36002)

    assert messages[-1]["net_liquidation"] == 9000.50
    assert messages[-1]["cash"] == 1200
    assert messages[-1]["buying_power"] == 36002


async def test_an_account_that_isnt_a_paper_one_is_live(ib, stream, messages):
    ib.accounts = ["U1234567"]

    await stream.start()

    assert messages[-1]["account"] == "U1234567"
    assert messages[-1]["mode"] == "live"


async def test_a_value_ib_doesnt_send_is_unknown_not_zero(ib, stream, messages, caplog):
    await stream.start()

    ib.set_account_value("NetLiquidationByCurrency", "2576.40")
    await until(lambda: messages[-1]["net_liquidation"] == 2576.40)

    assert messages[-1]["cash"] is None
    assert messages[-1]["buying_power"] is None
    assert messages[-1]["daily_pnl"] is None
    assert messages[-1]["daily_pnl_pct"] is None
    assert messages[-1]["available"] is True


async def test_what_ib_doesnt_send_is_warned_once_per_connection(ib, stream, caplog):
    # IB has sent what it will by the time it answers the request
    ib.set_account_value("NetLiquidationByCurrency", "2576.40")
    await stream.start()
    ib.set_account_value("NetLiquidationByCurrency", "2600")

    [warning] = warnings(caplog)
    assert "CashBalance" in warning
    assert "BuyingPower" in warning
    assert "NetLiquidation" not in warning


async def test_ib_with_no_account_to_read_is_unavailable_and_asked_nothing(
    ib, stream, messages, caplog
):
    ib.accounts = []

    await stream.start()

    assert messages[-1]["available"] is False
    assert messages[-1]["account"] is None
    assert ib.account_log == []
    [warning] = warnings(caplog)
    assert "no account" in warning


async def test_with_several_accounts_the_first_is_read_and_the_count_said(
    ib, stream, messages
):
    ib.accounts = ["DU815011", "DU999999"]
    ib.set_account_value("NetLiquidationByCurrency", "100", account="DU999999")

    await stream.start()

    assert ib.account_log == ["+updates DU815011", "+pnl DU815011"]
    assert messages[-1]["account"] == "DU815011"
    assert messages[-1]["accounts"] == 2
    assert messages[-1]["net_liquidation"] is None


async def test_when_ib_drops_the_last_state_stays_marked_stale(ib, stream, messages):
    await stream.start()
    tws_values(ib)
    ib.set_daily_pnl(25.76)

    stream.interrupt()

    assert messages[-1]["stale"] is True
    assert messages[-1]["net_liquidation"] == 2576.40
    assert messages[-1]["daily_pnl"] == 25.76
    # What the connection that held it ended with it: nothing is cancelled
    assert ib.account_log == ["+updates DU815011", "+pnl DU815011"]


async def test_when_ib_returns_the_account_is_asked_again_and_is_no_longer_stale(
    ib, stream, messages, caplog
):
    tws_values(ib)
    await stream.start()
    stream.interrupt()
    # The new connection knows nothing of the old one's values
    ib.account_values = []
    ib.set_account_value("NetLiquidationByCurrency", "3000")

    await stream.start()

    assert ib.account_log[2:] == ["+updates DU815011", "+pnl DU815011"]
    assert messages[-1]["stale"] is False
    assert messages[-1]["net_liquidation"] == 3000
    assert messages[-1]["cash"] is None
    # Still missing on this connection: said again
    assert len(warnings(caplog)) == 1


async def test_a_listener_that_comes_later_hears_the_last_state_at_once(
    ib, stream, messages
):
    await stream.start()
    tws_values(ib)
    await until(lambda: messages[-1]["net_liquidation"] == 2576.40)
    heard = []

    stream.add(heard.append)

    assert [message["net_liquidation"] for message in heard] == [2576.40]


async def test_a_burst_of_changes_is_one_message_a_second_later(ib, stream, messages, clock):
    await stream.start()
    sent = len(messages)

    tws_values(ib)
    ib.set_daily_pnl(25.76)
    await until(lambda: messages[-1]["daily_pnl"] == 25.76)

    assert len(messages) == sent + 1
    assert clock.sleeps == [1.0]


async def test_a_change_after_a_quiet_second_is_sent_at_once(ib, stream, messages, clock):
    await stream.start()
    clock.advance(1)
    sent = len(messages)

    ib.set_account_value("CashBalance", "10")

    assert len(messages) == sent + 1
    assert messages[-1]["cash"] == 10
    assert clock.sleeps == []


async def test_once_stopped_the_pnl_is_cancelled_and_nothing_more_is_sent(
    ib, stream, messages, clock
):
    await stream.start()
    clock.advance(1)

    stream.stop()
    ib.set_account_value("CashBalance", "10")

    assert ib.account_log[-1] == "-pnl DU815011"
    assert len(messages) == 1


async def test_an_account_ib_never_answers_for_is_unavailable(
    ib, stream, messages, caplog, quick_answers
):
    ib.account_unanswered = True

    await stream.start()

    assert messages[-1]["available"] is False
    [warning] = warnings(caplog)
    assert "the account" in warning


async def test_an_account_ib_fails_to_give_is_unavailable(ib, stream, messages, caplog):
    ib.account_error = ConnectionError("not allowed to read the account")

    await stream.start()

    assert messages[-1]["available"] is False
    [warning] = warnings(caplog)
    assert "not allowed to read the account" in warning


# Holdings


async def test_stocks_and_options_are_holdings_with_what_they_cost_and_are_worth(
    ib, stream, messages
):
    ib.set_holding(SPY, 10, market_price=700, average_cost=690)
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)

    await stream.start()

    stock, option = messages[-1]["positions"]
    assert stock == {
        "id": 756733,
        "symbol": "SPY",
        "sec_type": "STK",
        "underlying": "SPY",
        "expiry": None,
        "strike": None,
        "right": None,
        "qty": 10,
        "avg_price": 690,
        "cost": 6900,
        "market_value": 7000,
        "unrealized": 0.0,
        "unrealized_pct": 0.0,
        "realized": 0.0,
        "realized_pct": None,
    }
    # An option's average cost is per contract, its multiplier included
    assert option["symbol"] == "SPY"
    assert (option["expiry"], option["strike"], option["right"]) == ("20261106", 650, "C")
    assert (option["qty"], option["cost"], option["market_value"]) == (2, 600, 700)
    # Its price per share: the cost of a contract over the multiplier
    assert option["avg_price"] == 3


async def test_holdings_are_sorted_from_the_largest_market_value_down(ib, stream, messages):
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    ib.set_holding(SPY, 10, market_price=700, average_cost=690)
    ib.set_holding(ES, -1, market_price=1, average_cost=1)
    ib.holdings[ES.conId] = ib.holdings[ES.conId]._replace(marketValue=-50000)

    await stream.start()

    assert [row["symbol"] for row in messages[-1]["positions"]] == ["SPY", "SPY", "ES"]
    assert [row["qty"] for row in messages[-1]["positions"]] == [10, 2, -1]


async def test_a_short_holding_has_a_negative_quantity_and_its_pnl_over_what_it_cost(
    ib, stream, messages
):
    ib.set_holding(SPY, -10, market_price=700, average_cost=690)
    await stream.start()

    ib.set_pnl_single(SPY.conId, unrealized=-100, realized=20)
    await until(lambda: messages[-1]["positions"][0]["unrealized"] == -100)

    row = messages[-1]["positions"][0]
    assert row["qty"] == -10
    assert row["cost"] == -6900
    assert row["avg_price"] == 690
    assert row["unrealized_pct"] == pytest.approx(-100 / 6900 * 100)
    # No closing fill today to say what the closed shares cost: no %
    assert row["realized_pct"] is None


async def test_realized_pct_is_over_the_cost_of_the_shares_closed_not_the_one_still_held(
    ib, stream, messages
):
    # 100 shares bought at 18.00 and sold at 18.60 (+60), then 1 held at 18.93
    ib.kept_fills = [
        make_fill(SPY, "BOT", 100, 18.00, realized=0),
        make_fill(SPY, "SLD", 100, 18.60, realized=60),
    ]
    ib.set_holding(SPY, 1, market_price=18.17, average_cost=18.93)
    await stream.start()

    ib.set_pnl_single(SPY.conId, unrealized=-0.74, realized=60)
    await until(lambda: messages[-1]["positions"][0]["realized"] == 60)

    # 60 over the 1800 the closed shares cost: 3.33 %, not 60 / 18.93
    assert messages[-1]["positions"][0]["realized_pct"] == pytest.approx(60 / 1800 * 100)


async def test_the_pnl_of_a_holding_that_comes_after_it_is_asked_for_and_shown(
    ib, stream, messages
):
    await stream.start()

    ib.set_holding(SPY, 10, market_price=700, average_cost=690, unrealized=50)
    assert "+pnl DU815011 756733" in ib.account_log
    # Until IB streams its own, the portfolio's
    await until(lambda: messages[-1]["positions"] and messages[-1]["positions"][0]["unrealized"] == 50)

    ib.set_pnl_single(SPY.conId, unrealized=101.5, realized=12)
    await until(lambda: messages[-1]["positions"][0]["unrealized"] == 101.5)

    row = messages[-1]["positions"][0]
    assert row["realized"] == 12
    assert row["unrealized_pct"] == pytest.approx(101.5 / 6900 * 100)


async def test_a_field_ib_leaves_unset_doesnt_overwrite_what_was_there(ib, stream, messages):
    ib.set_holding(SPY, 10, market_price=700, average_cost=690)
    await stream.start()
    ib.set_pnl_single(SPY.conId, unrealized=101.5, realized=12)
    await until(lambda: messages[-1]["positions"][0]["unrealized"] == 101.5)

    ib.set_pnl_single(SPY.conId, unrealized=1.7976931348623157e308, realized=float("nan"))
    ib.set_pnl_single(SPY.conId, unrealized=102, realized=1.7976931348623157e308)
    await until(lambda: messages[-1]["positions"][0]["unrealized"] == 102)

    assert messages[-1]["positions"][0]["realized"] == 12


async def test_a_holding_that_is_closed_leaves_and_its_pnl_is_cancelled(ib, stream, messages):
    ib.set_holding(SPY, 10, market_price=700, average_cost=690)
    await stream.start()

    ib.set_holding(SPY, 0)
    await until(lambda: messages[-1]["positions"] == [])

    assert ib.account_log[-1] == "-pnl DU815011 756733"


async def test_an_account_with_no_holdings_has_an_empty_table(ib, stream, messages):
    await stream.start()

    assert messages[-1]["positions"] == []


async def test_the_pnl_of_a_holding_is_cancelled_when_stopped(ib, stream, messages):
    ib.set_holding(SPY, 10, market_price=700, average_cost=690)
    await stream.start()

    stream.stop()

    assert "-pnl DU815011 756733" in ib.account_log


async def test_when_ib_returns_the_holdings_are_asked_again(ib, stream, messages):
    ib.set_holding(SPY, 10, market_price=700, average_cost=690)
    await stream.start()
    ib.set_pnl_single(SPY.conId, unrealized=101.5, realized=12)
    await until(lambda: messages[-1]["positions"][0]["unrealized"] == 101.5)
    stream.interrupt()

    # Down: what was last heard stays, stale
    assert messages[-1]["stale"] is True
    assert messages[-1]["positions"][0]["unrealized"] == 101.5

    await stream.start()

    assert ib.account_log.count("+pnl DU815011 756733") == 2
    assert messages[-1]["stale"] is False
    # The new connection hasn't heard the P&L yet: the portfolio's
    assert messages[-1]["positions"][0]["unrealized"] == 0.0


# Open orders


async def test_every_applications_live_orders_are_shown_newest_first(ib, stream, messages):
    ib.open_orders = [
        make_trade(SPY, "BUY", 10, "LMT", limit=690, perm_id=10),
        make_trade(CALL, "SELL", 2, "LMT", limit=4.2, perm_id=30, status="PreSubmitted", tif="GTC"),
        make_trade(SPY, "SELL", 10, "MKT", perm_id=20, status="PendingSubmit"),
    ]

    await stream.start()

    orders = messages[-1]["orders"]
    assert [row["id"] for row in orders] == [30, 20, 10]
    assert orders[0] == {
        "id": 30,
        "con_id": 800650,
        "order_id": 0,
        "parent_id": None,
        "oca_group": None,
        "symbol": "SPY",
        "sec_type": "OPT",
        "underlying": "SPY",
        "expiry": "20261106",
        "strike": 650,
        "right": "C",
        "side": "SELL",
        "qty": 2,
        "remaining": 2,
        "type": "LMT",
        "limit": 4.2,
        "stop": None,
        "trail_amount": None,
        "trail_percent": None,
        "tif": "GTC",
        "status": "PreSubmitted",
        "modifiable": False,  # no client id: placed in TWS
        "resizable": False,
        "underlying_stop": None,
        "drawing_id": None,
        "waits_for": None,
    }


async def test_an_order_ib_repeats_in_its_answer_is_shown_once(ib, stream, messages):
    # ib_async appends a trade each time IB sends its openOrder while the request waits
    take = make_trade(SPY, "SELL", 2, "LMT", limit=65.59, perm_id=11, tif="GTC")
    stop = make_trade(SPY, "SELL", 2, "STP", stop=53.67, perm_id=12, status="PreSubmitted")
    ib.open_orders = [take, stop, take, stop, take, take]

    await stream.start()

    assert [row["id"] for row in messages[-1]["orders"]] == [12, 11]


async def test_of_two_trades_of_one_order_the_one_that_hears_its_status_is_kept(ib, stream, messages):
    # ib_async keeps one under the permId (orderId 0, never updated) and one under (client, orderId)
    stale = make_trade(SPY, "SELL", 2, "STP", stop=53.67, perm_id=12, status="PreSubmitted")
    live = make_trade(SPY, "SELL", 2, "STP", stop=53.67, perm_id=12, status="Cancelled")
    stale.order.orderId = 0
    live.order.orderId = 7
    ib.open_orders = [stale, live]

    await stream.start()

    assert messages[-1]["orders"] == []


async def test_a_partly_filled_order_carries_what_remains(ib, stream, messages):
    trade = make_trade(CALL, "SELL", 10, "LMT", limit=4.2, perm_id=5)
    trade.orderStatus.filled = 6
    ib.open_orders = [trade]

    await stream.start()

    assert messages[-1]["orders"][0]["remaining"] == 4


async def test_a_stop_and_a_stop_limit_have_their_prices_and_a_market_order_none(
    ib, stream, messages
):
    ib.open_orders = [
        make_trade(SPY, "SELL", 10, "STP", stop=680, perm_id=3),
        make_trade(SPY, "SELL", 10, "STP LMT", limit=679.5, stop=680, perm_id=2),
        make_trade(SPY, "BUY", 10, "MKT", perm_id=1),
    ]

    await stream.start()

    stop, stop_limit, market = messages[-1]["orders"]
    assert (stop["limit"], stop["stop"]) == (None, 680)
    assert (stop_limit["limit"], stop_limit["stop"]) == (679.5, 680)
    assert (market["limit"], market["stop"]) == (None, None)


async def test_an_order_is_modifiable_when_priced_and_this_connection_may_change_it(
    ib, stream, messages
):
    def order(perm_id, kind, client, order_id, **prices):
        trade = make_trade(SPY, "SELL", 1, kind, perm_id=perm_id, **prices)
        trade.order.clientId, trade.order.orderId = client, order_id
        return trade

    ib.open_orders = [
        order(1, "LMT", 11, 5, limit=700),
        order(2, "STP", 11, 6, stop=680),
        order(3, "MKT", 11, 7),
        order(4, "STP LMT", 11, 8, limit=679, stop=680),
        order(5, "LMT", 99, 9, limit=700),
        order(6, "LMT", 0, 0, limit=700),
    ]

    await stream.start()

    assert {row["id"]: row["modifiable"] for row in messages[-1]["orders"]} == {
        1: True, 2: True, 3: False, 4: True, 5: False, 6: False,
    }


async def test_the_master_client_may_change_the_orders_of_others(ib, clock, messages):
    stream = AccountStream(ib, now=clock.now, sleep=clock.sleep, client_id=lambda: 0)
    stream.add(messages.append)
    other = make_trade(SPY, "SELL", 1, "LMT", limit=700, perm_id=1)
    other.order.clientId, other.order.orderId = 99, 5
    ib.open_orders = [other]

    await stream.start()

    assert messages[-1]["orders"][0]["modifiable"] is True


async def test_a_trailing_stop_has_its_current_stop_and_how_far_it_trails(ib, stream, messages):
    by_amount = make_trade(CALL, "SELL", 1, "TRAIL", stop=0.25, perm_id=5)
    by_amount.order.trailStopPrice = 1.74
    by_percent = make_trade(CALL, "SELL", 1, "TRAIL", perm_id=4, status="PreSubmitted")
    by_percent.order.trailingPercent = 2.0
    ib.open_orders = [by_amount, by_percent]

    await stream.start()

    amount, percent = messages[-1]["orders"]
    assert (amount["stop"], amount["limit"]) == (1.74, None)
    assert (amount["trail_amount"], amount["trail_percent"]) == (0.25, None)
    # No stop price yet (IB hasn't worked one out), and a percent for the distance
    assert (percent["stop"], percent["trail_amount"], percent["trail_percent"]) == (None, None, 2.0)


async def test_the_children_of_a_bracket_are_orders_like_the_rest(ib, stream, messages):
    ib.open_orders = [
        make_trade(SPY, "BUY", 10, "LMT", limit=690, perm_id=100),
        make_trade(SPY, "SELL", 10, "LMT", limit=700, perm_id=101, status="PreSubmitted"),
        make_trade(SPY, "SELL", 10, "STP", stop=680, perm_id=102, status="PreSubmitted"),
    ]

    await stream.start()

    assert [(row["id"], row["type"]) for row in messages[-1]["orders"]] == [
        (102, "STP"),
        (101, "LMT"),
        (100, "LMT"),
    ]


async def test_a_cancelled_or_filled_order_is_not_shown(ib, stream, messages):
    ib.open_orders = [
        make_trade(SPY, limit=690, perm_id=1),
        make_trade(SPY, limit=691, perm_id=2, status="Cancelled"),
        make_trade(SPY, limit=692, perm_id=3, status="Filled"),
    ]

    await stream.start()

    assert [row["id"] for row in messages[-1]["orders"]] == [1]


async def test_an_order_of_another_account_is_not_shown(ib, stream, messages):
    ib.open_orders = [make_trade(SPY, limit=690, perm_id=1, account="DU999999")]

    await stream.start()

    assert messages[-1]["orders"] == []


async def test_orders_are_asked_for_again_so_other_applications_appear_and_go(
    ib, stream, messages
):
    await stream.start()
    assert messages[-1]["orders"] == []

    ib.open_orders = [make_trade(SPY, limit=690, perm_id=1)]
    await until(lambda: [row["id"] for row in messages[-1]["orders"]] == [1])

    ib.open_orders = []
    await until(lambda: messages[-1]["orders"] == [])


async def test_while_ib_is_down_orders_are_not_asked_for_and_stay_stale(ib, stream, messages):
    ib.open_orders = [make_trade(SPY, limit=690, perm_id=1)]
    await stream.start()

    stream.interrupt()
    asked = ib.open_orders_requests
    ib.open_orders = []
    await asyncio.sleep(0.1)

    assert ib.open_orders_requests == asked
    assert messages[-1]["stale"] is True
    assert [row["id"] for row in messages[-1]["orders"]] == [1]


async def test_when_ib_returns_the_orders_are_asked_again(ib, stream, messages):
    ib.open_orders = [make_trade(SPY, limit=690, perm_id=1)]
    await stream.start()
    stream.interrupt()
    ib.open_orders = [make_trade(SPY, limit=691, perm_id=2)]

    await stream.start()

    assert [row["id"] for row in messages[-1]["orders"]] == [2]
    assert messages[-1]["stale"] is False


async def test_orders_ib_never_answers_for_are_empty_and_warned_of(
    ib, stream, messages, caplog, quick_answers
):
    ib.account_unanswered = False
    ib.open_orders_unanswered = True

    await stream.start()

    assert messages[-1]["available"] is True
    assert messages[-1]["orders"] == []
    assert any("open orders" in warning for warning in warnings(caplog))


async def test_a_future_of_cme_group_in_usd_carries_its_continuous_future(
    ib, stream, messages
):
    ib.set_holding(ES, 1, market_price=6000, average_cost=300000)
    ib.open_orders = [make_trade(ES, limit=6000, perm_id=1)]

    await stream.start()

    assert messages[-1]["positions"][0]["underlying"] == "ES1!"
    assert messages[-1]["orders"][0]["underlying"] == "ES1!"


async def test_any_other_future_has_no_ticker_to_load(ib, stream, messages):
    ib.set_holding(FDAX, 1, market_price=19000, average_cost=950000)
    ib.open_orders = [make_trade(FDAX, limit=19000, perm_id=1)]

    await stream.start()

    assert messages[-1]["positions"][0]["underlying"] is None
    assert messages[-1]["orders"][0]["underlying"] is None


# Today's trades


async def test_the_days_fills_are_a_row_per_instrument_with_their_averages_and_net(
    ib, stream, messages
):
    ib.kept_fills = [
        make_fill(SPY, "BOT", 60, 41.00, realized=0),
        make_fill(SPY, "BOT", 40, 42.90, realized=0),
        make_fill(SPY, "SLD", 100, 40.91, realized=-87),
        make_fill(CALL, "BOT", 1, 1.98),
        make_fill(CALL, "SLD", 1, 3.56, realized=156),
    ]

    await stream.start()

    spy, call = messages[-1]["trades"]
    assert spy == {
        "id": 756733,
        "symbol": "SPY",
        "sec_type": "STK",
        "underlying": "SPY",
        "expiry": None,
        "strike": None,
        "right": None,
        "buys": 100,
        "sells": 100,
        "net": 0,
        "avg_buy": pytest.approx(41.76),
        "avg_sell": 40.91,
        "realized": -87,
    }
    # An option's price is the fill's, per share
    assert (call["avg_buy"], call["avg_sell"], call["realized"]) == (1.98, 3.56, 156)


async def test_a_side_with_no_fills_has_no_average_and_a_report_not_here_yet_no_pnl(
    ib, stream, messages
):
    ib.kept_fills = [make_fill(SPY, "BOT", 2, 690)]

    await stream.start()

    row = messages[-1]["trades"][0]
    assert (row["buys"], row["sells"], row["net"]) == (2, 0, 2)
    assert (row["avg_buy"], row["avg_sell"], row["realized"]) == (690, None, None)


async def test_other_accounts_and_other_days_fills_are_left_out(ib, stream, messages):
    ib.kept_fills = [
        make_fill(SPY, account="DU999999"),
        make_fill(CALL, time=NOW - timedelta(days=1)),
        make_fill(ES),
    ]

    await stream.start()

    assert [row["symbol"] for row in messages[-1]["trades"]] == ["ES"]
    assert messages[-1]["trades"][0]["underlying"] == "ES1!"


async def test_a_new_fill_and_its_report_arrive_with_the_next_poll(ib, stream, messages, clock):
    ib.kept_fills = [make_fill(SPY, "BOT", 1, 690)]
    await stream.start()
    ib.kept_fills = [make_fill(SPY, "BOT", 1, 690, exec_id="a"), make_fill(SPY, "SLD", 1, 691, realized=1)]

    await until(lambda: messages[-1]["trades"] and messages[-1]["trades"][0]["sells"] == 1)

    assert messages[-1]["trades"][0]["realized"] == 1


async def test_executions_ib_never_answers_for_keep_the_last_rows_and_are_warned_of(
    ib, stream, messages, caplog, quick_answers
):
    ib.kept_fills = [make_fill(SPY, "BOT", 1, 690)]
    await stream.start()
    ib.executions_unanswered = True

    await stream._poll_trades_once()

    assert messages[-1]["trades"][0]["buys"] == 1
    assert any("executions" in warning for warning in warnings(caplog))


# Refreshing the orders after an endpoint answered (spec 52, ticket 04)


async def test_a_refresh_in_the_background_asks_for_the_orders_without_being_awaited(ib, stream):
    ib.accounts = ["DU815011"]
    await stream.start()
    asked = ib.open_orders_requests

    stream.refresh_orders_soon()

    await until(lambda: ib.open_orders_requests > asked)
    await until(lambda: stream._refreshing is None)


async def test_a_refresh_asked_for_while_one_runs_makes_it_run_once_more(ib, stream):
    ib.accounts = ["DU815011"]
    await stream.start()
    asked = ib.open_orders_requests
    ib.open_orders_unanswered = True

    stream.refresh_orders_soon()
    await until(lambda: ib.open_orders_requests == asked + 1)
    stream.refresh_orders_soon()
    stream.refresh_orders_soon()

    assert ib.open_orders_requests == asked + 1  # one at a time
    assert stream._refresh_again


async def test_an_error_in_a_background_refresh_is_logged_not_raised(ib, stream, caplog):
    ib.accounts = ["DU815011"]
    await stream.start()

    async def broken():
        raise RuntimeError("boom")

    stream.refresh_orders = broken
    stream.refresh_orders_soon()
    await until(lambda: stream._refreshing is None)

    assert "Refreshing the orders failed" in caplog.text


async def test_stopping_cancels_a_refresh_in_flight(ib, stream):
    ib.accounts = ["DU815011"]
    await stream.start()
    ib.open_orders_unanswered = True
    stream.refresh_orders_soon()
    await until(lambda: ib.open_orders_requests > 1)
    task = stream._refreshing

    stream.stop()
    await asyncio.sleep(0)

    assert task.cancelled() or task.done()
    assert stream._refreshing is None


# This client's own orders, as IB reports them (spec 52, ticket 05)


def own_order(ib, quantity: int = 1):
    from ib_async import Order

    trade = ib.rest(
        SPY, Order(action="BUY", totalQuantity=quantity, orderType="LMT", lmtPrice=1.0, permId=5)
    )
    # What the 5 s poll asks IB for finds it too
    ib.open_orders.append(trade)
    return trade


async def test_a_status_event_of_an_own_order_sends_the_account_within_a_fifth_of_a_second(
    ib, stream, messages, clock
):
    ib.accounts = ["DU815011"]
    await stream.start()
    sent = len(messages)
    trade = own_order(ib)

    ib.orderStatusEvent.emit(trade)
    await until(lambda: len(messages) == sent + 1)

    assert [row["id"] for row in messages[-1]["orders"]] == [5]
    assert clock.sleeps == [account.ORDER_SEND_EVERY_SECONDS]


async def test_a_burst_of_statuses_is_one_message(ib, stream, messages):
    ib.accounts = ["DU815011"]
    await stream.start()
    sent = len(messages)
    legs = [own_order(ib) for _ in range(3)]
    for leg in legs:
        leg.order.permId = 0
    legs[0].order.permId, legs[1].order.permId, legs[2].order.permId = 5, 6, 7

    for leg in legs:
        ib.openOrderEvent.emit(leg)
        ib.orderStatusEvent.emit(leg)
    await until(lambda: len(messages) > sent)
    await asyncio.sleep(0.05)

    assert len(messages) == sent + 1
    assert len(messages[-1]["orders"]) == 3


async def test_a_cancelled_own_order_leaves_the_list_at_once(ib, stream, messages):
    ib.accounts = ["DU815011"]
    trade = own_order(ib)
    await stream.start()
    assert [row["id"] for row in messages[-1]["orders"]] == [5]
    trade.orderStatus.status = "Cancelled"
    ib.orderStatusEvent.emit(trade)
    await until(lambda: messages[-1]["orders"] == [])


async def test_an_order_of_another_application_comes_with_the_poll_and_stays_through_events(
    ib, stream, messages
):
    from ib_async import Order

    ib.accounts = ["DU815011"]
    await stream.start()
    outside = make_trade(SPY, order_type="LMT", limit=1.0, perm_id=9)
    outside.order.clientId = 99
    ib.open_orders.append(outside)

    await stream.refresh_orders()
    await until(lambda: [r["id"] for r in messages[-1]["orders"]] == [9])
    trade = own_order(ib)
    ib.orderStatusEvent.emit(trade)

    await until(lambda: sorted(r["id"] for r in messages[-1]["orders"]) == [5, 9])


async def test_once_stopped_the_orders_events_are_not_listened_to(ib, stream, messages):
    ib.accounts = ["DU815011"]
    await stream.start()
    stream.stop()
    sent = len(messages)

    ib.orderStatusEvent.emit(own_order(ib))
    await asyncio.sleep(0.05)

    assert len(messages) == sent


async def test_upstream_pause_preserves_account_and_resumes_polling(ib, stream, messages, clock):
    await stream.start()
    count = ib.open_orders_requests
    ib.upstream_available = False
    stream.interrupt()
    assert messages[-1]["stale"]
    await stream.refresh_orders()
    assert ib.open_orders_requests == count
    ib.upstream_available = True
    stream.resume()
    await asyncio.sleep(0)
    clock.advance(account.ORDERS_POLL_SECONDS)
    await until(lambda: ib.open_orders_requests > count and not messages[-1]["stale"])
    stream.stop()
