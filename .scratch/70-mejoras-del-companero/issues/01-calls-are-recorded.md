# 01: Every call is recorded, with its reason

**What to build:** each call of the companion leaves a row in a new `companion_call` table, automatic or asked by the user, with or without recommendations, and the model always says why in a short `reason`. The table replaces the `companion-calls.json` counter. The panel shows the day's calls folded under the summary, with the silent ones' reasons. Spec: [../spec.md](../spec.md), *Llamadas*.

**Blocked by:** none

**Status:** resolved

- [x] Table `companion_call`: time, ticker, price, what woke it, model, latency, number of recommendations, `reason`, asked by the user or not, error if it failed
- [x] Automatic calls, with or without recommendations; Analyze now, questions and the Pre-market brief, marked as asked; a call the limits held back leaves no row
- [x] `Answer` gains a required `reason` (about 12 words), also with an empty list; the instructions ask for it and keep ADR 0024's rule (no quantity, average price or P&L)
- [x] The `Wait`s with a rule an automatic call gets are kept in its row, not as cards
- [x] Each `recommendation` row points to its call
- [x] The daily count of automatic calls comes from the table; `companion-calls.json` is no longer written or read; the limit and the panel's `23 / 60 automatic calls` don't change
- [x] Panel: `26 calls · 1 card · 25 silent` under the day's summary, folded; unfolded, each call with no card with its time, ticker, what woke it and its `reason`
- [x] pytest (rows of every kind, the count, the reason required) and vitest (the panel's line and list)
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

Every call now leaves a `companion_call` row (`Journal.start_call` / `finish_call`), written before the engine is asked and completed with the `reason`, the recommendations it made, the latency or the error. Each `recommendation` row has its `call_id`, and the day's automatic calls are counted from the table. `GET /api/companion/calls` gives the day's rows, which the panel folds under the summary (`callLog` in `companion.ts`). A question's or brief's row has no `reason` (the answer is in words) and counts as one card.

Not checked against the real engine or the app in a browser: whether the `reason` adds latency, and how the folded list looks.
