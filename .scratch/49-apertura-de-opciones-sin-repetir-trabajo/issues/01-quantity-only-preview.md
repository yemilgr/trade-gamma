# 01: Changing the quantity doesn't choose a contract again

**What to build:** the pick the preview remembers (spec 48 ticket 04) is also read by `preview`: a request with the same key and a different `quantity` within `PICK_SECONDS` re-quotes only the chosen contract and recomputes quantity, cost and legs. The Open dialog's 250 ms debounce stays; a typed quantity no longer starts a 20-line selection.

**Blocked by:** spec 48 ticket 04

**Status:** needs-triage

- [ ] Typing several quantities in a row requests lines for one contract after the first preview (fake `IB` counts `reqMktData`)
- [ ] A blank quantity (Budget's) and a typed one give the same contract
- [ ] The pick expiring or the settings changing makes the next preview select again
- [ ] A refusal (quantity ≤ 0, budget) is the same as before
- [ ] `docs/ARCHITECTURE.md` updated
