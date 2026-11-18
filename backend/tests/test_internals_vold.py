"""VOLD (spec 43, ticket 05): NYSE up volume in IB's `bid`, down volume in `ask`
(unchanged in `bidSize`), so the value is `bid - ask`. Built against IB's
documented fields; ticket 08 verifies them."""

from datetime import date

import pytest

from src.candles import CandleCache
from src.contracts import Contracts
from src.internals import INTERNALS, Internals, InternalsFeed, InternalsRecorder
from src.models import ET
from src.store import Store
from src.subscriptions import Subscriptions


@pytest.fixture
def contracts(ib):
    return Contracts(ib, strike_window_pct=3, em_multiple=2)


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "tradekit.sqlite")


@pytest.fixture
def subscriptions(ib, contracts, store):
    cache = CandleCache(ib, store, contracts, history_sessions=20)
    subscriptions = Subscriptions(ib, contracts, cache)
    subscriptions.market_open = True
    return subscriptions


@pytest.fixture
def recorder(ib, subscriptions, store, clock):
    return InternalsRecorder(ib, subscriptions, store, now=clock.now, sleep=clock.sleep)


async def test_vold_is_up_volume_minus_down_volume_of_vol_nyse():
    assert INTERNALS["vold"].symbol == "VOL-NYSE"
    assert INTERNALS["vold"].recorded


async def test_the_feed_sends_up_minus_down_volume(subscriptions, ib, clock):
    heard = []
    await InternalsFeed(subscriptions, now=clock.now).watch(heard.append, "SPY", ["vold"])

    ib.tick("VOL-NYSE", bid=585_000_000.0, ask=500_000_000.0)

    assert heard == [
        {"type": "internal", "id": "vold", "value": 85_000_000.0, "time": int(clock.now().timestamp())}
    ]


async def test_the_feed_sends_nothing_without_a_bid_or_an_ask(subscriptions, ib, clock):
    heard = []
    await InternalsFeed(subscriptions, now=clock.now).watch(heard.append, "SPY", ["vold"])

    ib.tick("VOL-NYSE", last=5.0)

    assert heard == []


async def test_the_recorder_stores_vold_samples_with_the_same_rules(recorder, subscriptions, ib, store, clock):
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    await recorder.record()
    ib.tick("VOL-NYSE", bid=585_000_000.0, ask=500_000_000.0)
    clock.advance(5)

    await recorder.record()

    day = clock.now().astimezone(ET).date()
    assert await store.internal_samples("vold", day) == [
        {"time": int(clock.now().timestamp()), "value": 85_000_000.0}
    ]


async def test_nothing_is_stored_without_a_bid_or_an_ask(recorder, subscriptions, ib, store, clock):
    await subscriptions.subscribe([].append, [("SPY", "5m")])
    await recorder.record()
    ib.tick("VOL-NYSE", last=3.0)
    clock.advance(5)

    await recorder.record()

    assert await store.internal_samples("vold", clock.now().astimezone(ET).date()) == []


async def test_history_is_the_recorded_samples(ib, contracts, store, clock):
    day = clock.now().astimezone(ET).date()
    await store.save_internal_sample("vold", day, 1792675800, 85_000_000.0)
    internals = Internals(ib, contracts, store, now=clock.now)

    points = await internals.history("SPY", "vold", "5m")

    assert points == [{"time": 1792675800, "value": 85_000_000.0}]
    assert await internals.history("SPY", "vold", "5m", session=date(2026, 10, 21)) == []
