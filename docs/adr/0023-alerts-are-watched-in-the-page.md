# 23. Alerts are watched in the page, for the tickers on the charts

Date: 2026-12-11 · Status: accepted

## Context

The user wants a popup and a sound when the price crosses a level, a wall appears in the book or RVOL reaches 2×. VWAP, opening range, previous day high/low, RVOL and walls are computed only in the frontend (`indicators.ts`, `liquidity.ts`), from the data of the tickers the charts show.

## Decision

- The page evaluates the alerts, only for tickers a chart shows live. Nothing is recorded.
- A crossing is the live price changing sides, not a candle's close.
- One global switch per kind of alert, not per ticker or per level.

## Considered options

- **Watching in the backend** (watchlist or recorded tickers, app closed too): every indicator and the walls written again in Python and kept equal to the page's, and more IB market data lines.
- **IB's or TradingView's alerts**: they know prices, not our GEX levels, walls or RVOL.

## Consequences

- No alerts with the app closed or for a ticker on no chart.
- A page open twice (browser and desktop app) alerts twice.
- Moving the watching to the backend later means porting the calculations.
