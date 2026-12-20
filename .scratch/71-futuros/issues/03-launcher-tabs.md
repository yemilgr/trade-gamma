# 03: Launcher tabs: All, Stocks, Indices

**What to build:** the launcher has tabs under its field, like TradingView's search: **All**, **Stocks** and **Indices** (**Futures** comes with ticket 05). It opens on All every time. Tab and Shift+Tab move between tabs while the field keeps its focus. A tab filters both Recent and Results. Each row carries its kind (`STOCK`, `INDEX`) beside its name, with its exchange on the right. The indices (SPX, NDX, RUT) show under All and Indices only. Spec: [../spec.md](../spec.md), "Lanzador" and "Modelo del Lanzador"; glossary **Pestaña (del Lanzador)**.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The launcher's rows model takes the tab, and stays pure
- [ ] All lists what it lists today; Stocks only stocks and ETFs; Indices only SPX, NDX and RUT
- [ ] Recent and Results are both filtered by the tab; a heading with nothing under it isn't shown
- [ ] A tab with no match says so ("No matches"), unless the search is still running or failed, which say what they say today
- [ ] What's typed loads as today in every tab: an index by its name, else a stock; in Indices only an index's row is offered
- [ ] Changing tab selects the first row that loads something; the arrow keys move through the rows shown only
- [ ] Tab and Shift+Tab cycle the tabs (Shift+Tab from All goes to the last) without leaving the field; Escape and Enter behave as today
- [ ] The launcher opens on All every time; the tab isn't kept state
- [ ] Each row carries its kind's tag, in the UI's English
- [ ] vitest: rows per tab with recents and results of both kinds, the typed row per tab, the selection on a change of tab
- [ ] `docs/ARCHITECTURE.md`'s launcher entry says how the tabs filter
