# 04: Events wake the companion, within limits

**What to build:** the events of the spec's *Cuándo piensa*, detected in the page reusing `alerts.ts` whatever the Alerts switches say. The backend enforces the minimum interval (joining what arrives meanwhile), the periodic review, the daily cap, the stop above 80 % of the 5-hour window, one call at a time, the dedupe between clients and the stale mark. The **Companion** settings group the call counter and the subscription's usage. An automatic call with no rule that applies, or only a `Wait`, draws no card.

**Blocked by:** 03

**Status:** done

## Comments

- Done 2026-12-11. The page keeps what waits (`WakeQueue`) and asks `/api/companion/wake`; the backend answers `retry_in` until the limits allow, so the call always has fresh data.
- With two clients open the card shows only in the one whose request was served.
- A review runs as soon as the companion is turned on with a holding.
- Usage comes from `unifiedWindows` of the `RateLimitEvent` (checked with one real call). Before the first answer of a run there is no usage, so the 80 % stop can't act on that call.
- Not tried with live market data (ticket 09).
