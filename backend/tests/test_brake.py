"""The Trading Brake (spec 80, ADR 0040): what the day has, what it refuses,
and that in LIVE it isn't loosened the same day."""

import time
from datetime import datetime, timedelta

import pytest
from conftest import NOW, make_fill
from ib_async import Stock
from test_orders import SPY, open_long, paper_account, preview, with_trading
from test_waiting_open import place as place_waiting

from src.brake import Day, Rules, clock_of, day_of, strictest
from src.models import ET
from src.trade_journal import DayTrade

QQQ = Stock("QQQ", "SMART", "USD", conId=320227571)
TRADING = {
    "order_budget_percent": 10.0,
    "daily_loss_percent": 50.0,
    "order_sl_percent": 1.0,
    "order_tp_percent": 2.0,
}
T0 = datetime(2026, 12, 30, 11, 0, tzinfo=ET)


# --- What the day has ---------------------------------------------------------


def closed(*pnls, risk=None, every=1):
    """Trades closed a minute apart from 11:00 ET."""
    return [DayTrade(T0 + timedelta(minutes=i * every), pnl, risk) for i, pnl in enumerate(pnls)]


def day(trades, rules=None, now=None, opened=0, waiting=0) -> Day:
    return day_of(trades, opened, waiting, rules or Rules(3, 30), now or T0 + timedelta(minutes=5))


@pytest.mark.parametrize(
    ("pnls", "losses"),
    [
        ((), 0),
        ((-1, -1), 2),
        ((-1, 5, -1), 1),
        ((-1, 0, -1), 2),  # a Scratch neither adds nor ends it
        ((-1, None, -1), 2),  # nor one whose P&L never came
        ((-1, -1, 5), 0),
    ],
)
def test_the_losses_in_a_row(pnls, losses):
    assert day(closed(*pnls)).losses == losses


@pytest.mark.parametrize(("pnl", "losses"), [(-10, 0), (-10.5, 1), (10, 0)])
def test_within_a_tenth_of_r_is_a_scratch(pnl, losses):
    assert day(closed(pnl, risk=100)).losses == losses


def test_the_pause_runs_from_the_close_of_the_last_loss():
    found = day(closed(-1, -1, -1))

    assert (found.paused_until, found.paused_after) == (T0 + timedelta(minutes=32), 3)
    assert day(closed(-1, -1)).paused_until is None
    assert day(closed(-1, -1, -1), now=T0 + timedelta(minutes=32)).paused_until is None


def test_after_the_pause_one_more_loss_starts_another():
    trades = closed(-1, -1, -1, -1, every=40)

    after_third = T0 + timedelta(minutes=80 + 30)
    assert day(trades[:3], now=after_third).paused_until is None
    assert day(trades, now=T0 + timedelta(minutes=121)).paused_until == T0 + timedelta(minutes=150)


def test_a_winner_ends_the_streak_and_not_the_pause_under_way():
    found = day(closed(-1, -1, -1, 9))

    assert found.losses == 0
    assert (found.paused_until, found.paused_after) == (T0 + timedelta(minutes=32), 3)


def test_two_that_close_at_once_are_two():
    assert day([DayTrade(T0, -1, None)] * 3).paused_until is not None


def test_a_pause_ends_at_midnight():
    late = [DayTrade(datetime(2026, 12, 30, 23, 50, tzinfo=ET), -1, None)] * 3
    found = day(late, now=datetime(2026, 12, 30, 23, 55, tzinfo=ET))
    assert found.paused_until == datetime(2026, 12, 31, tzinfo=ET)


def test_with_the_rule_off_there_is_no_pause():
    assert day(closed(-1, -1, -1), rules=Rules(None, 30, 5)).paused_until is None


def test_its_end_is_told_as_the_first_minute_it_is_over():
    assert clock_of(datetime(2026, 12, 30, 11, 42, tzinfo=ET)) == "11:42 ET"
    assert clock_of(datetime(2026, 12, 30, 11, 41, 1, tzinfo=ET)) == "11:42 ET"


