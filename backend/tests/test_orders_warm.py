"""The option window is filled when a ticker is subscribed, so the first preview
of a call or a put doesn't pay for it (spec 49, ticket 03)."""

from test_orders import wait_for
from test_orders_options import TRADING, TWO, buy, chain_of, ready


def subscribe(ws, symbol: str = "SPY", interval: str = "5m"):
    ws.send_json({"type": "subscribe", "subscriptions": [{"symbol": symbol, "interval": interval}]})


def option_requests(ib) -> list:
    return [c for c in ib.contract_details_requests if c.secType == "OPT"]


def test_after_the_warm_up_the_first_preview_asks_ib_for_no_chain(serve, ports, ib):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client, client.websocket_connect("/ws") as ws:
        ready(ib, client)
        subscribe(ws)
        wait_for(lambda: option_requests(ib))
        wait_for(lambda: ib.market_data_log)  # the line of the chart is open
        asked = len(ib.contract_details_requests)
        chains = []
        original = ib.reqSecDefOptParamsAsync

        async def counted(*args):
            chains.append(args)
            return await original(*args)

        ib.reqSecDefOptParamsAsync = counted

        response = buy(client)

    assert response.status_code == 200
    assert chains == []
    assert len(ib.contract_details_requests) == asked


def test_subscribing_again_does_not_warm_again(serve, ports, ib):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    with serve(ports.listen(), **TRADING) as client, client.websocket_connect("/ws") as ws:
        ready(ib, client)
        subscribe(ws)
        wait_for(lambda: option_requests(ib))
        asked = len(ib.contract_details_requests)
        subscribe(ws, interval="1m")
        subscribe(ws, interval="15m")
        client.get("/api/account")  # the app has handled what came before

    assert len(ib.contract_details_requests) == asked


def test_a_warm_up_ib_does_not_answer_leaves_the_chart_and_the_preview_working(
    serve, ports, ib, quick_answers
):
    chain_of(ib, TWO, strikes=(100, 101, 102))
    ib.unanswered_chains.add("SPY")
    with serve(ports.listen(), **TRADING) as client, client.websocket_connect("/ws") as ws:
        ready(ib, client)
        subscribe(ws)
        wait_for(lambda: ib.market_data_log)
        ib.unanswered_chains.discard("SPY")

        response = buy(client)

    assert response.status_code == 200


def test_a_ticker_with_no_options_is_tolerated(serve, ports, ib):
    # IB lists no chain for SPY
    with serve(ports.listen(), **TRADING) as client, client.websocket_connect("/ws") as ws:
        ready(ib, client)
        subscribe(ws)
        wait_for(lambda: ib.market_data_log)
        assert client.get("/api/account").status_code == 200


def test_a_preview_during_the_warm_up_waits_for_it_instead_of_asking_again(serve, ports, ib):
    import asyncio

    chain_of(ib, TWO, strikes=(100, 101, 102))
    chains = []
    original = ib.reqSecDefOptParamsAsync

    async def slow(*args):
        chains.append(args)
        await asyncio.sleep(0.3)
        return await original(*args)

    ib.reqSecDefOptParamsAsync = slow
    with serve(ports.listen(), **TRADING) as client, client.websocket_connect("/ws") as ws:
        ready(ib, client)
        subscribe(ws)
        wait_for(lambda: chains)

        response = buy(client)

    assert response.status_code == 200
    assert len(chains) == 1
