# 04: Buy a call / a put, automatic contract selection

**What to build:** Ctrl+C (call) and Ctrl+P (put) open the Open dialog; the backend picks the contract with trade-kit's ranking (`../trade-kit/src/opt_utils.py`: `reject_reason`, `rank_opts`, `best_opt`, configured by `OPT_MIN_VOLUME`, `OPT_MIN_DELTA`, `OPT_TARGET_DELTA`, `OPT_NUM_STRIKES`, `OPT_ALLOW_0DTE` from `.env` only), previews it (expiration, strike, price, delta, quantity from the Budget, total cost) and places it as a Bracket. Same rules as 03 (refusals, one in flight). Indices are allowed. Price at the bid/ask midpoint with `LMT`. Reuses the chain's greek requests as little as possible and cancels the market-data lines it opens (IB's ~100 lines are shared).

**Blocked by:** 03

**Status:** needs-triage

- [ ] Ctrl+C / Ctrl+P open the dialog on the active ticker, including an index
- [ ] The preview shows the chosen contract and the total cost, sending nothing
- [ ] When no contract qualifies, the refusal tallies the reasons
- [ ] The Budget buys whole contracts only; if none fits, the Open is refused
- [ ] The greeks lines it opened are cancelled afterwards
- [ ] pytest with the fake IB; vitest for the shortcut and dialog
- [ ] CLAUDE.md updated (`options.py` or wherever it lands)
