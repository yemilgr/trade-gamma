# 08: The test bench asks the model about a sample

**What to build:** after a detectors' run, the bench picks a random sample of confirmed setups spread over the sessions, capped per run, builds each one's briefing with `buildBriefing`, asks the companion as live, keeps its answer and compares the R of the accepted and the rejected ones. Spec: [../spec.md](../spec.md), *Banco de pruebas* (*Paso 2*).

**Blocked by:** 05, 07

**Status:** resolved (running a sample spends the user's subscription: the user starts it)

- [x] The sample: random, spread over sessions, a cap per run (100 by default, by argument)
- [x] Each setup's briefing as the page would have built it at that instant, with the same instructions as live
- [x] Stops when the 5-hour window passes `companion_max_usage_percent`; doesn't count for the daily limit of automatic calls
- [x] Each answer kept in the setup's row; the run's row names the engine
- [x] Summary: the same per-rule figures for the accepted and the rejected
- [x] Tests with a fake engine
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

`npm run bench` gains `--sample [count]` (`src/benchSample.ts`; `POST /api/bench/setups/{id}/judge`, `Companion.judge`); see `docs/ARCHITECTURE.md`. Without the flag no model is asked. In `frontend`, with a backend of this code up:

```bash
npm run bench -- QQQ SPY --sample       # 100 calls at most
npm run bench -- QQQ SPY --sample 10    # 10 calls
```

It runs step 1, keeps the run and then asks about the sample of it; a bigger sample is another run. Tested with a fake engine only, never with the real model.

How the spec's gaps were read:

- The briefing is of the confirmation candle's close: live, the wake comes once the next candle is in, so the live one also has that candle forming and the price of then.
- No previous recommendations, holdings, executions nor drawings in it.
- Sessions are spread by ticker and date: QQQ and SPY of one day count as two.
- The 5-hour window is known once the engine has answered since the backend started, so the first call of a fresh backend is made whatever it is at.
- An unreadable answer is kept as no verdict and the sample goes on; an engine error stops it.
