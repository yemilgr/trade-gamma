# 05: VOLD as a lane

**What to build:** a **VOLD** switch in the Internals group. VOLD is NYSE up volume minus down volume. IB documents `VOL-NYSE` as sending up volume in `bid` and down volume in `ask` (unchanged volume in `bidSize`), so VOLD is the difference of the first two. It uses the recorder of ticket 04 (a sample every 5 s) and draws its lane the way ADD does: one point per candle, a line at 0, its value on the axis titled `VOLD`, with values in millions (`+85M`). **Built against IB's documented fields and unverified**; ticket 08 verifies it.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] The VOLD switch (rules as TICK's, tooltip "NYSE VOLD: up volume minus down volume") and its lane with a line at 0.
- [ ] The recorder records VOLD's samples too, with the same start, stop, gap and session rules.
- [ ] Values shown in millions on the axis and wherever the value is read.
- [ ] With no `bid` or `ask` the lane records nothing and doesn't crash or draw zeros.
- [ ] Tests with a fake `IB` that sends the documented fields: VOLD as `bid − ask`, the formatting in millions, the per-candle point.
