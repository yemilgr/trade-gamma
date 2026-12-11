# 07: The companion's journal

**What to build:** each recommendation recorded in SQLite as the spec's *Diario del compañero* says (no quantity, average price or P&L, ADR 0024), its outcome filled in later from 1-minute candles, useful / not useful on the card, and the day's summary in the panel. The panel shows the day's cards again after a reload.

**Blocked by:** 02

**Status:** done

## Comments

- Done 2026-12-11. The outcomes are worked out when a page reads the journal (each minute while the app is open), at most every 5 minutes.
- Only a stop and target on either side of the ticker's price are followed: an option's premium is not.
- An execution is recorded as `an execution`, without its text. The model is told not to say quantity, average price or P&L in `why`, which nothing enforces.
- The journal's restore, marks and summary were checked in a browser with seeded rows; the outcomes only against the fake IB.
