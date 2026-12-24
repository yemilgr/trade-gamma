"""A holding left behind by the roll (spec 72, ticket 07), through the API: MNQ Dec26's last trading day is
Fri, Dec 18, so from the session of Mon, Dec 14 (Sun 18:00 ET) the front month is Mar27."""

from contextlib import contextmanager
from datetime import datetime

import pytest
from test_futures_holdings import account_with, act, hold
from test_futures_open import place, refusal, trading  # noqa: F401

from src.models import ET

BEFORE = datetime(2026, 12, 11, 15, 0, tzinfo=ET)
AFTER = datetime(2026, 12, 14, 10, 0, tzinfo=ET)


@pytest.fixture
def holding(serve, ports, ib, clock):
    """The app opened on an account that holds MNQ already."""

    @contextmanager
    def opened(at, month=0, root="MNQ", **held):
        clock.at = at
        ib.accounts = ["DU815011"]
        if root not in ib.futures:
            ib.add_future(root, tick=0.25, multiplier="2")
        contract = hold(ib, root, month=month, **held)
        with serve(ports.listen()) as client:
            yield client, contract

    return opened


def rows(told):
    return [(p["contract_month"], p["followed"], p["old_month_expires"]) for p in told["positions"]]


def settled(client, condition=lambda told: True):
    return account_with(
        client,
        lambda m: m["positions"] and all(p.get("followed") is not None for p in m["positions"]) and condition(m),
    )


def test_an_app_opened_after_the_roll_marks_the_old_months_holding(holding):
    with holding(AFTER) as (client, _):
        assert rows(settled(client)) == [("202612", False, "2026-12-18")]


def test_the_front_months_holding_has_no_mark(holding):
    with holding(AFTER, month=1) as (client, _):
        assert rows(settled(client)) == [("202703", True, None)]


def test_a_month_after_the_front_one_is_not_an_old_one(holding):
    with holding(BEFORE, month=1) as (client, _):
        assert rows(settled(client)) == [("202703", False, None)]


def test_the_roll_marks_the_holding_with_no_chart_of_the_future(holding, ib, clock):
    with holding(BEFORE) as (client, _):
        assert rows(settled(client)) == [("202612", True, None)]

        clock.at = datetime(2026, 12, 13, 18, 30, tzinfo=ET)
        told = settled(client, lambda m: m["positions"][0]["old_month_expires"])
        assert rows(told) == [("202612", False, "2026-12-18")]
    # Nothing is closed or rolled by the app
    assert ib.placed == []


def test_any_cme_group_future_is_marked(holding, ib):
    ib.add_future("CL", exchange="NYMEX", multiplier="1000", tick=0.01)
    with holding(AFTER, root="CL", average=70.0, last=71.0) as (client, _):
        assert rows(settled(client)) == [("202612", False, "2026-12-18")]


@pytest.mark.parametrize("button, sent", [("close", "MKT"), ("break-even-stop", "STP"), ("break-even-trail", "TRAIL")])
def test_the_old_months_holding_is_managed_from_the_account(holding, ib, button, sent):
    with holding(AFTER) as (client, held):
        settled(client)

        response = act(client, button, held, quantity=2)

        assert response.status_code == 200, response.json()
        assert [(c.conId, o.action, o.orderType) for c, o in ib.placed] == [(held.conId, "SELL", sent)]


def test_an_open_the_same_way_goes_to_the_new_month(trading, ib, clock):  # noqa: F811
    clock.at = AFTER
    with trading() as client:
        # In the app's loop, as IB's own news come
        client.portal.call(hold, ib)
        settled(client)

        response = place(client)

        assert response.status_code == 200, response.json()
        assert {contract.localSymbol for contract, _ in ib.placed} == {"MNQH7"}


def test_an_open_the_other_way_is_refused_naming_the_month_held(trading, ib, clock):  # noqa: F811
    clock.at = AFTER
    with trading() as client:
        # In the app's loop, as IB's own news come
        client.portal.call(hold, ib)
        settled(client)

        told = refusal(client, side="short", stop_price=25040.0)

        assert told == "MNQ1!: already long 2 MNQ Dec26; close it before opening short"
        assert ib.placed == []


def test_an_open_asked_for_a_month_the_roll_left_is_refused(trading, ib, clock):  # noqa: F811
    clock.at = AFTER
    with trading() as client:
        told = refusal(client, contract_month="202612")

        assert told == "MNQ1! rolled to MNQ Mar27: nothing sent, start the Open again"
        assert ib.placed == []
        assert place(client, contract_month="202703").status_code == 200


def test_the_roll_reaches_the_page_when_a_chart_saw_it_first(holding, clock):
    with holding(BEFORE) as (client, _):
        settled(client)
        clock.at = datetime(2026, 12, 13, 18, 30, tzinfo=ET)
        assert client.get("/api/future/MNQ1!").json()["contract_month"] == "202703"

        told = settled(client, lambda m: m["positions"][0]["old_month_expires"])
        assert rows(told) == [("202612", False, "2026-12-18")]
