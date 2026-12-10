# 04: VWAP, opening range and previous day high/low

**What to build:** the **VWAP**, **Opening range** and **Previous day high/low** switches. Their levels are the last values `indicators.ts` gives for the Gráfico fuente's candles, live ones included (today those live inside `GexChart`, which also moves the last one with the spot), computed whether or not the indicator is on. Recomputed at most once a second and only for switches that are on. The cases with no level are the spec's *Gráfico fuente*.

**Blocked by:** 03

**Status:** ready-for-agent
