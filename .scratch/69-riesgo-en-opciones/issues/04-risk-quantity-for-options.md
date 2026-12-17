# 04: Risk Quantity for options

**What to build:** with the options' **Risk %** set in Settings, Trading, Options and the quantity blank, a Buy Call / Buy Put buys the contracts that lose that percent of net liquidation at the stop, capped by the options' Budget (when set) and the buying power (when IB gives it). With no Underlying stop each contract counts for what `Stop loss %` loses, or else for its whole premium, and the Open isn't refused; so Ctrl+Shift+C / P are sized too. No contract is bought that alone loses more than the Risk: the automatic selection takes the next best that fits, and one picked by hand is refused. Spec: [../spec.md](../spec.md), user stories 2, 10–13, 16–21, 24, 26, 29, 30, 32, 33, 46, 47, and the table of the Solution.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Setting `Risk %` (`OPT_RISK_PERCENT`): percent, 0 excluded, up to 100, decimals, empty = off, out of range = off with a warning; environment value and override. The shares' isn't inherited
- [ ] Quantity = floor(risk $ / loss per contract), without float noise, then the least of what the Budget and the buying power pay for. Each row of the spec's table, for a call and a put
- [ ] Blank stop: the loss per contract from the `Stop loss %` leg; with none, the whole premium
- [ ] Net liquidation unknown or ≤ 0 refuses a Risk-sized Open; Budget set with cash unknown refuses as today; Budget unset is no cap; a cap that leaves 0 refuses
- [ ] A typed quantity is used as typed, with no filter by Risk and no cap; Risk off sizes by the Budget exactly as today
- [ ] The selection leaves out a contract whose loss per contract is over the Risk (`risk $138 > $100`), and counts it in why none qualifies; the score doesn't change
- [ ] A contract picked by hand that is over the Risk is refused with both amounts
- [ ] The contract remembered from the preview isn't used for another stop or Risk
- [ ] The preview answers `risk`, `sized_by`, `cap` and `caps` with the shares' meaning
- [ ] INFO log line: `Risk $400.00 (1%) / $80.00 per contract (delta 0.40 × $2.00) = 5 contracts[; capped by …]`, and one that reads right with the premium's stop or none
- [ ] Dialog: the Risk line (`$400.00 (1%) · $80.00/contract`, `N/A …`, `Off`), the cap note, the `auto (risk)` placeholder when the options' Risk is set, and the quantity, cost and losses worked out again live
- [ ] pytest (sizing, selection, settings) and vitest (the Open's model, the settings)
- [ ] Docs: `docs/ARCHITECTURE.md`, `CLAUDE.md`, the environment's example (commented out), spec 25's settings table
