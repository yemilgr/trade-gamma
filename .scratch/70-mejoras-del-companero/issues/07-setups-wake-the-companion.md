# 07: Confirmed setups wake the companion, which judges them

**What to build:** a confirmed setup wakes the companion with its prices; the model accepts it (a confidence and a `why`) or rejects it (a reason in the call's row), never changing the prices. Level crossings, walls and RVOL stop waking it; S4's hour with a holding open does. An entry no detector confirmed is marked. Spec: [../spec.md](../spec.md), *El Compañero juzga* and *Qué despierta al Compañero*; ADR 0029.

**Blocked by:** 01, 05, 06

**Status:** ready-for-agent

- [ ] Before starting: a bench run (05) over QQQ and SPY, looked at with the user, says the confirmed setups look like what they'd see on the chart
- [ ] A confirmed setup is a wake, with the setup (rule, direction, entry, stop, target, invalidation, time, regime) in the briefing
- [ ] The answer to a setup: accept with a confidence and a `why`, or reject with a reason; an accepted one is a recommendation with the detector's prices; a rejected one only leaves the call's row
- [ ] An entry E1–E4 the model proposes with no confirmed setup (Analyze now, for one) shows `not confirmed by the detector`
- [ ] Wakes: setups confirmed, S4's hour with a holding open, and the holdings' (execution, near a stop or take profit, periodic review); not level crossings, walls or RVOL, which stay alerts
- [ ] The limits of spec 57 unchanged
- [ ] pytest (accept, reject, the prices kept) and vitest (what wakes and what no longer does, the mark)
- [ ] Docs: also spec 57's *Cuándo piensa* points to this spec
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
