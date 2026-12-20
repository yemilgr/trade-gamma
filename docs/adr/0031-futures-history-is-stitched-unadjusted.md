# 31. A continuous future's history is stitched from its real contracts, unadjusted

Date: 2026-12-20 · Status: accepted

## Context

IB serves a continuous future's bars (`CONTFUT`), but with three limits, checked against TWS on 2026-12-20 (`.scratch/71-futuros/ib-futures.md`):
- It refuses an `endDateTime` on one (error 10339), so the earlier stretch can't be paged back. More history can only be asked for counting back from now.
- Its bars are ratio back-adjusted: before MNQ's December 2026 roll, its closes were MNQZ6's times 1.0105. The old prices aren't the ones traded, and they change at every roll.
- IB doesn't document when it rolls. Its adjusted bars place its rolls only to within a session: about 5 sessions before the last trading day in MNQ, about 3 in CL, never on CME's roll date.

## Decision

A continuous future's candles are asked for session by session from the contract that was its front month that session (`FUT`, with `includeExpired` for the expired ones). They are stitched with no adjustment:
- A whole session (18:00 to 17:00 ET) belongs to one contract.
- The roll happens at the start of the session 5 sessions before the expiring month's last trading day, counted on that month's own sessions. The same rule places past rolls and the current front, so history and live data never disagree. It reproduces IB's MNQ roll of 14 December 2026 exactly; CL rolls one or two sessions earlier than IB's.
- On the chart the roll is a visible jump, and the chart says once that it rolled.
- Drawings and alerts keep their prices.

## Considered Options

- **IB's `CONTFUT` bars.** They show no jumps, but they break the earlier stretch, their prices aren't the ones traded, and cached candles would go stale at each roll.
- **Back-adjusting the stitched series ourselves.** The chart would be smooth, but every cached candle, drawing and alert level would have to be rewritten at each roll.

## Consequences

- Cached candles never change once written, as with stocks.
- The earlier stretch works, back to IB's limit on expired futures (2 years past expiration).
- Levels drawn before a roll sit off the new contract's price by the calendar spread. The user moves them if they want.
