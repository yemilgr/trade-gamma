# 02: Add and remove symbols

**What to build:** a "+" in the sidebar opens the ticker launcher in "add" mode (same search and `typedTicker` as loading): choosing a result adds it to the Watchlist without loading it. The backend validates the ticker with IB (`Contracts.underlying`): an unknown one is a 404 `{"error"}` (the launcher's message) and nothing is added; IB not answering is a 503 and the list is unchanged. A symbol already in the list isn't added twice. The list holds at most 30 symbols; at the limit the sidebar says "Watchlist full". Rows are removed with a "×" on hover, or with Delete / Backspace on the selected row; ↑ / ↓ move the selection inside the list. SPX, NDX and RUT are accepted.

**Blocked by:** 01 (Watchlist sidebar with a stored list)

**Status:** ready-for-agent

- [ ] Adding via the launcher puts the symbol last and doesn't change the chart
- [ ] Unknown ticker: 404, nothing added, error shown; IB down: 503, list unchanged
- [ ] Duplicate ignored; 31st symbol refused with "Watchlist full"
- [ ] "×", Delete and Backspace remove a row (not while typing in a text field); removal persists
- [ ] ↑ / ↓ move the selection, Enter loads it
- [ ] Indices can be added
- [ ] Tests for the list model (add, remove, limit, duplicates) in vitest; the endpoints in pytest
