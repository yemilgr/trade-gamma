# 03: The journal measures the management

**What to build:** the journal settles `Close`, `Take partial` and `Move stop` against keeping the holding as it was, in R from the price at the time to the holding's stop, and the panel shows what each saved or cost. Spec: [../spec.md](../spec.md), *La gestión, medida*.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] The journal keeps the holding's stop and take profit at the time of the recommendation; one equal to the average price is kept empty (ADR 0024)
- [ ] R: the distance from the price at the time to that stop; with no stop, ATR, and said so; an option with an underlying stop is measured on the underlying, one with a premium stop in the underlying's ATR
- [ ] Keeping it: whichever of the holding's stop and take profit is touched first within 15 and 60 minutes, or by S4's hour, else the price at the end
- [ ] `Close`: closing minus keeping, positive if it saved; `Take partial`: the same on half; `Move stop`: the old stop against the new one, each carried by the 1-minute candles to the target or take profit, 60 minutes or S4
- [ ] Settled with the 1-minute candles once 60 minutes have passed or the session is over, as the rest of the journal
- [ ] The card shows `Close: saved 0.6R in 60 min` / `Move stop: cost 0.3R`; the day's summary adds `Management: 4 · saved 1.2R`
- [ ] pytest (each action against a set of candles, the empty break-even stop, ATR with no stop) and vitest (the card's line and the summary)
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
