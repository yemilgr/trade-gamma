# 03: Holdings in the briefing

**What to build:** the backend adds the ticker's holdings (options under their underlying) to the briefing, with no account number or balances, so the cards can say `Take partial`, `Close` and `Move stop`. A holding whose ticker is on no chart is analyzed from the account data alone and its card says so.

**Blocked by:** 02

**Status:** done

## Comments

- Done 2026-12-11. The holdings are added by the backend (`companion_holdings.py`) from the account it already holds.
- A ticker on no chart can't be reached with Analyze now (it is of the active chart): its account-only briefing is what the events and reviews of ticket 04 send.
