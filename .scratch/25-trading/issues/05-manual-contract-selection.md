# 05: Manual contract selection from the chain

**What to build:** With `OPT_SELECTION` = `manual`, the call/put dialog lists the side's contracts of the first two expirations (selector of expiration, strikes around the spot, `OPT_NUM_STRIKES`): strike, bid, ask, spread, delta, volume, OI. The contract `auto` would choose is preselected; arrows and mouse change it, Enter confirms. Contracts failing the quality filters are marked with their reason but selectable. The Budget and the daily loss limit still rule: if not one contract fits the Budget, the Open is refused. Backend: an endpoint for the chain (or the preview taking a `conId`), the order taking the chosen contract.

**Blocked by:** 04

**Status:** needs-triage

- [ ] In `manual` the chain shows with the `auto` pick preselected; in `auto` nothing changes
- [ ] A contract that fails a filter shows its reason and can still be bought
- [ ] A chosen contract beyond the Budget is refused with its reason
- [ ] Changing the setting takes effect on the next dialog, no reload
- [ ] pytest with the fake IB; vitest for the table's model and keyboard
- [ ] CLAUDE.md updated
