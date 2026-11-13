# 02: Broadcast of changes over /ws

**What to build:** every PUT/DELETE of issue 01 sends `{type: "kept_state", key, value | null}` over `/ws` to every connected client except the one whose `client_id` made the write. Follow the architecture doc's rules for `/ws` messages (`streams.py`).

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Two sockets: a PUT from A's `client_id` reaches B, not A
- [ ] DELETE sends `value: null`
- [ ] A PUT with no `client_id` reaches every client
- [ ] pytest
