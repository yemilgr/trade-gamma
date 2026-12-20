"""A continuous future (spec 71, ticket 04) through the API: MNQ1! resolved to
its front month, its candles with their Globex session and their overnight
marks, its live line, and what it can't load."""

from datetime import date, datetime, timedelta

from conftest import bar, description
from test_api import live, wait_for

from src.models import ET


def et(day: str, at: str) -> str:
    """An ISO instant for a time of day (HH:MM) in ET of a date."""
    return datetime.fromisoformat(f"{day}T{at}:00").replace(tzinfo=ET).isoformat()


def globex_day(ib, day: str, previous: str, closes: bool = True):
    """Three bars of the session ending on day: from 18:00 ET of previous,
    9:30 and 16:00 of day."""
    return [
        bar(et(previous, "18:00"), 100, 101, 99, 100.5, volume=10),
        bar(et(day, "09:30"), 101, 102, 100, 101.5, volume=20),
        bar(et(day, "16:00"), 102, 103, 101, 102.5, volume=30),
    ]


def stocked(ib, **products):
    ib.add_future("MNQ", **products)
    ib.session_bars = [
        *globex_day(ib, "2026-10-21", "2026-10-20"),
        *globex_day(ib, "2026-10-22", "2026-10-21"),
    ]


def get(client, symbol: str = "MNQ1!", interval: str = "30m", **params):
    return client.get(f"/api/candles/{symbol}", params={"interval": interval, **params})


def test_the_candles_of_a_future_come_with_their_session_and_the_overnight_marked(
    serve, ports, ib
):
    stocked(ib)
    with serve(ports.listen()) as client:
        response = get(client)

    assert response.status_code == 200
    candles = response.json()
    assert [(c["session"], c.get("overnight", False)) for c in candles] == [
        ("2026-10-21", True),
        ("2026-10-21", False),
        ("2026-10-21", True),
        ("2026-10-22", True),
        ("2026-10-22", False),
        ("2026-10-22", True),
    ]


def regular_session(day: str, previous: str, base: float, close_at_five: float):
    """A session's 30m bars as IB gives them: the evening, the regular hours
    (9:30, 10:00 and 15:30) and the 16:00 and 16:30 stretch after them."""
    return [
        bar(et(previous, "18:00"), base, base + 50, base - 50, base, volume=5),
        bar(et(day, "09:30"), base + 1, base + 4, base - 1, base + 2, volume=10),
        bar(et(day, "10:00"), base + 2, base + 9, base + 1, base + 6, volume=20),
        bar(et(day, "15:30"), base + 6, base + 7, base - 3, base + 3, volume=30),
        bar(et(day, "16:00"), base + 3, base + 80, base - 80, close_at_five, volume=40),
    ]


def test_the_daily_candles_of_a_future_are_its_sessions_regular_hours_alone(serve, ports, ib):
    ib.add_future("MNQ")
    ib.session_bars = [
        *regular_session("2026-10-21", "2026-10-20", 100, 999),
        *regular_session("2026-10-22", "2026-10-21", 200, 998),
    ]
    with serve(ports.listen()) as client:
        response = client.get("/api/candles/MNQ1!/daily")

    assert response.status_code == 200
    first, second = response.json()
    # 9:30 to 16:00: the evening's 50 points and the 16:00-17:00 stretch's 80 are not in, and the close is the
    # 16:00 one (the 15:30 candle's), not the 17:00's
    assert (first["session"], first["open"], first["high"], first["low"], first["close"], first["volume"]) == (
        "2026-10-21",
        101,
        109,
        97,
        103,
        60,
    )
    assert (second["session"], second["close"]) == ("2026-10-22", 203)
    # Timed at the session's 9:30 open, as IB's own daily bars are
    assert first["time"] == int(datetime.fromisoformat(et("2026-10-21", "09:30")).timestamp())


def test_the_daily_candles_of_a_stock_are_the_ones_the_candles_path_serves(serve, ports, ib):
    ib.session_bars = [bar(et("2026-10-22", "09:30"), 1, 2, 0.5, 1.5, volume=1)]
    with serve(ports.listen()) as client:
        daily = client.get("/api/candles/SPY/daily").json()
        candles = client.get("/api/candles/SPY", params={"interval": "1d"}).json()

    assert daily == candles


