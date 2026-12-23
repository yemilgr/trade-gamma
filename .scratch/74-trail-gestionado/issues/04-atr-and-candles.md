# 04: Trail by Candle ATR and by candles

**What to build:** the `ATR` and `Candles` modes, and `Move: Candle close` for the others. Spec: [../spec.md](../spec.md).

**Blocked by:** 03

**Status:** done

- [x] Candle ATR: 14 closed candles of the trail's interval, Wilder; not the daily ATR
- [x] `Candles`: the low (or high) of the last N closed candles, a tick beyond
- [x] The interval is the chart's when placed (`5m` on a daily chart); changing or closing the chart changes nothing
- [x] The candle in progress never counts
- [x] The click sets only the starting stop, which stays until the level is better; dragging moves the stop and the trail goes on from there
- [x] With too few candles it isn't placed, saying why
