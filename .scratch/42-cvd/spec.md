# 42 — Cumulative volume delta (CVD)

Date: 2026-11-14 · Status: implemented (branch cvd)

Vocabulary: [`GLOSSARY.md`](../../GLOSSARY.md) (**indicator**, **VWAP**, **interval**, **session**, **RVOL**). Model: [`12-indicadores`](../12-indicadores/spec.md) (indicators computed in the browser from the candles of the interval shown) and RVOL's own pane.

## Problem Statement

The chart shows candles, volume, RVOL, the GEX and the liquidity map, but nothing that says whether the volume of a session was mostly buying or selling. A trader reading a GEX level wants to know if the price is being pushed through it by aggressive buyers or sellers, and has to open another platform to see a cumulative volume delta.

## Solution

A new indicator, **CVD**, in the Indicators menu's **Volume** group next to the VWAP, off by default. Turned on, it draws a thin line in a pane of its own under the volume and RVOL: the running sum, from the first candle of the session, of an **estimate** of each candle's delta (buy volume minus sell volume). IB's candles carry only total volume, so the delta is estimated from where each candle closes in its range, and the menu says so. The line follows the interval shown and the live candle, has a faint zero line and shows its current value on its axis.

## User Stories

1. As a trader, I want a **CVD** switch in the Indicators menu's Volume group, so that I can add and remove it without leaving the chart.
2. As a trader, I want the switch off the first time, so that the chart doesn't fill with panes I didn't ask for.
3. As a trader, I want the menu to say the CVD is estimated, so that I don't mistake it for the real delta of the tape.
4. As a trader, I want the CVD in a pane of its own under the candles, so that its scale doesn't squash the price.
5. As a trader, I want that pane to share the candles' time axis and crosshair, so that I can read the delta at the candle I'm pointing at.
6. As a trader, I want the CVD pane under the RVOL pane when both are on, in the order volume, RVOL, CVD, so that the panes don't overlap or compete.
7. As a trader, I want each candle's delta to be positive when it closes near its high and negative when it closes near its low, so that the line rises on buying candles and falls on selling ones.
8. As a trader, I want a candle with no range to count as buying, selling or nothing by whether it closed above, below or at its open, so that it still contributes.
9. As a trader, I want the sum to start from zero at the first candle of each session, so that the level means something and doesn't drift across days.
10. As a trader, I want only the last session of the candles I see drawn, as the VWAP does, so that earlier sessions don't fill the pane with lines.
11. As a trader, I want the pre-market candles to count, and the sum to start at the pre-market open, when the pre-market is on, and to start at 09:30 ET when it is off, so that the CVD agrees with the VWAP.
12. As a trader, I want the live candle to count and the last point to move with it, so that the value on the axis is the one of now.
13. As a trader, I want a faint line at zero, so that I can see whether the session's delta is net positive or negative.
14. As a trader, I want the current value on the pane's axis with the title `CVD` and the line's color, so that I can read it without the cursor.
15. As a trader, I want the line to recalculate when I change the interval, so that it is always the delta of the candles I see.
16. As a trader, I want it to follow the candles on a past session or profile, so that I can look at an earlier day's CVD.
17. As a trader, I want it gone with the candles when I change the ticker, and back when the new ones load, so that tickers don't mix.
18. As a trader looking at an index (SPX, NDX, RUT), I want the switch disabled with the note "no volume", without losing whether I had it on for other tickers, so that I understand why there is no CVD and it comes back on a stock.
19. As a trader on the daily interval, I want the switch disabled with "not on 1d", as the VWAP, so that I'm not shown a per-session sum made of one candle.
20. As a trader looking at an option contract's chart, I want no CVD offered, so that I don't read a noisy estimate from thin candles.
21. As a trader, I want the menu's summary to include CVD when it is on, so that I know what is on without opening it.
22. As a trader, I want the page to remember whether the CVD is on through the kept state, so that it is still on after a reload, in every chart of a layout that shows it.
23. As a trader, I want its color to be a token of every theme and not to be confused with the GEX levels or the other indicators, so that I don't take it for another line.
24. As a trader, I want the page to work as before if the CVD's state can't be kept, starting with it off.
25. As a trader, I want a tooltip on the menu entry, "Cumulative volume delta, estimated from the candles", so that I know what it is.