def test_the_candles_of_a_stock_carry_no_session_nor_overnight_mark(serve, ports, ib):
    ib.session_bars = [bar(et("2026-10-22", "09:30"), 1, 2, 0.5, 1.5, volume=1)]
    with serve(ports.listen()) as client:
        candles = client.get("/api/candles/SPY", params={"interval": "30m"}).json()

    assert candles and all("session" not in c and "overnight" not in c for c in candles)


def test_the_overnight_is_served_whatever_the_premarket_setting_says(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen(), premarket_candles=False) as client:
        candles = get(client).json()

    assert sum(c.get("overnight", False) for c in candles) == 4


def test_history_asks_the_front_future_through_the_contract_itself_and_never_the_continuous(
    serve, ports, ib
):
    stocked(ib)
    with serve(ports.listen()) as client:
        get(client)

    requests = ib.historical_requests
    assert requests and {r.contract.secType for r in requests} == {"FUT"}
    # The whole electronic session: outside regular hours too
    assert not any(r.useRTH for r in requests)
    assert {r.contract.localSymbol for r in requests} == {"MNQZ6"}


def test_the_front_month_is_the_next_one_when_five_sessions_are_left(serve, ports, ib, clock):
    stocked(ib)
    # Friday 11 Dec: Dec 11, 14, 15, 16, 17 and 18 are 6 sessions to MNQZ6's last day
    clock.at = datetime(2026, 12, 11, 12, tzinfo=ET)
    with serve(ports.listen()) as client:
        get(client)
        assert {r.contract.localSymbol for r in ib.historical_requests} == {"MNQZ6"}
        ib.historical_requests.clear()
        # Monday 14 Dec: 5 left, so the next month is the front
        clock.at = datetime(2026, 12, 14, 12, tzinfo=ET)
        get(client, interval="15m")

    assert {r.contract.localSymbol for r in ib.historical_requests} == {"MNQH7"}


def test_only_the_months_of_the_products_own_exchange_count(serve, ports, ib):
    stocked(ib, also_on=("QBALGO",))
    with serve(ports.listen()) as client:
        get(client)

    assert {r.contract.exchange for r in ib.historical_requests} == {"CME"}


def test_a_root_ib_does_not_know_is_an_unknown_ticker(serve, ports, ib):
    with serve(ports.listen()) as client:
        assert get(client, "ZZZ1!").status_code == 404


def test_a_product_outside_cme_group_or_not_in_dollars_is_an_unknown_ticker(serve, ports, ib):
    ib.add_future("FESX", exchange="EUREX", currency="EUR")
    ib.add_future("ESTR", currency="EUR")
    with serve(ports.listen()) as client:
        assert get(client, "FESX1!").status_code == 404
        assert get(client, "ESTR1!").status_code == 404


def test_a_future_and_a_stock_of_the_same_root_are_kept_apart(serve, ports, ib, db_path):
    stocked(ib)
    with serve(ports.listen()) as client:
        future = get(client).json()
        ib.session_bars = [bar(et("2026-10-22", "09:30"), 5, 6, 4, 5.5, volume=1)]
        stock = client.get("/api/candles/MNQ", params={"interval": "30m"}).json()

    assert len(future) == 6 and len(stock) == 1 and "session" not in stock[0]


def test_a_future_cannot_load_its_gex_or_its_liquidity(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen()) as client:
        assert client.put("/api/loaded/MNQ1!/gex").status_code == 409
        assert client.put("/api/loaded/MNQ1!/liquidity").status_code == 409
        assert client.app.state.loaded.gex() == []
        assert client.app.state.loaded.liquidity() == []


def test_the_future_is_described_by_its_tick_and_its_sessions(serve, ports, ib):
    stocked(ib, tick=0.25)
    with serve(ports.listen()) as client:
        info = client.get("/api/future/MNQ1!").json()

    assert info["symbol"] == "MNQ1!" and info["month"] == "MNQZ6"
    assert info["min_tick"] == 0.25 and info["decimals"] == 2
    assert info["multiplier"] == 2
    session = info["sessions"][0]
    start, end = (datetime.fromtimestamp(session[k], ET) for k in ("start", "end"))
    assert (start.time().hour, end.time().hour) == (18, 17)
    assert end - start == timedelta(hours=23)


