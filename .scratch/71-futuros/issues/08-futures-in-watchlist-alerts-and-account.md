# 08: Futures in the watchlist, the alerts and the account

**What to build:** a continuous future reaches the rest of the app as ADR 0030 says:
- **Watchlist**: `MNQ1!` can be added with its live quote, and a click loads its chart.
- **Alerts**: a future's chart raises crossing alerts on its drawings and levels and RVOL alerts, never wall alerts.
- **Account**: a click on a CME Group futures holding opens its continuous future in the active chart.
- **Orders**: the order endpoints refuse a `ROOT1!`, since trading futures is a spec of its own.

Spec: [../spec.md](../spec.md), "Lo que alcanza a un futuro"; ADRs [0030](../../../docs/adr/0030-futures-are-continuous-tickers-with-a-1-suffix.md) and [0023](../../../docs/adr/0023-alerts-are-watched-in-the-page.md).

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] A future can be added to the watchlist; its quote comes from the front `FUT` through `Level1Lines`, and follows the front month after a roll
- [ ] A click on a watchlist future loads its chart; ⌘-click behaves as for a stock
- [ ] Crossing alerts on a future's drawings and levels, and RVOL alerts, are raised as on a stock; no wall alert, new or leaving, is ever raised for a future
- [ ] The account's holding of a CME Group `FUT` in USD carries its continuous future (`ROOT1!`) as the ticker its row opens; other futures still carry none
- [ ] The order endpoints (preview, chain, open) refuse a `ROOT1!` with a reason in English
- [ ] pytest through the endpoints: a future's watchlist quote on the front `FUT`; the holding's `ROOT1!`; an order for `MNQ1!` refused
- [ ] vitest: no wall alert for a future; a watchlist row of a future
- [ ] `docs/ARCHITECTURE.md`'s watchlist, alerts and account entries mention futures
