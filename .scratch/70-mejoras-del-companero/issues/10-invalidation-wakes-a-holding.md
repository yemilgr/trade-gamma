# 10: An invalidated recommendation wakes the companion about its holding (S3)

**What to build:** when a recommendation that was taken (it backs a holding) is invalidated, the page wakes the companion, which judges the close by S3. Spec: [../spec.md](../spec.md), *Qué despierta al Compañero*.

**Blocked by:** 07, 09

**Status:** ready-for-agent

- [ ] The wake: a `taken` card invalidated while its holding is open, once per card, with what was invalidated in the briefing
- [ ] Its `Close` card announces as any new card
- [ ] vitest (the wake once, none with the holding closed or the card not taken)
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
