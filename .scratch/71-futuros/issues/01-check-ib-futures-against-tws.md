# 01: Check how IB gives futures, against TWS

**What to build:** a note in this spec's folder (`ib-futures.md`) with what IB really answers about futures. The decisions that depend on it rest on documentation that IB doesn't confirm: where the launcher finds futures (ticket 05) and the rule that places past rolls (ticket 07). This ticket reads from IB and changes no code; it needs TWS or IB Gateway running. Spec: [../spec.md](../spec.md), "Búsqueda" and "Historia y roll"; ADRs [0030](../../../docs/adr/0030-futures-are-continuous-tickers-with-a-1-suffix.md) and [0031](../../../docs/adr/0031-futures-history-is-stitched-unadjusted.md).

**Blocked by:** None (can start immediately)

**Answer:** [../ib-futures.md](../ib-futures.md), with the probes `probe_ib_futures.py` and `probe_ib_rolls.py` beside it. It changed three decisions of the spec, taken with the user on 2026-12-20:
- **Regular hours**: a future's regular hours are a fixed 9:30 to 16:00 ET, not IB's `liquidHours`, which run to 17:00 ET.
- **Roll**: one rule, 5 sessions before the last trading day, for the past and for today; the `CONTFUT` decides nothing.
- **Subscriptions**: futures without a subscription (only CME has one) are listed anyway, and show IB's error 354.

**Status:** done

- [x] What the symbol search answers for `MNQ`, `ES` and `CL`, entry by entry: its contract's secType, exchange and currency, its `derivativeSecTypes`, and whether its description holds the product's name ("Micro E-mini Nasdaq-100 Index Futures")
- [x] Whether a contract details request for a `FUT` by root alone (`MNQ`, exchange left blank) lists the product's months across exchanges, with their `longName`; this is the fallback source if the search doesn't give futures
- [x] What qualifying `ContFuture('MNQ', 'CME')` fills in: conId, month, `localSymbol`, multiplier and minimum tick, and whether it is the front month TWS shows for MNQ's continuous chart
- [x] The `tradingHours`, `liquidHours` and `timeZoneId` of the front `FUT` of ES, CL and GC, including how a holiday and an early close are written
- [x] Whether 1-minute and daily bars with `useRTH` on for ES cover 9:30 to 16:00 ET, and whether with it off they cover 18:00 to 17:00 ET
- [x] A day of `CONTFUT` bars for MNQ before its last roll, compared with the same day's bars of the month that was then front: equal (unadjusted) or off by a ratio (adjusted)
- [x] The session in which IB's continuous MNQ rolled last, compared with the CME roll date of equity index futures (the Thursday eight days before expiration)
- [x] An expired `FUT` (`includeExpired`) answers a historical request with an `endDateTime` in it
- [x] What a chart gets without the market data subscription of an exchange (NYMEX or COMEX, if one is missing): the error code and its text
- [x] The note says, for tickets 05 and 07, which path each takes
