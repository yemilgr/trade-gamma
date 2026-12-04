# 03: Take profit as a multiple of the stop distance

**What to build:** with **Take profit (× stop distance)** set in Settings, Trading and a stop (typed, or from `Stop loss %`), a stock Open's take profit sits that many stop distances past the entry, `entry ± N × |entry − stop|` on the tick, overriding `Take profit %`. Without a stop it falls back to `Take profit %` (or none). The dialog describes it as `$204.00 · 2× stop distance` and recalculates it from the live quote. Spec: [../spec.md](../spec.md), user stories 26–29.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Setting `Take profit (× stop distance)` (`ORDER_TP_R`): number > 0 and ≤ 100, decimals, empty = off; environment value and override; options don't inherit it
- [ ] Target for a long and a short at 2× from a typed stop and from a `Stop loss %` stop, on the tick, placed on IB as the TP leg
- [ ] No stop → the `Take profit %` target, or none
- [ ] A target ≤ 0 or under one tick (a short with a far stop) is refused and nothing is sent
- [ ] The preview answers `take_profit_multiple` (the multiple applied, or null)
- [ ] Dialog model: the target's description and its live recalculation from the entry (and from a `Stop loss %` stop that moves with it)
- [ ] Option Opens keep their percent target
- [ ] pytest (`test_risk_sizing.py` or its own file, `test_config.py`, `test_settings.py`) and vitest (`openOrder.test.ts`)
- [ ] Docs: `docs/ARCHITECTURE.md`, `backend/.env.example` (commented out), spec 25's settings table
