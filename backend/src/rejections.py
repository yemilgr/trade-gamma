"""IB's later rejections of orders this app sent (spec 25, ticket 07).

IB answers an order with an error (`ib.errorEvent`, the order's id as the
request id) when it turns it down, margin included, possibly after the Open
returned. Each one for an order of this client goes to the pages as an
`order_rejected` message; one it takes but holds until the next open, or whose
outside-RTH mark it ignores, as an `order_delayed` one (spec 66)."""

import logging
from collections.abc import Callable

from ib_async import IB

log = logging.getLogger(__name__)

# Codes that aren't a rejection: the order being cancelled (202: by us, by
# IB's expiry or an OCA sibling filling), which no one needs telling, and
# IB's warnings: its connectivity messages (2000-2199) and the order ones
# that leave the order working (399 "Order Message", such as a price out of
# the usual range; 10167 delayed data). All are guesses until checked with
# TWS (ADR 0006); an unlisted one shows as a rejection, the safe side.
CANCELLED = 202
WARNING_CODES = {*range(2000, 2200), 399, 10167}

# The warnings worth telling all the same (spec 66): the order is taken but
# won't work when it was meant to. 2109: IB ignores its outside-RTH mark. 399
# carries many texts: the one of an order held until the next open says this
OUTSIDE_RTH_IGNORED = 2109
ORDER_MESSAGE = 399
HELD_TEXT = "will not be placed"


def _delays(code: int, text: str) -> bool:
    return code == OUTSIDE_RTH_IGNORED or (code == ORDER_MESSAGE and HELD_TEXT in text.lower())


class Rejections:
    def __init__(
        self,
        ib: IB,
        client_id: Callable[[], int],
        notify: Callable[[dict], None],
        holds: Callable[[int, int], bool] = lambda order_id, code: False,
    ):
        self.ib = ib
        self.client_id = client_id
        self.notify = notify
        # (order id, code) of a rejection that is being dealt with (a Close
        # Half's market being resent) and shouldn't reach the pages
        self.holds = holds

    def start(self):
        self.ib.errorEvent += self._on_error

    def stop(self):
        self.ib.errorEvent -= self._on_error

    def _on_error(self, req_id: int, code: int, text: str, contract=None):
        delays = _delays(code, text)
        if code == CANCELLED or req_id <= 0 or (code in WARNING_CODES and not delays):
            return
        if self.holds(req_id, code):
            return
        for trade in self.ib.trades():
            order = trade.order
            if order.orderId == req_id and order.clientId == self.client_id():
                break
        else:
            return
        if delays:
            log.warning("IB delays order %s (%s): %s", req_id, code, text)
            self.notify(self._message("order_delayed", trade, code, text))
            return
        self.report(trade, code, text)

    def report(self, trade, code: int, text: str):
        """Tell the pages an order of this client was turned down: for the
        rejections IB answers without an error (an order that goes `Inactive`)."""
        order = trade.order
        log.warning("IB rejected order %s (%s): %s", order.orderId, code, text)
        self.notify(self._message("order_rejected", trade, code, text))

    @staticmethod
    def _message(kind: str, trade, code: int, text: str) -> dict:
        return {
            "type": kind,
            "order_id": trade.order.orderId,
            "symbol": trade.contract.symbol,
            "action": trade.order.action,
            "code": code,
            "message": text,
        }
