# 01: Kept-state table and REST API

**What to build:** `kept_state` table in `store.py` (created with the rest of the schema), and `GET /api/kept-state`, `PUT /api/kept-state/{key}`, `DELETE /api/kept-state/{key}` in `api.py` as in the spec. Whitelist of the eleven keys (404), size cap (413), body is the JSON value plus `client_id`.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] PUT then GET returns the value; a second PUT replaces it whole
- [ ] DELETE removes it; GET omits it; deleting an absent key is fine
- [ ] Unknown key → 404; value over the cap → 413
- [ ] Works with IB down
- [ ] The table is created on an existing `tradekit.sqlite` with no data loss
- [ ] pytest (`test_store.py`, a new `test_kept_state.py`)
