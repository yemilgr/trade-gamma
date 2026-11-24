# 02: Only out-of-the-money strikes, 10 per expiration

**What to build:** `Orders._candidates` takes, for a Buy Call / Buy Put (automatic and manual selection alike), only the contracts whose strike is out of the money or at the money (call: strike ≥ spot; put: strike ≤ spot), then the `OPT_NUM_STRIKES` nearest to the spot of each expiration (`_nearest_strikes` unchanged, applied after the filter).  `chain` uses the same candidates, so the manual table lists no ITM strikes. `Config.opt_num_strikes` defaults to 10; update `.env.example`, the Options tab's label/help in `frontend/src/settings.ts` if it quotes 20, and the settings tests.

**Blocked by:** none

**Status:** needs-triage

- [x] A call never requests a contract with strike < spot; a put never one with strike > spot (tests with the fake `IB`: no `reqMktData` for them)
- [x] A strike equal to the spot is kept
- [x] 10 strikes per expiration by default, counted outward from the spot; `OPT_NUM_STRIKES` still overrides
- [x] `chain` (manual) lists only OTM/ATM strikes too, 10 per expiration; the frontend table and its tests don't assume ITM rows
- [x] The contract chosen by `rank` in a scenario with ITM and OTM contracts of equal quality is an OTM one, and no ITM line is opened
- [x] A spot above/below every listed strike (no OTM left) refuses with `No SPY call to choose from` rather than crashing
- [x] `docs/ARCHITECTURE.md` (`orders.py`, `options.py`, settings) updated

## Notes

Why safe: the score peaks at `OPT_TARGET_DELTA` 0.40 with tolerance `target − min` = 0.15, so an ITM contract (|delta| ≳ 0.55) scores 0 on the delta term (0.375 of the total) and can't win in practice. An index option's spot is the index level, same rule.
