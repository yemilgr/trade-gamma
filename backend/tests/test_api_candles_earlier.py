"""GET /api/candles/{symbol}?before=: the earlier stretch of candles."""

from datetime import date, datetime

from test_api import sessions_of, weekday_bars

from src.models import ET


def unix(day: date, hour: int = 9, minute: int = 30) -> int:
    return int(datetime(day.year, day.month, day.day, hour, minute, tzinfo=ET).timestamp())


def test_candles_before_an_instant_are_the_earlier_stretch_with_whether_ib_has_no_more(
    serve, ports, ib
):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 25)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        some = client.get(
            "/api/candles/SPY", params={"interval": "5m", "before": unix(date(2026, 9, 25))}
        )

    assert (len(sessions_of(some.json())), some.headers["X-Candles-End"]) == (5, "true")


def test_candles_before_ignore_the_date_and_a_bad_before_is_a_422(serve, ports, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        response = client.get(
            "/api/candles/SPY",
            params={"interval": "5m", "before": unix(date(2026, 9, 25)), "date": "2026-01-05"},
        )
        bad = [
            client.get("/api/candles/SPY", params={"before": value}).status_code
            for value in ("abc", "-1", "1.5", "99999999999999999999")
        ]

    assert sessions_of(response.json())[-1] == "2026-09-24"
    assert response.headers["X-Candles-End"] == "false"
    assert bad == [422, 422, 422, 422]


def test_candles_before_with_ib_failing_is_a_503(serve, ports, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 40)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        ib.history_error = ConnectionError("lost")
        response = client.get(
            "/api/candles/SPY", params={"interval": "5m", "before": unix(date(2026, 9, 25))}
        )

    assert response.status_code == 503


def test_candles_before_with_no_candles_from_ib_is_a_503(serve, ports, ib):
    ib.session_bars = weekday_bars(date(2026, 10, 22), 20)
    with serve(ports.listen()) as client:
        client.get("/api/candles/SPY", params={"interval": "5m"})
        response = client.get(
            "/api/candles/SPY", params={"interval": "5m", "before": unix(date(2026, 9, 25))}
        )

    assert response.status_code == 503
