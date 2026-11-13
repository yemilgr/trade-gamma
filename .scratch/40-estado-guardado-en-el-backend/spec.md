# Spec 40: Kept state in the backend

Decision: `docs/adr/0013-kept-state-lives-in-the-backend.md` (supersedes 0005). Vocabulary: "Estado guardado" in `GLOSSARY.md`. UI text stays in English (ADR 0001).

Everything the page keeps in `localStorage` moves to the backend's SQLite, so clearing the site's data, a private window or another origin (browser vs TradeKit) loses nothing.

## Keys (all eleven `trade-gamma.*`)

| Kept-state key | Today's localStorage key | Module |
|---|---|---|
| `settings` | `trade-gamma.settings` | `settings.ts` |
| `theme` | `trade-gamma.theme` | `theme.ts`, `index.html` |
| `layout` | `trade-gamma.layout` | `layout.ts` |
| `liquidity-layers` | `trade-gamma.liquidity-layers` | `layers.ts` |
| `gex-layers` | `trade-gamma.gex-layers` | `gexLayers.ts` |
| `indicators` | `trade-gamma.indicators` | `indicatorLayers.ts` |
| `interval` | `trade-gamma.interval` | `interval.ts` |
| `recents` | `trade-gamma.recents` | `recents.ts` |
| `toasts` | `trade-gamma.toasts` | `toasts.ts` |
| `account` | `trade-gamma.account` | `account.ts` (the drawer's state) |
| `watchlist` | `trade-gamma.watchlist` | `watchlist.ts` (sidebar open and width; the symbols are already in the `watchlist` table) |

## Backend

- Table `kept_state(key TEXT PRIMARY KEY, value TEXT /* JSON */, updated_at)` in `Store`. Only the eleven keys above are accepted (404 otherwise); a value over a size cap (e.g. 256 KB) is refused (413).
- `GET /api/kept-state` → `{key: value}` for every key held. `PUT /api/kept-state/{key}` (body: the JSON value, plus the sender's `client_id`) writes the key whole; `DELETE /api/kept-state/{key}` removes it. Last write wins, no merge inside a key. No IB needed.
- Each write is broadcast over `/ws` as `{type: "kept_state", key, value | null}` to every client except the one whose `client_id` sent it.
- Backup: each write (debounced) dumps the table to `kept-state.json` next to `DB_PATH`; at startup, if the table is empty and the file exists, it is restored.
- Settings: `Config` overrides are read from the `settings` row at startup and applied before the first cycle. `GET /api/settings` (`{env, effective}`) and `PUT /api/settings` stay as the window's façade: `PUT` writes the row and applies the change live as today (refreshes, `settings` message over `/ws`). The page no longer re-sends the set on each `/ws` connection. `API_PORT` and `DB_PATH` stay unsettable.

## Frontend

- `src/prefs.ts`: before React mounts, one `GET /api/kept-state` fills an in-memory cache; `get(key)` and `set(key, value)` / `remove(key)` are synchronous. `set` updates the cache and notifies subscribers at once and writes to the backend debounced (~500 ms per key). A `kept_state` message from `/ws` updates the cache and notifies. A failed write leaves the change on screen with a "not saved" notice and is retried on reconnect (same pattern as `drawingsSync.ts` and the watchlist queue). The UI does not mount until the first read resolves (retrying with an error screen if the backend is down).
- The `load*/save*` functions keep their signatures and validation; only the storage they read and write changes. Tests inject a fake `prefs`.
- Migration: on boot, each `trade-gamma.*` key still in `localStorage` whose kept-state key is missing in the backend is imported (`PUT`), then removed from `localStorage`. Keys the backend already has are just removed locally.
- The theme is the only copy left in `localStorage` (`trade-gamma.theme`), a boot cache for `index.html`'s synchronous script; the backend value is authoritative and rewrites the cache on load.

## Out of scope

Drawings and the watchlist's symbols (already in the backend); fill marks (ADR 0008/0012); per-client profiles; merging inside a key.

## Issues

`issues/01`–`10`, in order of dependency.
