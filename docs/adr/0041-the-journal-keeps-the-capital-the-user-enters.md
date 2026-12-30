# 41. The journal keeps the capital the user enters

Date: 2026-12-30 · Status: accepted · Spec 82 · Narrows 0038 (no balances) and 0003 for these amounts alone

## Context

The user wants the journal's P&L as a curve beside the S&P 500 and the Nasdaq-100 (spec 82). An index moves in percent and the journal is in dollars, so the comparison needs the account's capital on each day. ADR 0038 keeps no balances, and the TWS API gives no history of deposits and withdrawals.

## Decision

- The user enters a starting capital, and each deposit or withdrawal with its date. They are kept in the backend's SQLite per account, like the executions, not in the page's kept state.
- No balance read from IB is stored. The net liquidation is only used to propose the starting capital, which is kept once the user confirms it.
- The percentage is time-weighted: each day's realized P&L over the capital that day began with, the days chained. A deposit is never a gain.

## Considered options

- **Recording the net liquidation daily**: the account's true equity, open P&L included, but it only knows the days the backend ran, takes deposits for gains unless they are entered anyway, and keeps the balances 0003 and 0038 leave out.
- **One starting capital, with no movements**: simpler, but the percentage goes wrong as soon as money moves.
- **Dollars against percent, on two axes**: needs no capital, but the scales are arbitrary, and so is which line looks better.
- **The kept state**: already there, but it is the page's and not per account, so two live accounts would share one capital.

## Consequences

- The curve is as right as what the user enters: a deposit left out inflates the percentages after it.
- It isn't the account's equity: open P&L, interest, dividends and fees outside the trades aren't in it, so it drifts from IB's balance.
- In percent, the curves of groups of trades (options, shares) don't add up exactly to the whole; in dollars they do.
- The database holds amounts of capital, and goes where `DB_PATH` is copied.
