# 06: A recommendation's invalidation is data

**What to build:** `invalidation` becomes `{ level, side }` with a short label; the detectors write it for their entries, the model for the rest, and the page evaluates it live on the confirmation candles. Spec: [../spec.md](../spec.md), *Invalidación como dato*.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Schema: `level` a price or a named level (`VWAP`), `side` `above` or `below`, and the label (at most 10 words, as today); empty when there's no price condition
- [ ] The detectors' invalidation: E1 a close on the other side of the level; E2 and E3 on the other side of the VWAP; E4 back inside the opening range
- [ ] The model writes the same shape for its recommendations; the journal keeps it; an old row with text only still reads
- [ ] The page evaluates it on each closed confirmation candle, a named level at its value then
- [ ] pytest (the schema) and vitest (each side, the VWAP moving, a 1m chart grouped)
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
