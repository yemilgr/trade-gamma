# 05: New liquidity wall and RVOL

**What to build:** the **New liquidity wall** (`Needs liquidity loaded`) and **RVOL ≥ 2×** switches, with the spec's *Muro nuevo* and *RVOL* rules in `alerts.ts` (vitest) and their texts. Walls come from the Gráfico fuente's recorded plus live samples and its wall options, also with the map layer off (today `ChartView` empties `samples` then). Don't run `walls()` over the whole session twice for the same samples.

**Blocked by:** 04

**Status:** ready-for-agent
