# 05: The test bench runs the detectors over the recorded sessions

**What to build:** a Node script that runs the detectors over the recorded sessions with the backend's data, simulates each confirmed setup as a trade managed by S1–S4, keeps every run and setup in tables of their own and prints a summary per rule. No model. Spec: [../spec.md](../spec.md), *Banco de pruebas* (*Paso 1*, *Resultados*).

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Tickers and sessions as arguments, all the recorded ones without them; the data from the backend (1-minute candles, GEX snapshots, book samples)
- [ ] The same pure modules as the page: detectors, levels, RVOL, ATR, walls
- [ ] Each confirmed setup simulated: half at 1R or at the first level against, stop to break-even after it, closed on its invalidation (S3) or at S4's hour; result in R, the most in favor and against, what was touched first and how it ended
- [ ] The setups an N blocked, with what they would have given
- [ ] What's missing said as missing: E1 only in sessions with GEX, walls only where there is a book
- [ ] Variants: the playbook's numbers overridden by argument, kept with the run
- [ ] Tables of their own, not the journal: one row per run (date, the playbook's text, variants, engine or none, tickers, sessions) and one per setup
- [ ] Summary in the terminal: per rule, setups, target and stop rates, mean R and total R
- [ ] vitest for the simulation (each way a trade ends) and a run over a short recorded fixture
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
