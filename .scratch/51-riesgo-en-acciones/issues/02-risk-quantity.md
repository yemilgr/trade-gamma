# 02: Risk Quantity

**What to build:** with **Risk %** set in Settings, Trading and the quantity blank, a stock Open is sized so that hitting its stop (typed, else the `Stop loss %` one) loses that percent of net liquidation: `floor(risk $ / |entry − stop|)`, capped by the tighter of what the Budget pays for (when set) and what the buying power pays for (when IB gives it). The dialog says which sizing applies (`Risk $1,000.00 (1%) · $2.00/share`, `Risk N/A (1%, no net liquidation)` or `Risk Off`), notes `capped by Budget` / `capped by buying power`, reads `auto (risk)` in the empty quantity, and recalculates the Risk Quantity from the live quote. Ctrl+Shift+L / S size the same way from the `Stop loss %` stop, or are refused. Spec: [../spec.md](../spec.md), user stories 5–12, 16–20, 22–25, 30, 33.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Setting `Risk %` (`ORDER_RISK_PERCENT`): percent, 0–100 with 0 excluded, decimals, empty = off; environment value and override like the other Trading fields; options don't inherit it
- [ ] Risk $ = net liquidation × percent, to cents; with Risk on and a blank quantity, net liquidation unknown or ≤ 0 refuses before the quote; Budget set with cash unknown refuses as today
- [ ] No stop at all (no Stop price, no `Stop loss %`) refuses with a reason that names both ways to give one
- [ ] Quantity = floor(risk / distance) for a long and a short (distance rounded against float noise); then min with floor(Budget / entry) when the Budget is set and floor(buying power / entry) when known
- [ ] Refusals: Risk smaller than one share's distance (names the Risk and the distance); a cap that leaves 0 (the Budget's "can't afford one share" reason, or its buying-power twin)
- [ ] A typed quantity is used as typed, with no Risk sizing and no cap; Risk off keeps Budget sizing exactly as today
- [ ] The preview answers `risk` (`{dollars, percent}`, dollars null without net liquidation; null when off), `sized_by` (`risk` / `budget` / `typed`), `cap` (`{by, dollars}` when one cut the quantity) and both caps' dollars for the page to repeat the math
- [ ] INFO log line before the Bracket's: `Risk $1,000.00 (1%) / $2.00 per share = 500 sh[; capped by Budget $5,000.00 to 25 sh | ; capped by buying power $50,000.00 to 250 sh]`
- [ ] Dialog model: the Risk line, the cap note, the `auto (risk)` placeholder, and the Risk Quantity, cost and loss at the stop recalculated from the live entry
- [ ] pytest (`test_risk_sizing.py`, `test_config.py`, `test_settings.py`) and vitest (`openOrder.test.ts`, `settings.test.ts` if the field's model is there)
- [ ] Docs: `CLAUDE.md` (trading summary), `docs/ARCHITECTURE.md`, `backend/.env.example` (commented out), spec 25's settings table
