# 03: Zero gamma and GEX majors

**What to build:** the **Zero gamma** and **GEX majors** switches, with `Needs GEX loaded` under them. Introduces the spec's **Gráfico fuente** (pure, with vitest), which gives the metric; the levels come from the ticker's live profile, whether or not the layers are drawn. A new cycle that moves a level over a still price does not alert.

**Blocked by:** 01

**Status:** done

## Comments

- Gráfico fuente: `sourceChart(watchedCharts(reports), symbol)` in `alerts.ts`, giving `{index, symbol, interval}`. `useAlerts` now gets `configs` (`layout.charts`, by the same index) beside the reports: tickets 04 and 05 read the opening range minutes and the wall options from `configs[source.index]`, and its candles by that index. A new kind of level goes in a new optional field of `LevelSources`.
- The level keys carry the metric (`zg:VOL`, `major:OI+`), so another metric (or another source chart) is another level, which takes its side with the next price without alerting.
- A profile the chart doesn't draw (from before the latest session, GEX not loaded, or any on a daily chart) gives no levels.
- `Needs GEX loaded` is always shown under the two switches: the menu is of the whole app, not of a ticker.
- Removed ticket 01's "sides again after 60 s without a price" (spec, code, tests, docs). It also was what kept the opening gap quiet for a ticker with no price between one session and the next, so `Crossings` now takes the sides again with the first price of another ET date.
- Not seen in a browser or with TWS: `useAlerts`' wiring is only type checked (ticket 07).
