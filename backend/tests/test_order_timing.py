"""The log line of where an order's time went (spec 52, ticket 01)."""

import logging
import re
import time
from types import SimpleNamespace

from conftest import make_trade
from ib_async import Stock
from test_closing import SPY as CLOSING_SPY
from test_closing import api, close, leg  # noqa: F401 - the fixture
from test_orders import TRADING, open_long, paper_account, with_trading

from src.ib_conn import OrderSend
from src.timing import OrderTiming

SPY = Stock("SPY", "SMART", "USD", conId=756733)
STAGES = re.compile(
    r"^(?P<what>.+): plan=\d+\.\d{3}s queued=(?P<queued>\d+) sent=\d+\.\d{3}s ack=\d+\.\d{3}s "
    r"\(total \d+\.\d{2}s\)$"
)


def lines(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == "src.timing"]


def test_an_open_logs_one_line_with_every_stage(serve, ports, ib, caplog):
    paper_account(ib)
    with serve(ports.listen(), **TRADING) as client:
        with_trading(ib, client)
        with caplog.at_level(logging.DEBUG, logger="src.timing"):
            assert open_long(client).status_code == 200

    [line] = lines(caplog)
    assert STAGES.match(line).group("what") == "Open SPY long"


def test_a_close_logs_one_line_with_every_stage(api, ib, caplog):  # noqa: F811
    ib.set_holding(CLOSING_SPY, 10)
    leg(ib, CLOSING_SPY, "STP", 10)

    with caplog.at_level(logging.DEBUG, logger="src.timing"):
        assert close(api, CLOSING_SPY, 10).status_code == 200

    [line] = lines(caplog)
    assert STAGES.match(line).group("what") == "Close SPY"


async def test_a_throttled_send_reports_the_messages_queued_ahead_of_it(caplog):
    trade = make_trade(SPY)
    trade.order.orderId = 7
    trade.orderStatus.status = ""
    client = SimpleNamespace(
        take_send=lambda order_id: OrderSend(queued=87, sent_at=time.monotonic()) if order_id == 7 else None
    )
    timing = OrderTiming("Open SPY long", SimpleNamespace(client=client))
    timing.planned()
    with caplog.at_level(logging.DEBUG, logger="src.timing"):
        timing.placed(trade)
        assert lines(caplog) == []  # IB has not answered
        trade.orderStatus.status = "Submitted"
        trade.statusEvent.emit(trade)

    [line] = lines(caplog)
    assert STAGES.match(line).group("queued") == "87"


async def test_the_line_is_logged_once(caplog):
    trade = make_trade(SPY, status="")
    timing = OrderTiming("Open SPY long", SimpleNamespace(client=SimpleNamespace()))
    with caplog.at_level(logging.DEBUG, logger="src.timing"):
        timing.placed(trade)
        trade.orderStatus.status = "PreSubmitted"
        trade.statusEvent.emit(trade)
        trade.orderStatus.status = "Submitted"
        trade.statusEvent.emit(trade)

    assert len(lines(caplog)) == 1
