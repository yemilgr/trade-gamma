# 16. The backend's logs are shown in a panel, kept in memory

Date: 2026-11-19 · Status: accepted

## Context

The backend's logs only went to the terminal or `.run/`. Debugging IB (error codes, requests left unanswered, order flow) meant tailing a file, at the console's level (INFO), without the DEBUG records.

## Decision

- A `LogBuffer` handler keeps the last 2000 records in memory (not in SQLite: they are for the session in front of the user, and a restart should start clean).
- DEBUG is captured only **while a page watches**: the root logger goes down to DEBUG then, and the console's handlers are set to `LOG_LEVEL`, so the terminal isn't flooded. With nobody watching, the buffer holds what `LOG_LEVEL` lets through.
- The panel is fed over `/ws` (`watch_logs` / `unwatch_logs`), in bursts every 100 ms; each watch starts with the kept records, so a reconnect needs no gap fill.
- The panel's state (open, width, level, wrap) is kept state (0013); the search and the pause are not.
- Messages are shown as logged, with no redaction: the backend is local (127.0.0.1).

## Consequences

- ib_async's own DEBUG logs stay off unless `LOG_LEVEL` is DEBUG (they are very noisy).
- Anything logged at DEBUG becomes visible on the page, so account ids or secrets must not be logged.