@pytest.mark.parametrize(
    ("a", "b", "strict"),
    [
        (Rules(3, 30, 5), Rules(4, 20, 9), Rules(3, 30, 5)),
        (Rules(3, 30, 5), Rules(2, 60, 4), Rules(2, 60, 4)),
        (Rules(3, 30, 5), Rules(None, 10, None), Rules(3, 30, 5)),
        (Rules(None, 30), Rules(3, 10), Rules(3, 10)),  # the minutes of a rule that was off don't hold
    ],
)
def test_the_strictest_of_two(a, b, strict):
    assert strictest(a, b) == strict


# --- Through the API ----------------------------------------------------------


@pytest.fixture
def app(serve, ports, ib):
    paper_account(ib, "100000", "100000")
    ib.accounts = ["DU815011"]
    port = ports.listen()

    def start(**config):
        return serve(port, **(TRADING | config))

    return start


def fill(contract, exec_id, side, shares, price, realized=0.0, at=NOW, perm_id=0):
    made = make_fill(contract, side, shares, price, realized, time=at, exec_id=exec_id)
    made.commissionReport.commission = 1.0
    made.execution.permId = perm_id
    made.execution.acctNumber = ""
    return made


def heard(client, ib, *fills):
    def send():
        for one in fills:
            ib.kept_fills.append(one)
            ib.execDetailsEvent.emit(None, one)

    client.portal.call(send)


def lose(client, ib, name, realized=-50.0, at=NOW, contract=QQQ):
    """A trade of its own, bought and sold: two orders."""
    n = abs(hash(name)) % 10**6
    heard(
        client, ib,
        fill(contract, f"{name}.1.01", "BOT", 10, 600, at=at, perm_id=n),
        fill(contract, f"{name}.2.01", "SLD", 10, 595, realized=realized, at=at, perm_id=n + 1),
    )  # fmt: skip


def brake_of(client):
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "watch_account"})
        while (message := ws.receive_json())["type"] != "brake":
            pass
        return message


def wait_brake(client, timeout=5.0, **wanted):
    end = time.monotonic() + timeout
    while True:
        message = brake_of(client)
        if all(message[key] == value for key, value in wanted.items()):
            return message
        assert time.monotonic() < end, message
        time.sleep(0.02)


def answered(client, ib):
    """The day's executions are in: Opens are judged."""
    with_trading(ib, client)
    end = time.monotonic() + 5
    while "can't be checked" in str(preview(client).json().get("error")):
        assert time.monotonic() < end
        time.sleep(0.02)


def test_off_it_refuses_nothing(app, ib):
    with app() as client:
        answered(client, ib)
        for n in range(4):
            lose(client, ib, f"a{n}")
        wait_brake(client, losses=4, opens=4)

        assert open_long(client).status_code == 200


def test_the_streak_pauses_the_opens_until_its_minutes_pass(app, ib, clock):
    with app(brake_losing_streak=2, brake_pause_minutes=30) as client:
        answered(client, ib)
        lose(client, ib, "a", at=clock.now())
        wait_brake(client, losses=1)
        assert preview(client).status_code == 200
        lose(client, ib, "b", at=clock.now())
        wait_brake(client, losses=2)

        refused = open_long(client)
        assert refused.status_code == 409
        assert "after 2 losses in a row; order not sent" in refused.json()["error"]
        assert ib.placed == []

        clock.advance(31 * 60)
        assert open_long(client).status_code == 200


def test_a_close_is_never_refused(app, ib, clock):
    with app(brake_losing_streak=1, brake_max_opens=1) as client:
        answered(client, ib)
        client.portal.call(lambda: ib.set_holding(SPY, 10, market_price=100, average_cost=100))
        lose(client, ib, "a", at=clock.now())
        wait_brake(client, losses=1)

        assert open_long(client).status_code == 409
        closed = client.post(f"/api/close/{SPY.conId}", json={"quantity": 10, "half": False})
        assert closed.status_code == 200, closed.text
        assert ib.placed[-1][1].action == "SELL"


