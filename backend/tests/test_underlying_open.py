"""A Buy Call / Buy Put at the price now with its stop and its target at prices
of the underlying (spec 79, ADR 0039), through the API."""

import pytest
from conftest import option_key
from test_orders_options import TODAY, line, refusal
from test_underlying_stop import ask, client, place, ready  # noqa: F401

# TSLA at 398
CALL = {"underlying_stop": 396.0, "underlying_target": 402.0}
PUT = {"underlying_stop": 400.0, "underlying_target": 394.0}


@pytest.mark.parametrize(("option", "legs", "above"), [("call", CALL, False), ("put", PUT, True)])
def test_the_stop_and_the_target_go_as_one_order_under_an_ordinary_entry(client, ib, option, legs, above):
    response = place(client, option, quantity=2, **legs)

    assert response.status_code == 200, response.text
    (contract, buy), (_, sell) = ib.placed
    assert contract.secType == "OPT"
    # Bought now, at the settings' order type
    assert (buy.action, buy.orderType, buy.totalQuantity, buy.conditions) == ("BUY", "LMT", 2, [])
    assert (sell.action, sell.orderType, sell.totalQuantity, sell.tif) == ("SELL", "MKT", 2, "GTC")
    assert sell.parentId == buy.orderId
    assert sell.orderRef == "tk:underlying-stop+target"
    assert [(c.isMore, c.price) for c in sell.conditions] == [
        (above, legs["underlying_stop"]),
        (not above, legs["underlying_target"]),
    ]
    assert sell.conditions[0].conjunction == "o"
    assert [o.transmit for _, o in ib.placed] == [False, True]


def test_the_preview_tells_both_and_sends_nothing(client, ib):
    told = ask(client, quantity=2, **CALL).json()

    assert (told["underlying_stop"], told["underlying_target"], told["spot"]) == (396.0, 402.0, 398.0)
    assert (told["stop_loss"], told["take_profit"]) == (None, None)
    assert "entry_price" not in told
    assert ib.placed == []


@pytest.mark.parametrize(
    ("option", "legs", "words"),
    [
        ("call", CALL | {"underlying_target": 398.0}, "target $398.00 must be above"),
        ("put", PUT | {"underlying_target": 399.0}, "target $399.00 must be below"),
        ("call", CALL | {"underlying_stop": 399.0}, "stop $399.00 must be below"),
        ("call", {"underlying_target": 402.0}, "needs an Underlying stop"),
    ],
)
def test_they_are_judged_against_the_underlying_now(client, ib, option, legs, words):
    assert words in refusal(place(client, option, quantity=1, **legs))
    assert ib.placed == []


def test_shares_have_no_target_of_the_underlying(client):
    body = {"symbol": "TSLA", "side": "long", "quantity": 1, "underlying_target": 402.0}

    assert "for an Open of options only" in refusal(client.post("/api/orders/preview", json=body))


def test_the_contract_named_is_bought_and_its_filters_judged_again(client, ib):
    con_id = ask(client, **CALL).json()["option"]["con_id"]
    ib.option_data[option_key("TSLA", TODAY, 400, "C")] = line(0.99, 1.01, 0.40, volume=1)

    assert "volume" in refusal(place(client, con_id=con_id, **CALL))
    assert ib.placed == []

    ib.option_data[option_key("TSLA", TODAY, 400, "C")] = line(0.99, 1.01, 0.40, volume=2000)
    assert place(client, con_id=con_id, **CALL).status_code == 200
    assert ib.placed[0][0].conId == con_id


def test_the_target_can_t_be_removed_before_the_entry_fills(client, ib):
    assert place(client, quantity=2, **CALL).status_code == 200
    for trade in ib.my_trades:
        client.portal.call(ib.openOrderEvent.emit, trade)
    sell = ib.my_trades[1].order
    sent = len(ib.placed)

    response = client.delete(f"/api/orders/{sell.permId or sell.orderId}?target=true")

    assert "still waiting" in refusal(response)
    assert len(ib.placed) == sent
    assert len(sell.conditions) == 2
