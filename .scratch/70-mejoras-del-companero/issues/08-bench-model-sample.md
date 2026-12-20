# 08: The test bench asks the model about a sample

**What to build:** after a detectors' run, the bench picks a random sample of confirmed setups spread over the sessions, capped per run, builds each one's briefing with `buildBriefing`, asks the companion as live, keeps its answer and compares the R of the accepted and the rejected ones. Spec: [../spec.md](../spec.md), *Banco de pruebas* (*Paso 2*).

**Blocked by:** 05, 07

**Status:** ready-for-agent (running a sample spends the user's subscription: the user starts it)

- [ ] The sample: random, spread over sessions, a cap per run (100 by default, by argument)
- [ ] Each setup's briefing as the page would have built it at that instant, with the same instructions as live
- [ ] Stops when the 5-hour window passes `companion_max_usage_percent`; doesn't count for the daily limit of automatic calls
- [ ] Each answer kept in the setup's row; the run's row names the engine
- [ ] Summary: the same per-rule figures for the accepted and the rejected
- [ ] Tests with a fake engine
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
