# 05: The test bench runs the detectors over the recorded sessions

**What to build:** a Node script that runs the detectors over the recorded sessions with the backend's data, simulates each confirmed setup as a trade managed by S1–S4, keeps every run and setup in tables of their own and prints a summary per rule. No model. Spec: [../spec.md](../spec.md), *Banco de pruebas* (*Paso 1*, *Resultados*).

**Blocked by:** 04

**Status:** resolved

- [x] Tickers and sessions as arguments, all the recorded ones without them; the data from the backend (1-minute candles, GEX snapshots, book samples)
- [x] The same pure modules as the page: detectors, levels, RVOL, ATR, walls
- [x] Each confirmed setup simulated: half at 1R or at the first level against, stop to break-even after it, closed on its invalidation (S3) or at S4's hour; result in R, the most in favor and against, what was touched first and how it ended
- [x] The setups an N blocked, with what they would have given
- [x] What's missing said as missing: E1 only in sessions with GEX, walls only where there is a book
- [x] Variants: the playbook's numbers overridden by argument, kept with the run
- [x] Tables of their own, not the journal: one row per run (date, the playbook's text, variants, engine or none, tickers, sessions) and one per setup
- [x] Summary in the terminal: per rule, setups, target and stop rates, mean R and total R
- [x] vitest for the simulation (each way a trade ends) and a run over a short recorded fixture
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

`npm run bench` in `frontend` (`scripts/bench.ts`; `src/bench.ts`, `src/benchText.ts`; `backend/src/bench.py`, tables `bench_run` and `bench_setup`); see `docs/ARCHITECTURE.md`. It runs against a running backend.

- **A confirmation repeated while its trade is open** (same rule, direction and level name) is the same trade: listed and kept as `repeat`, not counted. A blocked signal is held open the same way, but never holds back a confirmed one.
- S1's "first level against" is read as the target (the first level in the way at entry): half at 1R, or everything at the target if it is closer. A level that moves into the way later is not looked at.
- S4 is 15:30 for QQQ and SPY (options), 15:55 for the rest.
- A candle that reaches the stop and a level reads as stopped.
- `--interval 5m` runs it as a 5m source chart does; the default is a 1m one (2-minute confirmation).
- Not in: drawn lines (a drawing has no date). The pre-market's levels only with its setting on.
