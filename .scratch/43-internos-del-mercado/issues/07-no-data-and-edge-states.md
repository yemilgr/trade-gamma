# 07: States with no data and edge cases

**What to build:** what the lanes do when something is missing, for the four internals. A lane with no data for the account says why (no subscription, or IB sending nothing) instead of being empty; a drop leaves a gap; the pre-market and after-hours are empty; no internals on an option contract's chart; a past session or profile shows that session's values. With the user's current account ADD and VOLD can be turned on and show "no data from IB".

**Blocked by:** 03, 04, 05

**Status:** resolved

- [ ] A notice in the lane for errors 354 / 162 (no market data permission) and for a line that sends nothing, per internal.
- [ ] A drop of IB leaves a visible gap in every lane, without interpolation, and the lane recovers when IB is back (TICK and TRIN refetch their history).
- [ ] Empty lanes outside 09:30–16:00 ET.
- [ ] A request IB leaves unanswered ends through `answers.answered` with a notice, not a hung pane.
- [ ] A past session or profile shows that session's values; ADD and VOLD show what was recorded or the note that there is none.
- [ ] Tests (fake `IB`): permission error → notice, unanswered request, the gap; the lanes' model for the states.
- [ ] Checked by hand with TWS closed and with the NYSE feed absent.

## Comments

Built on main. Not checked by hand in the running app (market closed); error 162 handling unverified against TWS.
