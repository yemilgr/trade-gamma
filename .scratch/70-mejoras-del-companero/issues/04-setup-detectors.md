# 04: Setup detectors in the page

**What to build:** a pure TypeScript module that, on the source chart's confirmation candles, finds E1–E4 with their states, applies N1 and N2 as filters and G1/G2/N3 as context, and works out a confirmed setup's prices. The panel shows each ticker's regime and its armed and confirmed setups, also at the replay's clock. Nothing wakes the companion yet. Spec: [../spec.md](../spec.md), *Detectores de Setups* (*Detectores*, *Los precios los calcula el Detector*, *Panel*); ADR 0029.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] The playbook's measures, with its numbers as constants that a caller can override: M, touching a level (within M, coming from outside), the confirmation candle (2m or 5m as is, 1m grouped in twos, none otherwise), the rearm at 0.1 × ATR, the first level in the way, 1.5R
- [ ] E1–E4 with states `inactive → armed → confirmed → invalidated`; E2's 3 candles on one side; E3's retest and its expiry after 6 candles
- [ ] A confirmed setup's entry, stop, target, rule, direction, time and regime; N1 and N2 keep it from being confirmed, with why
- [ ] The regime: G1, G2 or N3
- [ ] Panel, per ticker, with no call: the regime and the armed or confirmed setups with their time (`E3: crossed VWAP at 10:05, waiting for the retest`); `Setups need a 1m, 2m or 5m chart` otherwise
- [ ] The same in the replay, at its clock (the companion stays off there, ADR 0025)
- [ ] The playbook marks which rules have a detector, and that changing their text doesn't change it (`backend/data/playbook.md` and `playbook_default.md`)
- [ ] vitest: each setup on hand-made candles, armed, confirmed, invalidated, expired and rearmed; the prices against the 2026-12-20 cases (SPY 16-dic 10:05: stop 687.65); N1 and N2 blocking; the 1m grouping
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
