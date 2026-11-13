# 02: Broadcast of changes over /ws

**What to build:** every PUT/DELETE of issue 01 sends `{type: "kept_state", key, value | null}` over `/ws` to every connected client except the one whose `client_id` made the write. Follow the architecture doc's rules for `/ws` messages (`streams.py`).

**Blocked by:** 01

**Status:** resolved

- [ ] Two sockets: a PUT from A's `client_id` reaches B, not A
- [ ] DELETE sends `value: null`
- [ ] A PUT with no `client_id` reaches every client
- [ ] pytest

## Notes

The sender is identified by the `?client_id=` of its `/ws` URL; a DELETE takes `client_id` as a query parameter. The page (issue 05) must open `/ws?client_id=<id>` with the same id it sends in its writes.
