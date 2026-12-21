# 06: A recommendation's invalidation is data

**What to build:** `invalidation` becomes `{ level, side }` with a short label; the detectors write it for their entries, the model for the rest, and the page evaluates it live on the confirmation candles. Spec: [../spec.md](../spec.md), *Invalidación como dato*.

**Blocked by:** 04

**Status:** resolved

- [x] Schema: `level` a price or a named level (`VWAP`), `side` `above` or `below`, and the label (at most 10 words, as today); empty when there's no price condition
- [x] The detectors' invalidation: E1 a close on the other side of the level; E2 and E3 on the other side of the VWAP; E4 back inside the opening range
- [x] The model writes the same shape for its recommendations; the journal keeps it; an old row with text only still reads
- [x] The page evaluates it on each closed confirmation candle, a named level at its value then
- [x] pytest (the schema) and vitest (each side, the VWAP moving, a 1m chart grouped)
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

The engine's schema takes `invalidation: {level: price|'VWAP', side: 'above'|'below', label} | null` (null: no price condition; the label's 10 words are asked for, not enforced, as before). The journal keeps its JSON in the same text column; an old row reads as its words, which are shown and not evaluated. A price level equal to a holding's average price is not recorded (ADR 0024).

The detectors already wrote this shape (ticket 04). The page evaluates it with `invalidatedAt` (`detectors.ts`) and the card shows `Invalidated at 10:15 ET`, only while the panel is open, outside a replay, and with a live 1m, 2m or 5m chart of the ticker. Card states are ticket 09.

Not checked in a browser with a backend, nor the schema against a real model.