def test_an_order_filled_in_pieces_is_one_open_and_adding_is_another(app, ib):
    with app(brake_max_opens=2) as client:
        answered(client, ib)
        heard(
            client, ib,
            fill(QQQ, "a.1.01", "BOT", 5, 600, perm_id=7),
            fill(QQQ, "a.2.01", "BOT", 5, 600, perm_id=7),
        )  # fmt: skip
        wait_brake(client, opens=1)
        assert preview(client).status_code == 200

        heard(client, ib, fill(QQQ, "a.3.01", "BOT", 5, 590, perm_id=8))
        wait_brake(client, opens=2)
        assert open_long(client).json()["error"] == "Max opens per day reached (2 of 2); order not sent"


def test_an_entry_not_filled_yet_holds_a_place(app, ib):
    with app(brake_max_opens=1) as client:
        answered(client, ib)
        assert open_long(client).status_code == 200
        wait_brake(client, opens=0, waiting=1)

        refused = open_long(client)
        assert refused.json()["error"] == "Max opens per day reached (0 of 1, 1 waiting); order not sent"

        ib.my_trades[0].orderStatus.status = "Cancelled"
        wait_brake(client, waiting=0)
        assert open_long(client).status_code == 200


def test_what_was_done_yesterday_doesnt_count(app, ib, clock):
    with app(brake_losing_streak=1, brake_max_opens=1) as client:
        answered(client, ib)
        lose(client, ib, "a", at=NOW - timedelta(days=1))
        end = time.monotonic() + 5
        while not client.get("/api/trading-journal").json()["trades"]:
            assert time.monotonic() < end
        wait_brake(client, losses=0, opens=0)
        assert open_long(client).status_code == 200


def test_a_close_without_its_pnl_is_waited_for_and_then_skipped(app, ib, clock):
    with app(brake_losing_streak=1) as client:
        answered(client, ib)
        lose(client, ib, "a", realized=None, at=clock.now())
        wait_brake(client, opens=1)
        assert "waiting for the P&L" in open_long(client).json()["error"]

        clock.advance(31)
        assert open_long(client).status_code == 200


def test_nothing_opens_until_the_days_executions_are_in(app, ib):
    with app(brake_max_opens=5) as client:
        answered(client, ib)
        app_journal = client.app.state.brake.journal
        app_journal.interrupt()

        refused = open_long(client)
        assert refused.status_code == 409
        assert "waiting for today's executions" in refused.json()["error"]


@pytest.mark.parametrize(
    ("config", "reason"),
    [({"brake_losing_streak": 1}, "losing_streak"), ({"brake_max_opens": 1}, "open_limit")],
)
def test_the_waiting_entries_are_cancelled(app, ib, clock, config, reason):
    with app(**config) as client, client.websocket_connect("/ws") as ws:
        answered(client, ib)
        assert place_waiting(client).status_code == 200
        lose(client, ib, "a", at=clock.now())

        while (message := ws.receive_json())["type"] != "entry_cancelled":
            pass
        assert message["reason"] == reason
        assert [o.orderId for o in ib.cancelled] == [ib.my_trades[0].order.orderId]


def test_one_partly_filled_is_left(app, ib, clock):
    with app(brake_losing_streak=1) as client:
        answered(client, ib)
        assert place_waiting(client).status_code == 200
        ib.my_trades[0].orderStatus.filled = 1
        lose(client, ib, "a", at=clock.now())
        wait_brake(client, losses=1)
        time.sleep(0.2)
        assert ib.cancelled == []


def test_a_pending_entry_grows_at_the_most_of_opens_and_not_in_a_pause(app, ib, clock):
    with app(brake_max_opens=1, brake_losing_streak=1) as client:
        answered(client, ib)
        assert open_long(client).status_code == 200
        wait_brake(client, waiting=1)
        brake = client.app.state.brake
        client.portal.call(brake.refuse_growing)  # raises nothing

        lose(client, ib, "a", at=clock.now())
        wait_brake(client, losses=1)
        with pytest.raises(Exception, match="Paused until"):
            client.portal.call(brake.refuse_growing)


# --- Loosening ----------------------------------------------------------------


def put(client, **overrides):
    assert client.put("/api/settings", json=overrides).status_code == 204


def rules(client):
    return tuple(brake_of(client)["rules"].values())


@pytest.fixture
def live(ib, app):
    # Before the app: a live account's id has no D
    ib.accounts = ["U815011"]
    return app


