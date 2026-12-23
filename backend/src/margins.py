"""The initial margin and the commission of one contract of a future, by side,
as IB's what-if order gives them (spec 72, ADR 0032): asked in the background
when a chart shows the future, and kept a few minutes."""

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import NamedTuple

from ib_async import IB, Contract, MarketOrder

from .protective import what_if

log = logging.getLogger(__name__)

# How long an answer is good for
KEEP = timedelta(minutes=5)
# The longest a preview waits for one
PREVIEW_SECONDS = 3.0
# What IB sends for a value it hasn't got
UNSET = 1e300


class Margin(NamedTuple):
    """Of one contract: each None if IB didn't say."""

    initial: float | None = None
    commission: float | None = None


def _value(said) -> float | None:
    try:
        value = float(said)
    except (TypeError, ValueError):
        return None
    return value if -UNSET < value < UNSET else None


class Margins:
    def __init__(self, ib: IB, now: Callable[[], datetime]):
        self.ib = ib
        self._now = now
        # By (conId, action, account mode): when it was answered, and what
        self._kept: dict[tuple, tuple[datetime, Margin]] = {}
        self._asking: dict[tuple, asyncio.Task[Margin]] = {}

    async def of(self, contract: Contract, action: str, mode: str) -> Margin:
        """The margin of buying or selling one contract: kept, or asked and
        waited for PREVIEW_SECONDS at most."""
        kept = self._fresh((contract.conId, action, mode))
        if kept is not None:
            return kept
        asked = self._ask(contract, action, mode)
        await asyncio.wait({asked}, timeout=PREVIEW_SECONDS)
        return asked.result() if asked.done() else Margin()

    def warm(self, contract: Contract, mode: str):
        """Ask for both sides' in the background, if they aren't kept."""
        for action in ("BUY", "SELL"):
            if self._fresh((contract.conId, action, mode)) is None:
                self._ask(contract, action, mode)

    def _fresh(self, key: tuple) -> Margin | None:
        kept = self._kept.get(key)
        return kept[1] if kept and self._now() - kept[0] <= KEEP else None

    def _ask(self, contract: Contract, action: str, mode: str) -> "asyncio.Task[Margin]":
        """The request in flight for these, or a new one."""
        key = (contract.conId, action, mode)
        task = self._asking.get(key)
        if task is None:
            task = self._asking[key] = asyncio.create_task(self._fetch(key, contract, action))
            task.add_done_callback(lambda _: self._asking.pop(key, None))
        return task

    async def _fetch(self, key: tuple, contract: Contract, action: str) -> Margin:
        """IB's answer, an unknown Margin if it gives none, which isn't kept."""
        # Its TIF said: with none TWS answers error 10349 (the one of its preset),
        # which ib_async takes for the end of the request, with no margin
        order = MarketOrder(action, 1, tif="DAY")
        try:
            state = await what_if(self.ib, contract, order)
        except Exception as error:  # noqa: BLE001 - an unknown margin, asked again
            log.warning("No margin for %s: %r", contract.localSymbol, error)
            return Margin()
        if not state:
            return Margin()
        initial, commission = _value(state.initMarginChange), _value(state.commission)
        # Nothing or less: the portfolio already offsets this contract, which says
        # nothing of what another takes
        margin = Margin(initial if initial and initial > 0 else None, commission)
        self._kept[key] = (self._now(), margin)
        return margin
