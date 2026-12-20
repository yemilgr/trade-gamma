# 31. A continuous future's history is stitched from its real contracts, unadjusted

Date: 2026-12-20 · Status: accepted

## Context

IB serves a continuous future's bars (`CONTFUT`), but with three limits:
- It refuses an `endDateTime` on one (error 10339, TWS 10.30 and later), so the earlier stretch can't be paged back. More history can only be asked for counting back from now.
- The TWS guide describes a ratio back-adjustment at each roll. If the API's bars are adjusted, the old prices aren't the ones traded, and they change at every roll.
- IB doesn't document when its continuous series rolls.

## Decision

A continuous future's candles are asked for session by session from the contract that was its front month that session (`FUT`, with `includeExpired` for the expired ones). They are stitched with no adjustment:
- A whole session (18:00 to 17:00 ET) belongs to one contract.
- The roll happens at a session's start, to the month IB then gives for the `CONTFUT`.
- On the chart the roll is a visible jump, and the chart says once that it rolled.
- Drawings and alerts keep their prices.

## Considered Options

- **IB's `CONTFUT` bars.** They show no jumps, but they break the earlier stretch, they may not be real prices, and cached candles would go stale at each roll.
- **Back-adjusting the stitched series ourselves.** The chart would be smooth, but every cached candle, drawing and alert level would have to be rewritten at each roll.

## Consequences

- Cached candles never change once written, as with stocks.
- The earlier stretch works, back to IB's limit on expired futures (2 years past expiration).
- Levels drawn before a roll sit off the new contract's price by the calendar spread. The user moves them if they want.
