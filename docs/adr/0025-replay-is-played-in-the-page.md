# 25. A session is replayed in the page, over what was recorded

Date: 2026-12-14 · Status: accepted

## Context

The user wants to replay a past session (candles, GEX, bubbles and book) to practice. Everything is already recorded and served by REST: the candles cache, the snapshots, the trade groups and the book samples.

## Decision

- The page plays it: a clock cuts each recording to what had been recorded by then. The backend only adds the list of a session's snapshots (`GET /api/snapshots/{symbol}`).
- The chart takes a replay as a past session, so nothing live reaches it, and adds its candles one by one as the live stream does.
- The candles come from the 1-minute ones; the minute in progress, from the recorded trades or the book.
- Nothing orders from a replay.

## Considered options

- **A feed simulated by the backend** (the recordings sent over `/ws` as if live): the page would need no replay code, but the clock would be shared with live clients, seeking would be a protocol, and the scheduler, the subscriptions and the orders would all have to know whether what they hold is real.
- **Recording a replay stream** of its own: more on disk for what the existing tables already hold.

## Consequences

- Only what was recorded can be replayed: a ticker neither loaded nor recorded has candles and nothing else.
- Option charts aren't replayed, nor are alerts or the companion run over a replay.
- Simulated orders, if they come, are the page's too, on the same clock.
