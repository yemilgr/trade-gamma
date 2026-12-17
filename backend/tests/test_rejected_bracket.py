"""An Open one of whose orders IB turns down before it takes the entry is
refused at once, and leaves nothing in TWS (spec 25, ADR 0006)."""

import threading

import pytest
from ib_async import Order
from test_orders import (
    SPY,
    TRADING,
    open_long,
    paper_account,
    refusal,
    wait_for,
    with_trading,
)
from test_rejections import next_notice
from test_underlying_stop import TRADING as OPTIONS
from test_underlying_stop import place, ready

from src import answers, sent_bracket

# What IB answered in PAPER on 2026-12-17
NO_CONDITIONS = (148, "Conditional submission of orders is not supported for this type.")
UNDONE = "Nothing was opened: the rest of the order was cancelled"


@pytest.fixture
def client(serve, ports, ib):
    """Opens whose entry IB leaves without a status."""
    ib.order_status = "PendingSubmit"
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        yield client


def ids(orders) -> list[int]:
    return [order.orderId for order in orders]


def sent(ib) -> list[Order]:
    return [order for _, order in ib.placed]


class Opening:
    """An Open being sent, IB yet to answer it."""

    def __init__(self, client, ib):
        self.client, self.ib = client, ib
        self.answers = []
        before = len(ib.placed)
        self.thread = threading.Thread(target=lambda: self.answers.append(open_long(client)))
        self.thread.start()
        wait_for(lambda: len(ib.placed) == before + 3)
        self.entry, self.stop, self.target = ib.my_trades[-3:]

    def ib_says(self, *events):
        """What IB sends at once: (trade, status, filled) or (trade, code, text)."""

        def say():
            for trade, what, more in events:
                if isinstance(what, int):
                    self.ib.errorEvent.emit(trade.order.orderId, what, more, SPY)
                else:
                    trade.orderStatus.status, trade.orderStatus.filled = what, more
                    trade.statusEvent.emit(trade)

        self.client.portal.call(say)

    def answer(self):
        self.thread.join(5)
        return self.answers[0]

    def refusal(self, sent: bool = False) -> str:
        """The reason; `sent` as the page is told, to not let it be sent again."""
        response = self.answer()
        assert response.status_code == 409
        assert response.json().get("sent", False) is sent
        return response.json()["error"]


def test_a_rejected_stop_refuses_the_open_and_cancels_all_of_it(client, ib):
    ib.placement_errors["STP"] = NO_CONDITIONS

    assert refusal(client) == (
        "IB rejected the stop loss of SPY: Conditional submission of orders is not "
        f"supported for this type. {UNDONE}"
    )
    # The rejected one too: TWS keeps its row. The entry first
    assert ids(ib.cancelled) == ids(sent(ib))
    assert len(ib.cancelled) == 3


def test_a_rejected_take_profit_does_too(serve, ports, ib):
    ib.order_status = "PendingSubmit"
    ib.placement_errors["LMT"] = (110, "The price does not conform to the minimum price variation")
    paper_account(ib)
    with serve(ports.listen(), **TRADING, order_type="MKT") as client:
        with_trading(ib, client)

        error = refusal(client)

    assert error.startswith("IB rejected the take profit of SPY: The price does not conform")
    assert len(ib.cancelled) == 3


def test_a_leg_turned_down_without_an_error_refuses_with_its_status(client, ib):
    ib.rejects_types = {"STP"}

    assert refusal(client) == f"IB rejected the stop loss of SPY (Inactive). {UNDONE}"


@pytest.mark.parametrize(
    "kind, body, name, count",
    [
        ("STP", {}, "stop loss", 3),
        ("MKT", {"underlying_stop": 396.0}, "underlying stop", 2),
    ],
)
def test_a_rejected_leg_of_an_option_does_too(serve, ports, ib, kind, body, name, count):
    with serve(ports.listen(), **OPTIONS, opt_sl_percent=20.0) as client:
        ready(ib, client)
        ib.order_status = "PendingSubmit"
        ib.placement_errors[kind] = NO_CONDITIONS

        response = place(client, **body)

    assert response.status_code == 409
    assert response.json()["error"].startswith(f"IB rejected the {name} of TSLA: Conditional")
    assert ids(ib.cancelled) == ids(sent(ib))
    assert len(ib.cancelled) == count


def test_the_refusal_is_the_only_place_that_tells_it(client, ib):
    ib.placement_errors["STP"] = NO_CONDITIONS
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        refusal(client)
        other = ib.rest(SPY, Order(action="BUY", totalQuantity=1, orderType="LMT"))
        client.portal.call(ib.errorEvent.emit, other.order.orderId, 201, "another order", SPY)

        assert next_notice(ws)["message"] == "another order"


def test_after_a_refusal_the_next_open_is_sent(client, ib):
    ib.placement_errors["STP"] = NO_CONDITIONS
    refusal(client)
    ib.placement_errors.clear()
    ib.order_status = "Submitted"

    assert open_long(client).status_code == 200


