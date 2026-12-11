# 04: Events wake the companion, within limits

**What to build:** the events of the spec's *Cuándo piensa*, detected in the page reusing `alerts.ts` whatever the Alerts switches say. The backend enforces the minimum interval (joining what arrives meanwhile), the periodic review, the daily cap, the stop above 80 % of the 5-hour window, one call at a time, the dedupe between clients and the stale mark. The **Companion** settings group the call counter and the subscription's usage. An automatic call with no rule that applies, or only a `Wait`, draws no card.

**Blocked by:** 03

**Status:** ready-for-agent
