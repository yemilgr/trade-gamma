# 06: Trail shares outside regular hours

**What to build:** the trail of shares goes on in the pre-market and after hours, with an `STP LMT`. Spec: [../spec.md](../spec.md).

**Blocked by:** 04

**Status:** done

- [x] A plain `STP` is replaced once, at its first change outside regular hours, through the existing path (`outside_rth`)
- [x] The limit keeps its distance as the trigger moves
- [x] With no new candles, `Candles` and `Candle close` leave the stop, and `ATR` uses the last Candle ATR known
- [x] The premium trail of an option doesn't move outside regular hours
- [x] The preview says that a jump past the limit leaves it unfilled
