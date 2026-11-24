# 02: Underlying price from the open line

**What to build:** `Orders._spot` first reads the underlying's price from the ticker `Level1Lines` already streams for the active chart (last, else the middle of the quote, else the close, only if updated recently, e.g. under 5 s), and falls back to the `reqTickersAsync` snapshot through `answers.answered`. Respect that ib_async keeps one `Ticker` per contract: read it, never request or cancel it.

**Blocked by:** none

**Status:** needs-triage

- [ ] With the underlying streaming, no `reqTickersAsync` is made for the spot
- [ ] Without a line, or with a stale one, the snapshot is used as today
- [ ] An index (no bid/ask) still gets last, else close
- [ ] `docs/ARCHITECTURE.md` updated

## Notes

Check in `Level1Lines` how to ask for the current ticker and its age before designing the seam; a quote frozen by a halt must not look fresh.
