# 30. Futures are continuous tickers with a `1!` suffix

Date: 2026-12-20 · Status: accepted · Amended by 0032 in "no trading": index futures are traded

## Context

The launcher is to find futures as well as stocks and indices, with All / Stocks / Futures / Indices tabs as in TradingView. Everything the app keeps is keyed by the ticker's symbol: the candle cache, drawings, the watchlist, the recents, the layout and the alerts. A future's root can be a stock's symbol too (ES is the E-mini S&P 500 and Eversource Energy). A future also expires, so a key per contract month would strand drawings and alerts at every roll.

## Decision

A future is shown as one **continuous future** per CME Group product in USD (CME, CBOT, NYMEX, COMEX). It follows its front contract, the month it rolls to by the rule of ADR 0031 (5 sessions before the expiring month's last trading day), not the month IB gives for the product's `CONTFUT`. Its ticker is the root followed by `1!` (`MNQ1!`, `ES1!`), as in TradingView. That ticker is the key everywhere a stock's symbol is, so no kept state changes shape and nothing is migrated.

A continuous future is charted only, for now:
- It has candles, indicators, drawings, alerts on crossings and RVOL, and the watchlist.
- It has no GEX, no liquidity, no companion, no recording or replay, and no trading.
- Fill marks and order lines are left out too.

Trading futures, and the GEX of options on futures, are specs of their own.

## Considered Options

- **A compound identity (kind + symbol) in every store.** It is cleaner, but it means migrating every kept key for a collision that the suffix already avoids.
- **One ticker per contract month** (`MNQ Mar27`). It is exact, but drawings and alerts would have to be moved by hand at every roll.

## Consequences

- Live data and orders can't use a `CONTFUT`: the backend picks the front `FUT` from the product's months and streams it. The `CONTFUT` only tells a real product from an unknown root.
- A ticker ending in `1!` is a continuous future wherever one is read, including what is typed in the launcher.
