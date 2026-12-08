# 13. Kept state lives in the backend

Date: 2026-11-13 · Status: accepted; supersedes 0005; amends 0002 and 0004 where they say view preferences stay in `localStorage`

## Context

The page kept everything it remembers in `localStorage` under eleven `trade-gamma.*` keys: the settings' overrides, the theme, the layout, the liquidity, GEX and indicator layers, the interval, the recent tickers, the toasts, the account drawer and the watchlist sidebar. Clearing the site's data, a private window or a new origin lost all of it, and the browser and TradeGamma (which keep `localStorage` apart, by origin and bundle id) drifted. ADR 0005 chose `localStorage` as the settings' source of truth and rejected a backend copy; the user now wants a source that a frontend accident cannot erase.

## Decision

All eleven keys move to one table of the backend's SQLite, `kept_state(key, value JSON, updated_at)`, the same for every client ("kept state", see the glossary). Only the known keys are accepted and the JSON has a size cap; each frontend module still validates the shape it reads.

- **Access:** `GET /api/kept-state` returns every key. `PUT /api/kept-state/{key}` and `DELETE /api/kept-state/{key}` write one key whole: the last write of a key wins, with no merge inside it. The backend tells the other connected clients over `/ws` (`kept_state` message, not echoed to the sender), which update their cache and re-render.
- **Frontend:** a `prefs` module fetches everything once before React mounts and serves `get` and `set` synchronously from memory. `set` updates the cache at once and writes to the backend debounced (~500 ms per key). The `load*/save*` functions keep their signatures. Unsaved changes stay on screen with a "not saved" notice and are retried on reconnect, as the drawings and the watchlist are.
- **Settings:** the `settings` key holds the overrides, as before. The backend loads them from the table at startup and applies them with no page open. `GET/PUT /api/settings` stay as the window's façade, which applies the change live; the page no longer re-sends the set on each `/ws` connection. `API_PORT` and `DB_PATH` remain unsettable.
- **Migration:** the first time a page opens against the new backend, each `localStorage` key whose backend value is missing is imported, then the local copy is removed. The backend wins afterwards.
- **Theme:** the only copy left in `localStorage` is the theme, a boot cache for `index.html`'s synchronous script so there is no flash. The backend value is authoritative and corrects it on load.
- **Backup:** on each write (debounced) the backend also dumps the table to `kept-state.json` next to `DB_PATH`, and restores from it at startup if the table is empty, so recreating the database (mostly regenerable candles and snapshots) loses nothing.

## Considered options

- **Keep `localStorage`** (0005): rejected, it is the failure this decision fixes.
- **A typed table per key:** more validation in the backend, but eleven migrations and models for data the frontend already validates.
- **One profile per client:** keeps the browser and TradeGamma apart, which is the drift being removed.
- **Read only on load, no live push:** an older open client would overwrite newer values with its stale cache.

## Consequences

- With no page connected the backend already runs with the user's overrides: the recorded tickers, the cycle and the IB host are in force from the first cycle.
- The UI waits for the backend before it mounts; it could not show data without it anyway.
- The glossary gains "Estado guardado"; 0004's and 0002's mention of view preferences in `localStorage` no longer holds.
- Kept state backs up and moves with `DB_PATH`, and survives losing it through `kept-state.json`.
