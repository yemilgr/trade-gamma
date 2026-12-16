# 05: Manual contract selection from the chain

**What to build:** With `OPT_SELECTION` = `manual`, the call/put dialog lists the side's contracts of the first two expirations (selector of expiration, strikes around the spot, `OPT_NUM_STRIKES`): strike, bid, ask, spread, delta, volume, OI. The contract `auto` would choose is preselected; arrows and mouse change it, Enter confirms. Contracts failing the quality filters are marked with their reason but selectable. The Budget and the daily loss limit still rule: if not one contract fits the Budget, the Open is refused. Backend: an endpoint for the chain (or the preview taking a `conId`), the order taking the chosen contract.

**Blocked by:** 04

**Status:** done

- [x] In `manual` the chain shows with the `auto` pick preselected; in `auto` nothing changes
- [x] A contract that fails a filter shows its reason and can still be bought
- [x] A chosen contract beyond the Budget is refused with its reason
- [x] Changing the setting takes effect on the next dialog, no reload
- [x] pytest with the fake IB; vitest for the table's model and keyboard
- [x] CLAUDE.md updated

## Comments

2026-12-16: "A contract that fails a filter shows its reason and can still be bought" no longer holds. It still shows its reason, but the backend refuses its preview and its order, and Settings shows the filters in `manual` too.
