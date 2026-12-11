# 09: Live market check

**What to check:** a session or two with the companion on: how many calls it makes and what they take from the Pro limits, whether the minimum interval and the 20 % proximity rule are noisy or silent, the latency with live data, the desktop app, and whether the cards follow the playbook.

**Blocked by:** 08

**Status:** ready-for-human

## Comments

- Also to look at (2026-12-11): a popup and its sound for a recommendation about a holding; the journal's price at 15 and 60 minutes and what was touched first against the chart; whether `why` ever carries a quantity, average price or P&L; whether loading 1-minute candles for the outcomes gets in the way. Restart the backend first.

### Checked before the open (2026-12-11, 08:30-09:00 ET), no live data

Real calls with an invented SPY briefing and holding, from a throwaway PyInstaller probe and the same script unfrozen. About 23 calls: the 5-hour window read 2 % at the first answers and 6 % at the last (other use of the subscription counts in it too).

- **Frozen engine** (the probe, not `TradeGamma.spec`'s build): a frozen binary with a macOS app's `PATH` finds `~/.local/bin/claude`, answers on the login with an invalid `ANTHROPIC_API_KEY` in its environment, writes no transcript and carries the playbook, not the SDK's bundled `claude`. TradeGamma.app itself was not built: the installed one (9 Dec) has no companion.
- **Latency**: 5 to 14 s.
- **Bug fixed**: the journal's instruction not to say the average price left every `Move stop` with no price. The instructions now ask for it in `stop`, and the journal records a price that is a holding's average as empty. Real calls with the new instructions gave `Move stop` its price.
- No stored `why` or `invalidation` of the probe carried the quantity, average price or P&L.

### Still to check, with the market open

- How many calls a session makes and what they take from the Pro limits.
- Whether the minimum interval and the 20 % rule are noisy or silent.
- Latency with live data, and whether the cards follow the playbook.
- A popup and its sound; the journal's outcomes against the chart; whether loading 1-minute candles gets in the way.
- TradeGamma.app, built with `./build-app.sh`.
