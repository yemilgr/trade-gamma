"""Where the time of a request goes, logged at DEBUG (the backend logs panel)
as one line (spec 52, ticket 01)."""

import logging
import time

from ib_async import IB, Trade

log = logging.getLogger(__name__)

# What IB's status says once it has heard of an order
HEARD = frozenset({"PreSubmitted", "Submitted", "Filled", "Cancelled", "ApiCancelled", "Inactive"})


class Timing:
    """The stages of a request with how long each took, as one line."""

    def __init__(self, what: str):
        self.what = what
        self.last = self.start = time.monotonic()
        self.stages: list[str] = []

    def stage(self, name: str, **counts):
        now = time.monotonic()
        extra = "".join(f" {key}={value}" for key, value in counts.items())
        self.stages.append(f"{name}={now - self.last:.3f}s{extra}")
        self.last = now

    def done(self):
        log.debug("%s: %s (total %.3fs)", self.what, ", ".join(self.stages), time.monotonic() - self.start)


class OrderTiming:
    """An order's time: `Open AAPL long: plan=0.210s queued=12 sent=0.004s
    ack=0.090s (total 0.31s)`. Started when the request arrives; `planned()`
    once what to send is decided; `placed(trade)` right after `placeOrder`,
    which logs the line at IB's first status of the order. `queued` is the
    messages waiting in the client ahead of the order when it was queued,
    `sent` the wait in the client's queue, `ack` the time IB took to answer."""

    def __init__(self, what: str, ib: IB):
        self.what = what
        self.ib = ib
        self.start = time.monotonic()
        self.plan: float | None = None
        self._logged = False

    def planned(self):
        self.plan = time.monotonic() - self.start

    def placed(self, trade: Trade):
        """Log the line once IB first reports the order's status (now, if it has)."""
        placed_at = time.monotonic()
        order_id = trade.order.orderId

        def heard(_=None):
            if self._logged or trade.orderStatus.status not in HEARD:
                return
            self._logged = True
            trade.statusEvent -= heard
            self._log(order_id, placed_at, time.monotonic())

        trade.statusEvent += heard
        heard()

    def _log(self, order_id: int, placed_at: float, acked_at: float):
        take = getattr(self.ib.client, "take_send", None)
        record = take(order_id) if take else None
        if record is None:
            queued, sent_at = 0, placed_at
        else:
            queued = record.queued
            sent_at = min(max(record.sent_at, placed_at), acked_at)
        plan = f"plan={self.plan:.3f}s " if self.plan is not None else ""
        log.debug(
            "%s: %squeued=%d sent=%.3fs ack=%.3fs (total %.2fs)",
            self.what, plan, queued, sent_at - placed_at, acked_at - sent_at, acked_at - self.start,
        )
