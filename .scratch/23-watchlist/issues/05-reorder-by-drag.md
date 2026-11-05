# 05: Reorder by drag

**What to build:** dragging a row in the sidebar moves it, and the new order is saved in the backend (`PUT /api/watchlist/{symbol}?position=`) and kept across reloads and in TradeKit. The row follows the pointer while dragging; Escape cancels it. A drag doesn't load the ticker.

**Blocked by:** 01 (Watchlist sidebar with a stored list)

**Status:** resolved

- [x] Dropping a row at a new place reorders the list and persists it
- [x] Escape during a drag leaves the order unchanged
- [x] A drag doesn't count as a click on the row
- [x] The move works offline through the queue ("watchlist not saved")
- [x] The move function is pure and covered in vitest; the position update in pytest