def test_the_live_candle_and_quote_go_to_the_front_future(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json(
            {"type": "subscribe", "subscriptions": [{"symbol": "MNQ1!", "interval": "30m"}]}
        )
        wait_for(lambda: ib.bar_streams and ib.market_data_requests)
        assert ws.receive_json()["type"] == "liquidity"
        live(client, ib, bar(et("2026-10-22", "13:30"), 103, 104, 102, 103.5, volume=5))
        client.portal.call(lambda: ib.tick("MNQZ6", last=103.75))
        # The last two candles IB has, then the update, and the spot
        messages = [ws.receive_json() for _ in range(4)]
        streamed = [b.contract.localSymbol for b in ib.bar_streams]

    assert ib.market_data_requests == ["MNQZ6"]
    assert streamed == ["MNQZ6"]
    assert not any(r.contract.secType == "CONTFUT" for r in ib.historical_requests)
    candles = [m for m in messages if m["type"] == "candle"]
    assert {m["symbol"] for m in candles} == {"MNQ1!"}
    # The caught-up candle of 16:00 is overnight, the live one of 13:30 isn't
    assert [(m["bar"]["session"], m["bar"].get("overnight")) for m in candles] == [
        ("2026-10-22", None),
        ("2026-10-22", True),
        ("2026-10-22", None),
    ]
    [spot] = [m for m in messages if m["type"] == "spot"]
    assert spot["symbol"] == "MNQ1!" and spot["price"] == 103.75


def test_an_order_for_a_future_is_refused_and_nothing_is_sent(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen()) as client:
        response = client.post("/api/orders", json={"symbol": "MNQ1!", "quantity": 1})

    assert response.status_code == 409
    assert "is a future" in response.json()["error"]
    assert ib.placed == []


def test_decimals_come_from_the_tick(serve, ports, ib):
    ib.add_future("ZN", exchange="CBOT", tick=1 / 64, zone="US/Central", name="10-Year Note")
    with serve(ports.listen()) as client:
        assert client.get("/api/future/ZN1!").json()["decimals"] == 6


# The search (spec 71, ticket 05): futures from IB's own answer

def future_entry(symbol, name, exchange="CME", currency="USD", derivatives=("FOP", "FUT", "BAG")):
    """A futures product as IB's search lists it: an IND with FUT among its
    derivatives, its exchange in primaryExchange."""
    return description(
        symbol, name, exchange, sec_type="IND", currency=currency, derivatives=derivatives
    )


def test_search_for_a_futures_root_lists_its_continuous_future(serve, ports, ib):
    ib.add_future("MNQ")
    ib.matching_symbols = [future_entry("MNQ", "Micro E-Mini Nasdaq-100 Index")]
    with serve(ports.listen()) as client:
        response = client.get("/api/search", params={"q": "MNQ"})

    assert response.json() == [
        {
            "symbol": "MNQ1!",
            "name": "Micro E-Mini Nasdaq-100 Index",
            "kind": "future",
            "exchange": "CME",
        }
    ]


def test_search_lists_both_the_stock_and_the_future_of_a_root(serve, ports, ib):
    ib.add_future("ES", name="E-mini S&P 500")
    ib.matching_symbols = [
        description("ES", "EVERSOURCE ENERGY", "NYSE"),
        future_entry("ES", "E-mini S&P 500"),
    ]
    with serve(ports.listen()) as client:
        found = client.get("/api/search", params={"q": "ES"}).json()

    assert [(m["symbol"], m["kind"], m["exchange"]) for m in found] == [
        ("ES", "stock", "NYSE"),
        ("ES1!", "future", "CME"),
    ]


def test_search_leaves_out_futures_of_other_exchanges_and_currencies(serve, ports, ib):
    ib.add_future("ES", name="E-mini S&P 500")
    ib.matching_symbols = [
        future_entry("ES", "E-mini S&P 500"),
        future_entry("ESTR", "Euro Short-Term Rate", currency="EUR"),
        future_entry("ES", "E-mini S&P 500", exchange="EUREX"),
        future_entry("FESX", "Euro Stoxx 50", exchange="ICEEU"),
        future_entry("ESX", "Not a future", derivatives=("OPT",)),
    ]
    with serve(ports.listen()) as client:
        found = client.get("/api/search", params={"q": "ES"}).json()

    assert [m["symbol"] for m in found] == ["ES1!"]
    # Only the CME product was qualified (the server qualified SPY itself)
    assert ib.qualify_requests.count("ES") == 1
    assert not {"ESTR", "FESX", "ESX"} & set(ib.qualify_requests)


def test_search_lists_a_future_once_per_root_and_exchange(serve, ports, ib):
    ib.add_future("ES", name="E-mini S&P 500")
    ib.matching_symbols = [
        future_entry("ES", "E-mini S&P 500"),
        future_entry("ES", "E-mini S&P 500 again"),
    ]
    with serve(ports.listen()) as client:
        found = client.get("/api/search", params={"q": "ES"}).json()

    assert [(m["symbol"], m["name"]) for m in found] == [("ES1!", "E-mini S&P 500")]


def test_search_leaves_out_a_future_whose_continuous_future_does_not_qualify(serve, ports, ib):
    ib.add_future("MNQ")
    ib.matching_symbols = [
        future_entry("SPXESUP", "E-mini S&P 500 ESG"),
        future_entry("MNQ", "Micro E-Mini Nasdaq-100 Index"),
    ]
    with serve(ports.listen()) as client:
        found = client.get("/api/search", params={"q": "M"}).json()

    assert [m["symbol"] for m in found] == ["MNQ1!"]


def test_search_asks_ib_nothing_more_when_no_future_is_found(serve, ports, ib):
    ib.matching_symbols = [description("SPY", "SPDR S&P 500 ETF TRUST", "ARCA")]
    with serve(ports.listen()) as client:
        client.get("/api/search", params={"q": "spy"})

    assert ib.qualify_requests == ["SPY"]  # the server's own, none for the search


def test_search_qualification_ib_does_not_answer_is_a_503(serve, ports, ib, quick_answers):
    ib.add_future("MNQ")
    ib.unanswered.add("MNQ")
    ib.matching_symbols = [future_entry("MNQ", "Micro E-Mini Nasdaq-100 Index")]
    with serve(ports.listen()) as client:
        response = client.get("/api/search", params={"q": "MNQ"})

    assert response.status_code == 503


# --- The history stitched across rolls (ticket 07, ADR 0031) ---

# The sessions of the weeks around MNQZ6's last trading day, Friday 18 December 2026
WEEKS = tuple(
    f"2026-12-{day:02d}" for day in (8, 9, 10, 11, 14, 15, 16, 17, 18)
)


def session_bars_of(price: float, days):
    """The bars of the sessions ending on each day (YYYY-MM-DD), at a price:
    from 18:00 ET the day before (the Sunday for a Monday), 9:30 and 16:00."""
    out = []
    for day in days:
        end = date.fromisoformat(day)
        before = (end - timedelta(days=1)).isoformat()
        out += [
            bar(et(before, "18:00"), price, price + 1, price - 1, price, volume=10),
            bar(et(day, "09:30"), price, price + 1, price - 1, price, volume=20),
            bar(et(day, "16:00"), price, price + 1, price - 1, price, volume=30),
        ]
    return out


def rolling(ib, holidays=()):
    """MNQZ6 (last day 18 Dec) traded every session of WEEKS but its
    holidays, at 100; MNQH7 traded them all at 110."""
    ib.add_future("MNQ", months=(("Z6", "20261218"), ("H7", "20270319")))
    ib.future_bars = {
        "MNQZ6": session_bars_of(100, [d for d in WEEKS if d not in holidays]),
        "MNQH7": session_bars_of(110, WEEKS),
    }


def closes_by_session(candles):
    out = {}
    for c in candles:
        out.setdefault(c["session"], c["close"])
    return out


def test_two_sessions_either_side_of_a_roll_come_from_two_futures_unadjusted(
    serve, ports, ib, clock
):
    clock.at = datetime(2026, 12, 21, 12, tzinfo=ET)
    rolling(ib)
    with serve(ports.listen()) as client:
        candles = get(client).json()

    # Z6 up to the 11th, H7 from the 14th (5 sessions left of Z6): H7's own 110 of the earlier days isn't in
    closes = closes_by_session(candles)
    assert [closes[d] for d in ("2026-12-10", "2026-12-11")] == [100, 100]
    assert [closes[d] for d in ("2026-12-14", "2026-12-15", "2026-12-18")] == [110, 110, 110]
    assert {r.contract.secType for r in ib.historical_requests} == {"FUT"}
    intraday = [r for r in ib.historical_requests if r.barSizeSetting == "30 mins"]
    assert {(r.contract.localSymbol, r.contract.includeExpired) for r in intraday} == {
        ("MNQH7", False),
        ("MNQZ6", True),
    }
    # The one of the expired month is asked up to a session of its own
    assert all(r.endDateTime for r in intraday if r.contract.localSymbol == "MNQZ6")


def test_a_holiday_among_the_last_sessions_moves_the_roll_earlier(serve, ports, ib, clock):
    clock.at = datetime(2026, 12, 21, 12, tzinfo=ET)
    # Z6 didn't trade on Wed 16 Dec: its 5 last sessions begin on Fri 11 Dec, not on Mon 14
    rolling(ib, holidays=("2026-12-16",))
    with serve(ports.listen()) as client:
        closes = closes_by_session(get(client).json())

    assert closes["2026-12-10"] == 100
    assert closes["2026-12-11"] == 110


def test_the_earlier_stretch_reaches_an_expired_month_and_ends_where_ib_has_no_more(
    serve, ports, ib, clock
):
    clock.at = datetime(2026, 12, 21, 12, tzinfo=ET)
    rolling(ib)
    with serve(ports.listen(), candle_history_sessions=5) as client:
        first = get(client).json()
        before = int(datetime.fromisoformat(et("2026-12-14", "09:30")).timestamp())
        earlier = client.get(
            "/api/candles/MNQ1!", params={"interval": "30m", "before": before}
        )

    # The five sessions of H7 from its roll, then those of Z6 before it: four, the first it traded here
    assert list(closes_by_session(first)) == ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]
    assert closes_by_session(earlier.json()) == {
        "2026-12-08": 100,
        "2026-12-09": 100,
        "2026-12-10": 100,
        "2026-12-11": 100,
    }
    assert earlier.headers["X-Candles-End"] == "true"