def test_the_reason_can_come_after_the_status_but_is_never_a_cancels_answer(client, ib):
    ib.ignores_cancels = True
    opening = Opening(client, ib)

    opening.ib_says((opening.stop, "Inactive", 0))
    wait_for(lambda: ib.cancelled)
    opening.ib_says(
        (opening.stop, 10147, "OrderId that needs to be cancelled is not found"),
        (opening.stop, 201, "Order rejected - reason: margin."),
    )

    assert opening.refusal().startswith(
        "IB rejected the stop loss of SPY: Order rejected - reason: margin. Nothing was opened"
    )


@pytest.mark.parametrize("code", [399, 2109, 10167])
def test_a_warning_on_a_leg_is_not_a_rejection(client, ib, code):
    opening = Opening(client, ib)

    opening.ib_says((opening.stop, code, "Order Message: warning"))
    client.portal.call(ib.accept)

    assert opening.answer().status_code == 200
    assert ib.cancelled == []


def test_an_entry_that_filled_meanwhile_keeps_what_protects_it(client, ib):
    opening = Opening(client, ib)

    opening.ib_says((opening.target, 201, "Order rejected"), (opening.entry, "Filled", 2))

    assert opening.refusal(sent=True) == (
        "IB rejected the take profit of SPY: Order rejected. The entry filled meanwhile "
        "(2 of 2): the position is OPEN without its take profit; its stop loss stays"
    )
    assert ib.cancelled == []


def test_an_entry_partly_filled_keeps_working(client, ib):
    opening = Opening(client, ib)

    opening.ib_says((opening.entry, "Submitted", 1), (opening.stop, 201, "Order rejected"))

    assert opening.refusal(sent=True) == (
        "IB rejected the stop loss of SPY: Order rejected. The entry filled meanwhile "
        "(1 of 2, the rest still working): the position is OPEN without its stop loss; "
        "its take profit stays"
    )
    assert ib.cancelled == []


def test_an_entry_that_fills_before_its_cancel_arrives_keeps_its_other_leg(client, ib):
    ib.ignores_cancels = True
    opening = Opening(client, ib)

    opening.ib_says((opening.entry, "Submitted", 0), (opening.target, 201, "Order rejected"))
    wait_for(lambda: ib.cancelled)
    opening.ib_says((opening.entry, "Filled", 2))

    assert "the position is OPEN without its take profit" in opening.refusal(sent=True)
    assert ib.cancelled == [opening.entry.order]


def test_a_live_entry_whose_cancel_ib_does_not_confirm_is_told(client, ib, monkeypatch):
    monkeypatch.setattr(sent_bracket, "CANCEL_TIMEOUT_SECONDS", 0.05)
    ib.ignores_cancels = True
    opening = Opening(client, ib)

    opening.ib_says((opening.entry, "Submitted", 0), (opening.stop, 201, "Order rejected"))

    assert opening.refusal(sent=True) == (
        "IB rejected the stop loss of SPY: Order rejected. IB did not confirm cancelling the "
        "entry, which may still fill without its stop loss: cancel it in Orders"
    )
    # What protects it if it fills
    assert ib.cancelled == [opening.entry.order]


def test_cancels_of_untransmitted_orders_ib_does_not_answer_are_told(client, ib, monkeypatch):
    monkeypatch.setattr(sent_bracket, "UNTRANSMITTED_SECONDS", 0.05)
    ib.ignores_cancels = True
    ib.placement_errors["STP"] = NO_CONDITIONS

    assert refusal(client).endswith(
        "Nothing was opened, but IB did not confirm cancelling the orders: if TWS still shows "
        "them with a Transmit button, discard them there"
    )
    assert len(ib.cancelled) == 3


def test_an_entry_turned_down_says_why_and_takes_its_legs_with_it(client, ib):
    opening = Opening(client, ib)

    opening.ib_says((opening.entry, "Cancelled", 0), (opening.entry, 201, "Insufficient margin"))

    assert opening.refusal() == "IB did not accept the order: Insufficient margin"
    assert len(ib.cancelled) == 3


def test_an_error_on_an_entry_ib_goes_on_with_is_a_notice_not_a_refusal(client, ib):
    opening = Opening(client, ib)
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        opening.ib_says((opening.entry, 404, "Order held while shares are located"))

        assert next_notice(ws)["code"] == 404
    client.portal.call(ib.accept, "PreSubmitted")

    assert opening.answer().status_code == 200


def test_an_order_ib_never_confirms_says_it_may_be_sent(client, monkeypatch):
    monkeypatch.setattr(answers, "ANSWER_SECONDS", 0.05)

    response = open_long(client)

    assert response.status_code == 503
    assert "check Orders before sending it again" in response.json()["error"]
    assert response.json()["sent"] is True
