# 07: Fewer option lines to wait for

**What to build:** the automatic choice of a call or put asks IB for fewer lines and waits less for them, with the same contract chosen. Today `_quotes` opens a line per candidate (each one through the request queue) and waits up to `QUOTE_SECONDS` (3 s) or `QUOTE_QUIET_SECONDS` (0.3 s) without changes, and the placement quotes the remembered contract again. Lowest priority: do it only if ticket 01's numbers show this is where an option Open spends its time. Spec: [../spec.md](../spec.md), user story 11.

**Blocked by:** 01, 02

**Status:** wontfix

- [ ] With the timing from ticket 01, say in Comments where an option Open's time goes (spot, window, quotes, the re-quote on placement) before building anything
- [ ] If the quotes: ask for candidates in order of closeness to the target delta and decide as soon as enough of them have sent, keeping `rank`'s result for the same data
- [ ] If the re-quote on placement: reuse the quote of the preview when it is younger than a constant and still passes the filters; the price is the order's own, taken from the live line
- [ ] Same contract chosen for the same quotes (existing `test_options.py` cases pass untouched)
- [ ] Docs: `docs/ARCHITECTURE.md` (options), spec 48 and 49's notes

## Comments

Not built (2026-12-15): the user closed the spec. This was the lowest priority and depended on ticket 01's numbers showing that an option Open spends its time on the quotes; nobody measured it. Reopen it if an option Open feels slow. Spec 50's ticket 01 waited for the same measurement; also wontfix.
