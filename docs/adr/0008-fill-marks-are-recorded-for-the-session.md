# 8. Fill marks are recorded for the session

Date: 2026-11-09 · Status: accepted; narrows 0003's "account data is never written to SQLite" for executions only; the retention rules are superseded by 0012

## Context

ADR 0003 keeps everything about the account (balances, P&L, holdings, orders) in the backend's memory and out of the `Store`. Fill Marks (see GLOSSARY.md) draw every execution of the account on the chart for the whole session, and a restart of the backend (`./app.sh restart`, closing TradeGamma) in the middle of a session must not make them vanish.

## Decision

- Executions are written to the `Store`: `execId`, contract, side, shares, price, time and the session they belong to. Nothing else of the account (no balances, P&L, holdings, commissions, order ids of other applications) is recorded.
- They are dropped when a later session begins: the table only holds the current session's.
- On connecting, `reqExecutions` fills in the day's executions without sending popups (the popup's 60 s age limit stays); `execId` is the key, so nothing is duplicated.
- Past-session charts show no marks.

## Considered options

- **Memory only**, as 0003 does. Simpler and keeps 0003 whole, but every restart loses the marks.
- **Keeping the history of executions.** Would allow reviewing past trades on the chart, but it grows a financial record nobody asked for; the request is to discard them with the session.

## Consequences

- 0003 still holds for everything but executions.
- A history of executions, or marks on past sessions, would need a new ADR superseding this one.
