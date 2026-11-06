"""IB's later rejections of orders this app sent (spec 25, ticket 07).

IB answers an order with an error (`ib.errorEvent`, the order's id as the
request id) when it turns it down, margin included, possibly after the Open
returned. Each one for an order of this client goes to the pages as an
`order_rejected` message."""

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
WARNING_CODES = {*range(2000, 2200), 399, 10167, 10349}


class Rejections:
    def __init__(
        self,
        ib: IB,
        client_id: Callable[[], int],
        notify: Callable[[dict], None],
    ):
        self.ib = ib
        self.client_id = client_id
        self.notify = notify

    def start(self):
        self.ib.errorEvent += self._on_error

    def stop(self):
        self.ib.errorEvent -= self._on_error

    def _on_error(self, req_id: int, code: int, text: str, contract=None):
        if code == CANCELLED or code in WARNING_CODES or req_id <= 0:
            return
        for trade in self.ib.trades():
            order = trade.order
            if order.orderId == req_id and order.clientId == self.client_id():
                break
        else:
            return
        log.warning("IB rejected order %s (%s): %s", req_id, code, text)
        self.notify(
            {
                "type": "order_rejected",
                "order_id": req_id,
                "symbol": trade.contract.symbol,
                "action": order.action,
                "code": code,
                "message": text,
            }
        )