## Implementation Decisions

- **Computed in the frontend**, like the other indicators, from the candles of the interval shown, the live candle included. No backend, API, cache or IB request is added.
- **The delta estimate** per candle: `volume × (2 × (close − low) / (high − low) − 1)`; with `high = low`, `+volume`, `−volume` or 0 by close above, below or equal to open. Chosen over a tick rule (close against the previous close), which turns the delta into noise on candles that close near the middle.
- **The sum** is the running total of the deltas, restarting from zero at the first candle of each session; the candles of the session are the ones the VWAP uses, so the pre-market counts exactly when it counts for the VWAP (the whole-day indicators of spec 30). Only the last session of the candles shown is drawn.
- **The indicator** is a new entry of the indicators' model, in the Volume group after the VWAP, with its name, its axis title `CVD`, its color token, its notice (`no volume` for an index, `not on 1d` on the daily interval, both disabling the switch), and the tooltip text. Its state follows the other indicators' kept state, off by default.
- **Where it is drawn**: a line series in a sub-pane of the chart, like RVOL's, created when the indicator is on and removed when it is off, a stretch factor like RVOL's. Its pane is under RVOL's when both are on. It shows a zero line and the last value on its axis. It doesn't touch the price scale.
- **Not offered** on an option contract's chart (spec 31).
- **A new color token** `--indicator-cvd` in every theme, apart from the GEX and the other indicators' colors.
- **Not offered or computed** when its switch is off.
- The docs (`docs/ARCHITECTURE.md`, the glossary entry for the indicator if it lists them) are updated with the change.

## Testing Decisions

- A good test drives the public behavior of a module (what a function returns for some candles, what the dropdown says), not how it gets there.
- The seam is the **indicators' model** (`indicators.test.ts`, vitest): the sum for a session of candles (closing at the high, at the low, in the middle, with no range), its restart at each session and that only the last is drawn, the pre-market counted as for the VWAP, the live candle moving the last point, no points for candles without volume, the entry's notices (`no volume`, `not on 1d`) and where it sits in the dropdown and its summary. Prior art: the VWAP, RVOL and live candle blocks in the same file.
- The kept state (that the id is stored, restored and off by default) uses the existing indicator-layers and kept-state tests; no new seam.
- The pane in the chart isn't tested automatically, as RVOL's; it is checked by hand in the running app (pane order, zero line, axis value, switching ticker and interval).
- No backend tests: nothing changes there.

## Out of Scope

- The real delta from the aggressor side (the liquidity trades stream or `reqHistoricalTicks`), live or historical: a spec of its own if the estimate falls short.
- CVD as candles (open, high, low, close of the running delta), divergence signals, or a configurable reset or lookback.
- A CVD on option contract charts or on the daily interval.
- A change to the backend or to IB requests.

## Further Notes

- The estimate is only as good as the candle's shape: on a wide candle that closes mid-range it reads about zero even if both sides traded heavily. This is why the menu and tooltip call it estimated.
- The ticket split, if wanted: (1) the model and tests in `indicators.ts`; (2) the sub-pane, the color tokens and the menu entry.
- **Accuracy (2026-11-14)**: compared with TradingView on META's last session, the estimate is noisy and ended at 598K against TradingView's 1.49M, and misses the closing auction's jump. TradingView sums lower-timeframe (1m or 1s) candles, each counted up or down by its close against its open. Decision: keep it as it is and mark it in the UI as an approximate reference (menu note `approximate`, a tooltip saying it differs from tick-based CVDs). A later spec can compute it from 1m candles (the backend's cached ones) or from real ticks (`reqHistoricalTicks`).
