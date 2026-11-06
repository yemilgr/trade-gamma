# 01: Effective settings in the backend

**What to build:** `GET /api/settings` returns `{env, effective}` and `PUT /api/settings` replaces the set of overrides (204), all in memory, nothing written to disk. `env` is what `Config.from_env` read; `effective` is `env` with the overrides laid over. The 11 settable fields are those of spec 24's table (not `API_PORT` nor `GEX_DB_PATH`); an unknown field, one of those two, or a value out of its range is a 422 `{"error", "field"}`. A value of the environment out of range still works as today. No IB needed. See spec 24 and ADR 0005.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The ranges of the spec's table are validated in one place and tested (edges included)
- [ ] `PUT` replaces the whole set (an empty one clears it); `GET` shows `env` untouched by overrides
- [ ] A watchlist override of `[]` is an override ("none"), different from no override
- [ ] 422 for an unknown field, `API_PORT`, `GEX_DB_PATH` and out-of-range values; the previous set is kept
- [ ] pytest against the fake IB; the answers need no IB connection