def test_in_live_tighter_applies_at_once_and_looser_the_next_day(live, ib, clock):
    with live(brake_losing_streak=3) as client:
        wait_brake(client, mode="live")
        put(client, brake_losing_streak=2)
        assert rules(client) == (2, 30, None)

        put(client, brake_losing_streak=5, brake_max_opens=4)
        assert rules(client) == (2, 30, 4)
        # What was chosen is what is shown as chosen
        assert client.get("/api/settings").json()["effective"]["brake_losing_streak"] == 5
        put(client, brake_losing_streak=None)
        assert rules(client) == (2, 30, 4)

        clock.advance(24 * 3600)
        assert rules(client) == (None, 30, None)


def test_a_restart_or_the_environment_doesnt_loosen_it_either(live, ib):
    with live(brake_losing_streak=3) as client:
        wait_brake(client, mode="live")
        put(client, brake_losing_streak=9)
    with live(brake_losing_streak=9) as client:
        wait_brake(client, mode="live")
        assert rules(client)[0] == 3


def test_in_paper_everything_applies_at_once(app, ib):
    with app(brake_losing_streak=3) as client:
        wait_brake(client, mode="paper")
        put(client, brake_losing_streak=1)
        assert rules(client)[0] == 1
        put(client, brake_losing_streak=8)
        assert rules(client)[0] == 8


def test_what_is_tried_in_paper_neither_loosens_nor_tightens_live(app, ib):
    with app(brake_losing_streak=3) as client:
        wait_brake(client, mode="paper")
        put(client, brake_losing_streak=1)
        put(client, brake_losing_streak=8)
    ib.accounts = ["U815011"]
    with app(brake_losing_streak=3) as client:
        wait_brake(client, mode="live")
        assert rules(client)[0] == 3
        put(client)
        assert rules(client)[0] == 3


def test_with_no_account_it_is_as_in_live(serve, ports, ib):
    ib.connected = False
    with serve(ports.free(), brake_max_opens=3) as client:
        put(client, brake_max_opens=9)
        message = brake_of(client)
    assert (message["mode"], message["rules"]["brake_max_opens"]) == (None, 3)


@pytest.mark.parametrize("value", [0, 1.5, "3", 1001])
def test_a_value_that_makes_no_sense_is_refused(serve, ports, value):
    with serve(ports.free()) as client:
        answer = client.put("/api/settings", json={"brake_max_opens": value})
    assert (answer.status_code, answer.json()["field"]) == (422, "brake_max_opens")


# --- The popups ---------------------------------------------------------------


def next_notice(ws):
    while (message := ws.receive_json())["type"] != "brake_notice":
        pass
    return message


def test_the_pause_and_the_last_open_are_told_once(app, ib, clock):
    with app(brake_losing_streak=1, brake_max_opens=2) as client:
        answered(client, ib)
        wait_brake(client)
        with client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "watch_account"})
            time.sleep(0.1)
            lose(client, ib, "a", at=clock.now())
            paused = next_notice(ws)
            assert (paused["event"], paused["text"].endswith(": 1 loss")) == ("paused", True)

            heard(client, ib, fill(QQQ, "z.1.01", "BOT", 5, 600, perm_id=99))
            spent = next_notice(ws)
            assert spent["text"] == "Max opens per day reached (2 of 2): no more Opens today"


def test_a_pause_under_way_at_the_start_holds_and_isnt_news(app, ib, clock):
    with app(brake_losing_streak=1) as client:
        answered(client, ib)
        lose(client, ib, "a", at=clock.now())
        wait_brake(client, losses=1)
    with app(brake_losing_streak=1) as client:
        with client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "watch_account"})
            with_trading_again(client)
            assert "Paused until" in open_long(client).json()["error"]
            time.sleep(0.3)
            client.portal.call(ib.set_daily_pnl, -77.0)
            while (message := ws.receive_json()).get("daily_pnl") != -77.0:
                assert message["type"] != "brake_notice"


def with_trading_again(client):
    end = time.monotonic() + 5
    while "Paused" not in str(preview(client).json().get("error")):
        assert time.monotonic() < end, preview(client).json()
        time.sleep(0.02)
