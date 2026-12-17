"""A holding whose Open is only partly filled: what its Bracket's legs protect
can't be told apart from what is still to fill, so nothing is put beside them."""

import pytest
from ib_async import Option, Order, Stock

SPY = Stock("SPY", "SMART", "USD", conId=756733)
CALL = Option("SPY", "20261106", 650, "C", "SMART", "100", "USD", conId=800650)

STOP = {"kind": "stop", "price": 2.0}
TRAIL = {"kind": "trail", "price": 2.0}
TARGET = {"kind": "take_profit", "price": 6.0}
# Every action that puts a protective order on a holding, or moves the one it has
ACTIONS = [
    ("break-even-stop", {}),
    ("break-even-trail", {}),
    ("protect", STOP),
    ("protect", TRAIL),
    ("protect", TARGET),
    ("bracket", {"stop": 2.0, "take_profit": 6.0}),
    ("bracket", {"stop": 2.0}),
    ("bracket", {"take_profit": 6.0}),
]
REASON = "has a partly filled Open; try again once it fills or is cancelled"


@pytest.fixture
def api(serve, ports, ib):
    ib.accounts = ["DU815011"]
    with serve(ports.listen()) as client:
        yield client


def rest_open(ib, contract=CALL, filled=2, legs=("STP",), side="BUY", price=3.0, quantity=5):
    """An Open of `quantity` still resting with `filled` of it in, and its legs."""
    entry = ib.rest(
        contract, Order(action=side, orderType="LMT", totalQuantity=quantity, lmtPrice=price)
    )
    entry.orderStatus.filled = filled
    closing = "SELL" if side == "BUY" else "BUY"
    prices = {"STP": {"auxPrice": 1.0}, "LMT": {"lmtPrice": 9.0}}
    return entry, [
        ib.rest(
            contract,
            Order(
                action=closing, orderType=kind, totalQuantity=quantity, tif="GTC",
                parentId=entry.order.orderId, **prices[kind],
            ),
        )
        for kind in legs
    ]  # fmt: skip


def act(api, path, body, quantity=2, contract=CALL):
    return api.post(f"/api/{path}/{contract.conId}", json={"quantity": quantity, **body})


def preview(api, path, body, contract=CALL):
    params = body if path == "protect" else {}
    return api.get(f"/api/{path}/{contract.conId}", params=params).json()


@pytest.mark.parametrize("legs", [("STP",), ("LMT",), ("STP", "LMT")])
@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_nothing_is_put_beside_its_legs(api, ib, path, body, legs):
    """One more order for what has filled could fill beside the leg there is
    and leave the option short."""
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    rest_open(ib, legs=legs)

    response = act(api, path, body)

    assert (response.status_code, ib.placed, ib.cancelled) == (409, [], [])
    assert REASON in response.json()["error"]


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("break-even-stop", {}),
        ("break-even-trail", {}),
        ("protect", STOP),
        ("protect", TRAIL),
        ("protect", TARGET),
        ("bracket", {}),
    ],
)
def test_the_preview_says_why(api, ib, path, body):
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    rest_open(ib)

    seen = preview(api, path, body)

    assert seen["eligible"] is False and REASON in seen["reason"]
    # A stop alone can't go on it either, as it can beside an Underlying stop
    assert seen.get("stop_eligible", False) is False


def test_a_short_of_shares_is_refused_too(api, ib):
    ib.set_holding(SPY, -2, market_price=99.0, average_cost=100.0)
    rest_open(ib, SPY, side="SELL", price=100.0)

    response = act(api, "break-even-stop", {}, quantity=-2, contract=SPY)

    assert response.status_code == 409 and REASON in response.json()["error"]
    assert ib.placed == [] and ib.cancelled == []


def test_the_stop_the_holding_already_had_is_not_moved_meanwhile(api, ib):
    """It covers what was held before, not what the Open has added."""
    ib.set_holding(CALL, 4, market_price=3.5, average_cost=300)
    ib.rest(CALL, Order(action="SELL", orderType="STP", totalQuantity=2, auxPrice=1.0, tif="GTC"))
    rest_open(ib)

    response = act(api, "protect", STOP, quantity=4)

    assert response.status_code == 409 and REASON in response.json()["error"]
    assert ib.placed == [] and ib.cancelled == []


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_an_open_that_has_filled_nothing_is_ignored(api, ib, path, body):
    """Its legs protect nothing yet: they are neither counted nor touched."""
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    entry, legs = rest_open(ib, filled=0, legs=("STP", "LMT"))

    assert preview(api, path, body)["eligible"] is True
    assert act(api, path, body).status_code == 200
    assert ib.placed and all(order.totalQuantity == 2 for _, order in ib.placed)
    assert not any(trade.isDone() for trade in (entry, *legs))
    assert ib.cancelled == []


@pytest.mark.parametrize(("path", "body"), ACTIONS)
def test_an_open_sent_with_no_legs_is_ignored_however_much_has_filled(api, ib, path, body):
    """Nothing of it could close what has filled beside the new order."""
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    rest_open(ib, legs=())

    assert act(api, path, body).status_code == 200


def test_once_it_fills_its_stop_is_the_holdings(api, ib):
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    entry, (stop,) = rest_open(ib)
    assert act(api, "break-even-stop", {}).status_code == 409

    entry.orderStatus.filled, entry.orderStatus.status = 5, "Filled"
    ib.set_holding(CALL, 5, market_price=3.5, average_cost=300)

    response = act(api, "break-even-stop", {}, quantity=5)
    assert (response.status_code, response.json()["action"]) == (200, "move")
    assert [(order.orderId, order.auxPrice) for _, order in ib.placed] == [(stop.order.orderId, 3.0)]


def test_once_its_rest_is_cancelled_its_stop_is_the_holdings(api, ib):
    ib.set_holding(CALL, 2, market_price=3.5, average_cost=300)
    entry, (stop,) = rest_open(ib)
    entry.orderStatus.status = "Cancelled"

    response = act(api, "protect", STOP)

    assert (response.status_code, response.json()["action"]) == (200, "move")
    assert [(order.orderId, order.auxPrice) for _, order in ib.placed] == [(stop.order.orderId, 2.0)]
