# 07: Confirmed setups wake the companion, which judges them

**What to build:** a confirmed setup wakes the companion with its prices; the model accepts it (a confidence and a `why`) or rejects it (a reason in the call's row), never changing the prices. Level crossings, walls and RVOL stop waking it; S4's hour with a holding open does. An entry no detector confirmed is marked. Spec: [../spec.md](../spec.md), *El Compañero juzga* and *Qué despierta al Compañero*; ADR 0029.

**Blocked by:** 01, 05, 06

**Status:** resolved

- [ ] Before starting: a bench run (05) over QQQ and SPY, looked at with the user, says the confirmed setups look like what they'd see on the chart
  - The user was shown the QQQ/SPY run and then told me to start ticket 07. ("me" is the coordinating agent; nothing was recorded about whether the setups look right, so the box is left unticked.)
- [x] A confirmed setup is a wake, with the setup (rule, direction, entry, stop, target, invalidation, time, regime) in the briefing
- [x] The answer to a setup: accept with a confidence and a `why`, or reject with a reason; an accepted one is a recommendation with the detector's prices; a rejected one only leaves the call's row
- [x] An entry E1–E4 the model proposes with no confirmed setup (Analyze now, for one) shows `not confirmed by the detector`
- [x] Wakes: setups confirmed, S4's hour with a holding open, and the holdings' (execution, near a stop or take profit, periodic review); not level crossings, walls or RVOL, which stay alerts
- [x] The limits of spec 57 unchanged
- [x] pytest (accept, reject, the prices kept) and vitest (what wakes and what no longer does, the mark)
- [x] Docs: also spec 57's *Cuándo piensa* points to this spec
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

The page's detectors now wake the companion (`setupWakes.ts`, `useSetups` also running with the panel closed while the companion is on) and the backend asks it to accept or reject each setup, keeping the detector's prices; crossings, walls and RVOL no longer wake it; S4's hour with a holding open does. See `docs/ARCHITECTURE.md`.

How the spec's gaps were read:

- One trade, one call: a setup confirmed again while the earlier one's trade (simulated by S1-S4, as the bench) is still open wakes nothing.
- Woken only by setups confirmed since the companion was switched on (it is off when the page loads), up to 5 minutes old, once the next candle of the chart is in.
- The backend answers a setup and S4's hour once however late another page sends it, in memory: not through a restart of the backend.
- S4's wake is at the hour itself (15:30 ET options, 15:55 shares), not before; on a half day it doesn't come.
- An accepted setup is always a new card, never a repeat of an earlier one of the same rule.
- A rejected setup's why goes after the call's `reason`.
- `not confirmed by the detector` is worked out in the page, not stored: an entry has a setup if one of its rule and direction had its trade open when the card was said, or has its entry and stop. A ticker on no live chart is not marked.
- An accepted entry pops up and sounds nothing, as entries didn't before (spec 57): with the panel closed it is seen on opening it.

The level crossings' removal has no test of its own: the hook no longer watches alerts. Not checked in a browser with a backend, nor with the real model or an open market.
