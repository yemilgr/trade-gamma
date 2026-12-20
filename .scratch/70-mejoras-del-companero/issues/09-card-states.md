# 09: Cards with states

**What to build:** each recommendation has a state, worked out in the page from the price, its invalidation, the executions, the orders and the later cards; the panel shows the active ones under **Now** and the rest folded under **Earlier today**. State changes are silent. Spec: [../spec.md](../spec.md), *Tarjetas con estado*.

**Blocked by:** 02, 06

**Status:** ready-for-agent

- [ ] Entries: `active` while within M of the entry and before 15:30 ET; `taken` by an execution of the ticker in its direction (shares, a call for a long; shares short, a put for a short); `invalidated`; `expired`; `superseded` by a newer card of the ticker (a repeat isn't one)
- [ ] Management: `followed` (a sale that closes or reduces the holding; a stop moved to within M of the one proposed), `superseded` by a newer card of the holding, `no longer applies`
- [ ] `Wait` and replies in words have no state
- [ ] Worked out, not stored: the same after a reload
- [ ] Panel: **Now** with the active ones, the last seen first (a repeat rises); **Earlier today (n)** folded, each with its state and the journal's outcome, an expired one too
- [ ] No voice, popup or notification on a state change; the 30 s highlight and the read-aloud button as today
- [ ] vitest for each state and the panel's order
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
