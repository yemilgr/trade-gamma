# 05: New liquidity wall and RVOL

**What to build:** the **New liquidity wall** (`Needs liquidity loaded`) and **RVOL ≥ 2×** switches, with the spec's *Muro nuevo* and *RVOL* rules in `alerts.ts` (vitest) and their texts. Walls come from the Gráfico fuente's recorded plus live samples and its wall options, also with the map layer off (today `ChartView` empties `samples` then). Don't run `walls()` over the whole session twice for the same samples.

**Blocked by:** 04

**Status:** done

## Comments

- Pieces: `NewWalls` and `RvolAlerts` in `alerts.ts`; `useAlerts` gains `onCandle` (RVOL, as the live candles arrive) and an effect that looks for walls in `ChartViewHandle.samples(symbol)`, the chart's merged samples whether or not the map is drawn.
- `walls()` now keeps what it worked out of each array of samples and options, so with the map on the heatmap and the alerts share one computation.
- The spec says "regular session and `live` data" under crossings only; walls and RVOL alert only then too.
- No wall baseline until the latest run of samples with no gap over 20 s lasts as long as a wall (`wallSeconds`): else one already in the book would alert once it had lasted. A new gap takes the baseline again, as do the recorded samples loaded again (first answer, IB or backend back, wake or the window back into view).
- Several walls appearing at once are one popup each (grouping is the spec's only for crossings).
- RVOL: only the candle already above at the start is silenced; the next one that reaches 2× alerts. After an alert, a closed candle below 2× is needed.
- Not seen in a browser or with TWS: the wiring in `useAlerts`, `App` and `ChartView` is only type checked (ticket 07).
