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
