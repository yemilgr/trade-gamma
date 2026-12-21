# 10: An invalidated recommendation wakes the companion about its holding (S3)

**What to build:** when a recommendation that was taken (it backs a holding) is invalidated, the page wakes the companion, which judges the close by S3. Spec: [../spec.md](../spec.md), *Qué despierta al Compañero*.

**Blocked by:** 07, 09

**Status:** resolved

- [x] The wake: a `taken` card invalidated while its holding is open, once per card, with what was invalidated in the briefing
- [x] Its `Close` card announces as any new card
- [x] vitest (the wake once, none with the holding closed or the card not taken)
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

`invalidationWakes` (`frontend/src/cardStates.ts`) gives the wake of each `taken` card invalidated while its holding is open; `useSetups` hands it to the companion's queue, with the panel closed too, never in the replay, and the backend answers its key (`invalidated:<card id>`) once. See `docs/ARCHITECTURE.md`. No module with tests was added.

How the spec's gaps were read:

- The holding is the contract of the execution that took the card; one closed since doesn't count, though bought again.
- Only invalidations held since the companion was switched on wake it, as with setups, so a reload (which switches it off) asks of nothing earlier, even after a restart of the backend.
- Its `Close` is recorded as any other: one that repeats an earlier `Close` of the same holding and rule, with no execution since, updates that card and announces nothing (spec 70, *No repetir*).
- A holding whose ticker is on no live chart is not woken for: its invalidation is not worked out.

Not checked in a browser with a backend, nor with the real model or an open market.
