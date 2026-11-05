"""The account: its header, from IB's account values and P&L of the day."""

import pytest
from conftest import until, warnings

from src.account import AccountStream


@pytest.fixture
def messages():
    """The account messages heard, in order."""
    return []


@pytest.fixture
def stream(ib, clock, messages):
    stream = AccountStream(ib, now=clock.now, sleep=clock.sleep)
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
        "daily_pnl": 25.76,
        # 25.76 over what the day started with: 2576.40 - 25.76
        "daily_pnl_pct": pytest.approx(1.00994, abs=1e-5),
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
