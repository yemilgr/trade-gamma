# 04: Setup detectors in the page

**What to build:** a pure TypeScript module that, on the source chart's confirmation candles, finds E1–E4 with their states, applies N1 and N2 as filters and G1/G2/N3 as context, and works out a confirmed setup's prices. The panel shows each ticker's regime and its armed and confirmed setups, also at the replay's clock. Nothing wakes the companion yet. Spec: [../spec.md](../spec.md), *Detectores de Setups* (*Detectores*, *Los precios los calcula el Detector*, *Panel*); ADR 0029.

**Blocked by:** none

**Status:** resolved

- [x] The playbook's measures, with its numbers as constants that a caller can override: M, touching a level (within M, coming from outside), the confirmation candle (2m or 5m as is, 1m grouped in twos, none otherwise), the rearm at 0.1 × ATR, the first level in the way, 1.5R
- [x] E1–E4 with states `inactive → armed → confirmed → invalidated`; E2's 3 candles on one side; E3's retest and its expiry after 6 candles
- [x] A confirmed setup's entry, stop, target, rule, direction, time and regime; N1 and N2 keep it from being confirmed, with why
- [x] The regime: G1, G2 or N3
- [x] Panel, per ticker, with no call: the regime and the armed or confirmed setups with their time (`E3: crossed VWAP at 10:05, waiting for the retest`); `Setups need a 1m, 2m or 5m chart` otherwise
- [x] The same in the replay, at its clock (the companion stays off there, ADR 0025)
- [ ] The playbook marks which rules have a detector, and that changing their text doesn't change it (`backend/data/playbook.md` and `playbook_default.md`)
- [x] vitest: each setup on hand-made candles, armed, confirmed, invalidated, expired and rearmed; the prices against the 2026-12-20 cases (SPY 16-dic 10:05: stop 687.65); N1 and N2 blocking; the 1m grouping
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

`frontend/src/detectors.ts` (pure, run by Node as is), `setupPanel.ts` and `useSetups.ts`; see `docs/ARCHITECTURE.md`. The default playbook (`playbook_default.md`) is now the rewritten one with `[detector]` marks. The user's own `backend/data/playbook.md` is not in the repo and was not edited, so that box stays open: add the same paragraph and marks to it.

How the playbook's ambiguities were read:

- E1 and E2, "doesn't cross and closes away": a wick through the level is allowed; a close across invalidates; it confirms at the first close more than M from the level on the side it came from, the touch candle's or a later one, with no expiry.
- E2, "the previous high or low of the move": of the candles on that side of the VWAP before the touch.
- E3: the cross is a close on the other side; the first retest needs the candle before more than M away; any close across before it invalidates.
- E4: the candle before closed inside the range; a breakout with no volume is not looked at again until another one from inside. It has no armed state.
- Rearm: from the candle after the one that moved away, so that one is no new touch. It applies only to invalidated and expired setups, so a confirmed one can be confirmed again on the next touch from outside (two signals a few candles apart are possible).
- N1: blocked when the confirmation candle closes before 9:35 or at 15:30 or later.
- N2: with no level in the way there is no target, and it is blocked.
- Walls count only as targets; lines too.
- SPY 16-dic 10:00 (the 10:05 case): stop 687.65 as in the case, but the first level in the way is the VWAP (under 1R), so N2 blocks it, as the draft foresaw.

Not checked in a browser with a backend: the panel's lines, live and in the replay.
