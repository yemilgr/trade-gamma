# 04: VWAP, opening range and previous day high/low

**What to build:** the **VWAP**, **Opening range** and **Previous day high/low** switches. Their levels are the last values `indicators.ts` gives for the Gráfico fuente's candles, live ones included (today those live inside `GexChart`, which also moves the last one with the spot), computed whether or not the indicator is on. Recomputed at most once a second and only for switches that are on. The cases with no level are the spec's *Gráfico fuente*.

**Blocked by:** 03

**Status:** done

## Comments

- Candles of the Gráfico fuente: `useAlerts` has `candlesOf(index)` (`ChartViewHandle.candles()` → `GexChartHandle.candles()`, what the chart holds: loaded, live and moved by the spot). Ticket 05's RVOL can read the same.
- `candleLevels` and `CandleLevels` (the once a second) are in `alerts.ts`; they reach `alertLevels` as `LevelSources.candle`.
- Only a level whose stretch reaches today (ET) counts: candles that stop at an earlier day, as at the open before today's first one, would give that day's VWAP, range and previous day.
- The price that comes with a tick is not yet in the candles it is compared against (the chart takes it after), so the VWAP is up to a second and a tick behind.
- With the premarket on its candles are in the VWAP, as drawn.
- Not seen in a browser or with TWS: the wiring through the chart's handle is only type checked (ticket 07).