def test_candles_once_cached_are_not_rewritten_by_a_roll(serve, ports, ib, clock):
    # Fri 11 Dec: Z6 is the front, with 6 sessions left
    clock.at = datetime(2026, 12, 11, 12, tzinfo=ET)
    rolling(ib)
    with serve(ports.listen()) as client:
        before = closes_by_session(get(client).json())
        # Mon 14 Dec: H7 is the front from the session's start
        clock.at = datetime(2026, 12, 14, 12, tzinfo=ET)
        after = closes_by_session(get(client).json())

    assert set(before.values()) == {100}
    assert after["2026-12-11"] == 100 and after["2026-12-14"] == 110
    assert {d: c for d, c in after.items() if d <= "2026-12-11"} == before


def test_a_roll_during_an_open_chart_moves_its_streams_to_the_new_month(serve, ports, ib, clock):
    clock.at = datetime(2026, 12, 11, 12, tzinfo=ET)
    rolling(ib)
    with serve(ports.listen()) as client, client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_json(
            {"type": "subscribe", "subscriptions": [{"symbol": "MNQ1!", "interval": "30m"}]}
        )
        wait_for(lambda: ib.bar_streams and ib.market_data_requests)
        assert [b.contract.localSymbol for b in ib.bar_streams] == ["MNQZ6"]
        # Monday 14 Dec: Z6 has 5 sessions left, the next session starts on H7
        clock.at = datetime(2026, 12, 14, 9, tzinfo=ET)
        moved = client.portal.call(client.app.state.subscriptions.follow_rolls)
        wait_for(lambda: [b.contract.localSymbol for b in ib.bar_streams] == ["MNQH7"])
        again = client.portal.call(client.app.state.subscriptions.follow_rolls)

    assert moved == ["MNQ1!"] and again == []
    assert ib.market_data_requests[-1] == "MNQH7"


def test_the_future_says_its_contract_month(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen()) as client:
        info = client.get("/api/future/MNQ1!").json()

    assert info["month"] == "MNQZ6" and info["contract_month"] == "202612"


def test_a_future_can_be_added_to_the_watchlist_and_an_unknown_one_cannot(serve, ports, ib):
    stocked(ib)
    with serve(ports.listen()) as client:
        added = client.put("/api/watchlist/MNQ1!")
        unknown = client.put("/api/watchlist/ZZZ1!")
        listed = client.get("/api/watchlist").json()

    assert added.status_code == 204
    assert unknown.status_code == 404
    assert listed == ["MNQ1!"]
