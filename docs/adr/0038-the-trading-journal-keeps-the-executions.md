# 38. The trading journal keeps the account's executions

Date: 2026-12-29 · Status: accepted; narrows 0003, and 0008 and 0012, whose retention still holds for the fill marks; narrowed by 0041 (the capital the user enters is kept)

## Context

The user wants the win rate, the average R and the P&L by hour and by setup (spec 77). ADRs 0003, 0008 and 0012 keep no history of the account: an execution is dropped once its contract is flat. IB's API gives back the day's executions only, so what isn't kept that day is lost.

## Decision

- Every execution of the account (the app's, TWS's, another client's) is kept for good, with its commission and the P&L IB realized, in tables of their own (`journal_*`). The account id goes with each, so paper and live are never added together. No balances, net liquidation or open P&L.
- A trade (Round Trip) isn't stored: it is worked out from the executions each time, flat to flat per contract.
- What can't be known later is stored apart, by the trade's first execution: what its first stop risked, its setup, how an expired option settled.
- When the account holds something else than the executions add up to, that is recorded, and the trade is shown as incomplete and left out of the figures. One held before the journal knew of it keeps the P&L IB realized on its closes, which counts; only its entry, hour and R are unknown.
- The setup is judged by the page, whose detectors (0029) already work out the whole session; the user's own choice always wins.

## Considered options

- **Only the day's trades**: keeps 0003 whole, but a win rate over one day says little.
- **Keeping the fill marks' table for ever**: the charts' marks are dropped on purpose (0012), and that table has no commission, P&L or account.
- **IB's Flex queries**: the full history, but they need a token and a report set up in IB's portal, and know nothing of stops or setups.
- **Storing finished trades**: simpler to read, but an execution that comes late, or a correction, would leave them wrong.

## Consequences

- The database now holds a financial record, with an account id, that grows for ever and goes where `DB_PATH` is copied.
- The journal starts the day it is installed, and has gaps for what was traded in TWS on days the backend never ran.
- R under an underlying stop is an estimate (0028).
