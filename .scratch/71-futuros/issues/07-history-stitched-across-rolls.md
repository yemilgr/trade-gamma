# 07: History stitched across rolls

**What to build:** a continuous future's history goes back past its rolls. Each session's candles come from the contract that was its front month that session, unadjusted, so every price on the chart is one that really traded. A whole session belongs to one month, and the roll happens at a session's start. Scrolling left fetches the earlier stretch from expired contracts, as on a stock, back to IB's limit. When the front month changes, the chart tells once: `Rolled to MNQ Jun27`. Cached candles, drawings and alert levels keep their prices.

Rolls are placed by one rule, for the past and for today: at the start of the session 5 sessions before the expiring month's last trading day (ticket 01: it reproduces IB's MNQ roll of 14 December 2026; IB's own rolls can only be read to within a session). What IB answers: [../ib-futures.md](../ib-futures.md). Spec: [../spec.md](../spec.md), "Historia y roll"; ADR [0031](../../../docs/adr/0031-futures-history-is-stitched-unadjusted.md).

**Blocked by:** 01, 04

**Status:** ready-for-agent

- [ ] A calendar of front months gives each session of a continuous future its `FUT`, by the roll rule over the product's months (`includeExpired`, the product's own exchange only): an expired month's sessions counted from its daily bars, the current one's from its `tradingHours`; it agrees with ticket 04's front for today, and is kept with the candle cache
- [ ] Each session's candles are asked for from its `FUT`, with an `endDateTime` on that `FUT`; never from the `CONTFUT`
- [ ] The history (20 sessions) and the earlier stretch work across rolls; the earlier stretch ends where IB has no more (2 years past expiration) and says so, as on a stock
- [ ] Candles once cached are never rewritten by a roll
- [ ] When the front month changes, the next session starts on the new contract and the chart shows `Rolled to <ROOT> <Mon><YY>` once
- [ ] Drawings and alert levels keep their prices across a roll
- [ ] The fake IB lists a product's months, expired included, and serves each one's bars
- [ ] pytest through the endpoints: the roll lands 5 sessions before the last trading day, a holiday among them; two sessions either side of a roll come from two `FUT`s, unadjusted; the earlier stretch reaches an expired month; no request goes to the `CONTFUT`; a roll during an open chart starts the next session on the new month
- [ ] vitest: the roll notice is shown once per roll
- [ ] `docs/ARCHITECTURE.md` describes the calendar of front months and the stitching
