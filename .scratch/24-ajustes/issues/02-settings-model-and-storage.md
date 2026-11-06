# 02: Settings model and kept overrides

**What to build:** `frontend/src/settings.ts`, pure: the table of fields (section, label, type, range, when it takes effect), validation and normalization (watchlists: comma-separated, upper case, each once, at most 30; an empty one is valid), `effectiveOf(env, overrides)`, and `loadSettings()` / `saveSettings(overrides)` in `localStorage` `trade-gamma.settings` (`version: 1`, only the overrides, read field by field: an unreadable or out-of-range field is dropped, the rest kept; none if it can't be read). Same ranges as ticket 01. See spec 24.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Every field of the table validates its range and type, with the message the dialog will show
- [ ] Watchlists are normalized; `""` is an override of none, absent is no override
- [ ] Reading a damaged or partial stored value keeps what is valid and never throws
- [ ] Saving works inside `try/catch` (nothing happens if storage is blocked)
- [ ] vitest in `settings.test.ts`
