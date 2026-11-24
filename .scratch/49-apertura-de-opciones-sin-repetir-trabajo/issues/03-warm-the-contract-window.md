# 03: Warm the option contract window before the first preview

**What to build:** when a ticker becomes the active chart's (or the Open dialog for a call/put opens), the backend calls `contracts.options` for it in the background so `_bands` is filled before the first preview. Errors and `NoAnswer` are swallowed (the preview will ask again); one warm-up per ticker per session date; never blocks the chart's own data.

**Blocked by:** none

**Status:** needs-triage

- [ ] After the warm-up the first preview makes no `reqSecDefOptParams` nor option `reqContractDetails` (fake `IB` counts them)
- [ ] A failing or unanswered warm-up doesn't break the chart nor the preview
- [ ] Switching tickers quickly doesn't pile up requests (one in flight per ticker)
- [ ] Indices and tickers with no options are tolerated (`UnknownTicker`)
- [ ] `docs/ARCHITECTURE.md` updated

## Notes

Decide the trigger (a `POST /api/orders/warm` from the dialog, or backend-side when the active ticker changes) with the ticket 01 log from spec 48: if `contracts.options` is already cached in practice, drop this ticket.
