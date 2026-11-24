# 04: Confirming reuses the contract the preview chose

**What to build:** `Orders.preview` of an option in `auto` remembers the contract it picked (`con_id`, key: symbol, call/put, the `opt_*` fields of the effective config, the account's mode) for `PICK_SECONDS` (10 s). `place` of the same key within that time skips the spot/window/40-line selection: it re-quotes only that contract (the existing `con_id` path of `_plan_option`), then plans as always. Anything stale or different (key changed, expired, no quote now, now fails the filters) falls back to the full selection. The risk rules (Daily Loss Limit, opposite holding, Budget, quantity) and the entry price are recomputed at every order.

**Blocked by:** 03

**Status:** needs-triage

- [ ] A preview then a place within 10 s requests lines for one contract only (fake `IB` counts `reqMktData`)
- [ ] After 10 s, after a settings change that affects the selection or with a different symbol/side, `place` selects again
- [ ] The cached contract with no quote or now failing a filter is not bought: the full selection runs instead (or it refuses as today)
- [ ] Daily Loss Limit reached or an opposite holding appearing between preview and place still refuses
- [ ] The price and bracket legs of the order come from the fresh quote, not from the preview
- [ ] A manual selection (`con_id` given) is unaffected
- [ ] `docs/ARCHITECTURE.md` updated

## Notes

The cache only remembers *which contract*, never prices or quantities. Auto-confirm (`autoConfirms`) is the main beneficiary: preview + place no longer pay the selection twice. The frontend needs no change.
