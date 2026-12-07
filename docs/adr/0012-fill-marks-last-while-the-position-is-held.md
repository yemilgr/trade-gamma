# 12. Fill marks last while the position is held

Date: 2026-11-11 · Status: accepted; supersedes 0008's "dropped when a later session begins" and "past-session charts show no marks"

## Context

ADR 0008 keeps the executions of the current session only. A position held overnight lost its entry marks the next morning, when they are most useful: the chart no longer showed where the position was opened.

## Decision

- An execution of an earlier session stays in the `Store` while the account still holds its contract, and is dropped once the position is flat (`Store.prune_fills`, run by `Fills.prune` on each account message).
- Nothing is dropped while what the account holds is not known (no account message yet, or IB dropped: `AccountStream.held()` is `None`).
- An execution of an earlier session that arrives (a replay at connection) is kept only if its contract is held.
- Today's executions are kept as before, held or not.
- A chart marks the days it draws: a mark of an earlier day falls on that day's candle (`placeMarks` is unchanged). A chart of a past session still shows none.

## Consequences

- IB's `reqExecutions` returns the current day only (up to 7 days on TWS with its Trade Log set to show them), so a position opened before the app recorded it has no entry mark. Marks are not made up from the holding's average cost (it has no time).
- A contract held across several round trips keeps the marks of all of them until it is flat at a session's end.
