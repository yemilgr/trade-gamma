# 07: History stitched across rolls

**What to build:** a continuous future's history goes back past its rolls. Each session's candles come from the contract that was its front month that session, unadjusted, so every price on the chart is one that really traded. A whole session belongs to one month, and the roll happens at a session's start. Scrolling left fetches the earlier stretch from expired contracts, as on a stock, back to IB's limit. When the front month changes, the chart tells once: `Rolled to MNQ Jun27`. Cached candles, drawings and alert levels keep their prices.

Past rolls are placed by the rule ticket 01's note settles: IB's own roll session, if it can be read, else the product's CME roll date. Spec: [../spec.md](../spec.md), "Historia y roll"; ADR [0031](../../../docs/adr/0031-futures-history-is-stitched-unadjusted.md).

**Blocked by:** 01, 04

**Status:** ready-for-agent

- [ ] A calendar of front months gives each session of a continuous future its `FUT`: the current one from qualifying the `CONTFUT`, the past ones from the product's expirations (`includeExpired`) and the roll rule; it is kept with the candle cache
- [ ] Each session's candles are asked for from its `FUT`, with an `endDateTime` on that `FUT`; never from the `CONTFUT`
- [ ] The history (20 sessions) and the earlier stretch work across rolls; the earlier stretch ends where IB has no more (2 years past expiration) and says so, as on a stock
- [ ] Candles once cached are never rewritten by a roll
- [ ] When the front month changes, the next session starts on the new contract and the chart shows `Rolled to <ROOT> <Mon><YY>` once
- [ ] Drawings and alert levels keep their prices across a roll
- [ ] The fake IB lists a product's months, expired included, and serves each one's bars
- [ ] pytest through the endpoints: two sessions either side of a roll come from two `FUT`s, unadjusted; the earlier stretch reaches an expired month; no request goes to the `CONTFUT`; a roll during an open chart starts the next session on the new month
- [ ] vitest: the roll notice is shown once per roll
- [ ] `docs/ARCHITECTURE.md` describes the calendar of front months and the stitching
