# 01: Connection without read-only, and the paper/live guard

**What to build:** Drop `readonly=True` from `IBConnection.connect()` and add trade-kit's guard (`IBClient.connect` / `IB_PORTS` in `../trade-kit/src/ib_client.py`). With a paper port (7497, 4002) and a live one (7496, 4001) both listening, don't connect: report an error naming both. A port whose mode disagrees with the account id (`D…` is paper) disconnects with an error. Expose the account's mode as the Account already does. See "Conexión" in spec 25 and ADR 0006.

**Blocked by:** None

**Status:** needs-triage

- [ ] Paper and live both listening: no connection, an error that says why, status `disconnected`
- [ ] A mismatch between port mode and account id disconnects
- [ ] One listening port connects as before, not read-only
- [ ] Reconnection (`keep_connected`, `reconnect_now`) behaves the same with the guard
- [ ] pytest with the fake IB and local listening sockets
- [ ] CLAUDE.md (`ib_conn.py`) updated
