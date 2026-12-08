# 5. Settings are kept in the browser and applied by the backend in memory

Date: 2026-11-06 · Status: superseded by 0013

## Context

The backend reads its settings (`Config.from_env`) once, at startup, from `.env` and the environment. TradeGamma, the desktop app, has no easy way to change them: its `.env` is in a data folder. The user wants a Settings window (⌘,) whose values take precedence over the environment's.

## Decision

The overrides live in the page's `localStorage` (`trade-gamma.settings`), only the fields the user changed, so the rest inherits the environment's value, including later changes to it. The page sends the whole set to the backend with `PUT /api/settings` each time `/ws` connects and each time it saves (the set replaces the previous one, the last page to speak wins). The backend merges it over its `Config` in memory and writes nothing to disk. `GET /api/settings` returns `{env, effective}` so the window can show the environment's values and the reset target. `API_PORT` and `DB_PATH` are not settable: the page needs the first to reach the backend at all (and in TradeGamma it is the origin `localStorage` belongs to), and the second would move the recordings underneath running streams.

## Considered options

- **Backend persists the overrides** (a file or the `Store`): the backend would apply them from its first cycle, with no page open, and the browser and TradeGamma would share them. Rejected because the user asked for `localStorage` to be the source of truth, and a second copy would need a rule for which one wins.
- **Write the `.env`**: rejected, it would need file access from the page and would lose the distinction between the environment's value and the user's.

## Consequences

- With no page connected (the backend just started, or running without the UI), it uses the environment alone: the recorded tickers, the cycle and the IB host the user set aren't in force until a page connects. The window says so.
- The browser and TradeGamma have separate overrides, and whichever connected or saved last is the one in force.
- Saving with the backend down is valid: the overrides stay in `localStorage`, "settings not applied" shows in the top bar, and the page sends them again on reconnect (as the drawings and the watchlist are retried).
- A change applies at once, with no browser refresh or restart: the backend refreshes each part whose value changed (a GEX cycle starts now, the strike windows are forgotten, the candles' cover is dropped so the next load brings the new history, the book streams reopen with the new rows and sampling, the liquidity watchlist's streams open or close) and tells every connected page with a `settings` message over `/ws`, on which each chart loads again. An equal set, or a change of the log level or the IB connection alone, refreshes nothing visible. The IB host and client ID reconnect; the log level applies at once. An IB host that doesn't connect leaves the override saved and the backend retrying with its usual backoff.
