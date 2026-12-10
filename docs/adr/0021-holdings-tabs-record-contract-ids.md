# 21. The holdings' tabs record contract ids

Date: 2026-12-10 · Status: accepted · Amends 0003 in "nothing of the account is recorded"

## Context

The holdings can be sorted into the user's own tabs (spec 54). For that to survive a restart, which contract is on which tab has to be kept, and ADR 0003 keeps the account out of SQLite.

## Decision

- The kept state's `position-tabs` holds the tabs' names, the one shown and a `conId → tab` map.
- Nothing else of the account goes with it: no account number, quantity, price or P&L.
- A contract's entry stays after its holding is closed, so opening it again puts it back on its tab. It goes when the holding is moved to General or its tab is closed.
- One set for PAPER and LIVE.

## Consequences

- `kept-state.json` and the database now say which contracts were once held on a tab of the user's own.
- The map only grows with contracts moved off General; expired options stay in it until their tab is closed. At the key's 256 KB cap that is thousands of entries.
