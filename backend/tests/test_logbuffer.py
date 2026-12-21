import asyncio
import logging

from src.logbuffer import LogBuffer


def record(buffer, message, level=logging.INFO, name="src.test"):
    buffer.handle(logging.LogRecord(name, level, __file__, 1, message, None, None))


def test_it_keeps_the_last_records_with_growing_ids():
    buffer = LogBuffer(capacity=3)
    for n in range(5):
        record(buffer, f"m{n}")
    assert [e["message"] for e in buffer.entries] == ["m2", "m3", "m4"]
    assert [e["id"] for e in buffer.entries] == [3, 4, 5]


def test_since_filters_by_id_and_level():
    buffer = LogBuffer()
    record(buffer, "a", logging.DEBUG)
    record(buffer, "b", logging.WARNING)
    record(buffer, "c", logging.ERROR)
    assert [e["message"] for e in buffer.since(1)] == ["b", "c"]
    assert [e["message"] for e in buffer.since(0, "warning")] == ["b", "c"]
    assert [e["message"] for e in buffer.since(0, "ERROR")] == ["c"]
    buffer.clear()
    assert buffer.since() == []


def test_a_watcher_gets_the_kept_records_then_each_burst_and_the_root_goes_to_debug():
    async def go():
        buffer = LogBuffer(batch_seconds=0.01)
        buffer.apply_levels("INFO")
        root = logging.getLogger()
        before = root.level
        sent = []
        record(buffer, "old")
        buffer.watch(sent.append)
        assert root.level == logging.DEBUG
        assert sent[0]["reset"] and [e["message"] for e in sent[0]["entries"]] == ["old"]
        record(buffer, "one")
        record(buffer, "two")
        await asyncio.sleep(0.05)
        assert [e["message"] for e in sent[1]["entries"]] == ["one", "two"]
        assert not sent[1]["reset"]
        buffer.unwatch(sent.append)
        assert root.level == logging.INFO
        root.setLevel(before)

    asyncio.run(go())


def test_the_ws_watch_sends_the_kept_logs_and_the_rest_api_serves_and_clears_them(serve, ports):
    with serve(ports.free()) as client:
        with client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "watch_logs"})
            for _ in range(20):
                message = ws.receive_json()
                if message["type"] == "logs":
                    break
            assert message["reset"]
            ws.send_json({"type": "unwatch_logs"})
        assert client.get("/api/logs", params={"level": "warning"}).status_code == 200
        assert client.delete("/api/logs").status_code == 204
        assert client.get("/api/logs").json() == {"entries": []}


def test_ibs_echo_of_a_cancelled_historical_query_is_not_an_error():
    from src.logbuffer import CancelledQueryFilter

    def make(message):
        return logging.LogRecord("ib_async.wrapper", logging.ERROR, __file__, 1, message, None, None)

    echo = make("Error 162, reqId 26176: Historical Market Data Service error message:API historical data query cancelled: 26176")
    refused = make("Error 162, reqId 7: Historical Market Data Service error message:HMDS query returned no data")
    other = make("Error 200, reqId 8: No security definition has been found")
    for found in (echo, refused, other):
        assert CancelledQueryFilter().filter(found)
    assert (echo.levelno, echo.levelname) == (logging.DEBUG, "DEBUG")
    assert refused.levelno == other.levelno == logging.ERROR


def test_a_late_answer_to_an_ended_contract_request_is_not_an_error():
    from src.logbuffer import LateAnswerFilter

    def make(message, exc):
        return logging.LogRecord(
            "ib_async.Decoder", logging.ERROR, __file__, 1, message, None, (type(exc), exc, None)
        )

    late = make("Error handling fields: ['10', '26057', 'SPY']", KeyError(26057))
    other_message = make("Error handling fields: ['11', '1']", KeyError(1))
    other_error = make("Error handling fields: ['10', '26057', 'SPY']", ValueError("x"))
    for found in (late, other_message, other_error):
        assert LateAnswerFilter().filter(found)
    assert (late.levelno, late.levelname) == (logging.DEBUG, "DEBUG")
    assert other_message.levelno == other_error.levelno == logging.ERROR


def test_expected_continuous_future_probe_is_debug():
    from src.logbuffer import FutureDiscoveryFilter

    for message, level in [
        ("Error 200, reqId 1: no definition, contract: ContFuture(symbol='MES')", logging.ERROR),
        ("Unknown contract: ContFuture(symbol='MES')", logging.WARNING),
        ("Error 200, reqId 2: no definition, contract: Future(symbol='MES')", logging.ERROR),
    ]:
        entry = logging.LogRecord("ib_async.wrapper", level, __file__, 1, message, None, None)
        assert FutureDiscoveryFilter().filter(entry)
        assert entry.levelno == (logging.DEBUG if "ContFuture" in message else level)


def test_empty_trin_history_is_debug_but_permission_errors_remain_errors():
    from src.logbuffer import InternalHistoryFilter

    for message, expected in [
        ("Error 162, reqId 1: HMDS query returned no data: TRIN-NYSE@NYSE Trades", logging.DEBUG),
        ("Error 162, reqId 2: HMDS query returned no data: TRIN-NASD@NASDAQ Trades", logging.DEBUG),
        ("Error 162, reqId 3: HMDS query returned no data: TICK-NYSE@NYSE Trades", logging.ERROR),
        ("Error 162, reqId 4: No market data permissions for TRIN-NYSE@NYSE", logging.ERROR),
    ]:
        entry = logging.LogRecord("ib_async.wrapper", logging.ERROR, __file__, 1, message, None, None)
        assert InternalHistoryFilter().filter(entry)
        assert entry.levelno == expected
