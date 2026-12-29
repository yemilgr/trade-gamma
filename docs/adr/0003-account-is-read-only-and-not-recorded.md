# 3. The account is read-only and never recorded

Date: 2026-11-05 · Status: accepted; "the account is read-only" superseded by 0006 (not recording the account still holds, except for the session's executions, 0008, and the trading journal, 0038)

## Context

The Account drawer (see GLOSSARY.md, "Cuenta") shows the brokerage account's number, balances, daily P&L, holdings and open orders, as trade-kit does. trade-gamma already connects to IB with `readonly=True`, and everything it stores in SQLite (`DB_PATH`: snapshots, candles, trades, book samples, drawings) is market data or the user's own work on a chart, not account data.

## Decision

- The drawer only reads. It never closes a holding, cancels or modifies an order, or sends one, and the connection stays `readonly=True`.
- Account data lives in the backend's memory only. It is pushed to the page over `/ws` and served by `GET /api/account` from that memory; nothing of it (balances, P&L, holdings, orders) is written to SQLite, and the logs hold no more than warnings about what IB didn't send.
- Orders from every application on the account are shown (`reqAllOpenOrders`), not only those of this client.

## Considered options

- **Recording the account** (a history of balance, P&L, holdings). Would allow an equity curve, but it puts financial data in the file `DB_PATH` backs up and moves, and it is a feature nobody asked for.
- **Letting the drawer act** (close, cancel). trade-kit's job, with its own risk rules (Budget, Daily Loss Limit, Brackets) that trade-gamma doesn't have; `readonly=True` makes an accidental order impossible by construction.

## Consequences

- With IB down the drawer shows the last state seen, marked stale; after a backend restart it is empty until IB answers.
- A P&L history, or acting from the drawer, would need a new decision, and a new ADR superseding this one.
