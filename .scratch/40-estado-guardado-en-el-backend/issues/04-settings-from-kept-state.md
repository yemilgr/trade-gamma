# 04: Settings applied from kept state at startup

**What to build:** `settings.py` / `config.py` read the `settings` row at startup and apply it before the first cycle (recorded tickers, cycle, IB host). `PUT /api/settings` writes the row (through the issue-01 path, so it is broadcast and backed up) and applies live as today; `GET /api/settings` keeps `{env, effective}`. Remove the page's re-send of the set on each `/ws` connection (backend side: nothing waits for it). Keep the `settings` `/ws` message that makes each chart reload.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Backend started with a stored override uses it with no page connected
- [ ] `PUT /api/settings` persists across a restart
- [ ] Resetting a field or all of them updates the row and returns to the environment value
- [ ] `API_PORT` and `DB_PATH` still refused
- [ ] Existing settings tests (`test_config.py` and friends) updated and green
