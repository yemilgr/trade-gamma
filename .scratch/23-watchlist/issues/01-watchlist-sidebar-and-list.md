# 01: Watchlist sidebar with a stored list

**What to build:** ⌥W (and a top bar button, `Watchlist · ⌥W`) shows and hides a right sidebar with the user's Watchlist: the symbols saved in the backend (SQLite `Store`, REST `GET /api/watchlist`, `PUT` / `DELETE /api/watchlist/{symbol}`, no IB needed). Clicking a row (or Enter on it) loads that ticker on the active chart, and the row of the active chart's ticker is highlighted. The sidebar's left edge is dragged (or ← / → focused) to resize (180 px min, 40 % of the window max); open/closed (closed at first) and width are kept in `localStorage`. The shortcut is listed in the help dialog, does nothing with a dialog open, and doesn't move the focus. A change made with the backend down stays on screen with "watchlist not saved" and is retried when it is back (`WatchlistQueue`, like `DrawingsQueue`). Rows show the symbol only for now. See spec 23 and ADR 0004; UI text in English.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The `Store` keeps one ordered list of symbols (`strip().upper()`, each once), tested
- [ ] The REST endpoints answer without IB; a repeated PUT is the same write
- [ ] ⌥W toggles the sidebar by `event.code`; nothing with a dialog open; focus stays where it was
- [ ] Width clamped and kept; a kept width that no longer fits is clamped on render, not rewritten
- [ ] Click/Enter on a row loads the ticker on the active chart; the active ticker's row is highlighted
- [ ] "watchlist not saved" appears while a change waits, and clears once saved
- [ ] Pure parts (width clamp, reading the kept state, the queue) covered in vitest; backend in pytest
