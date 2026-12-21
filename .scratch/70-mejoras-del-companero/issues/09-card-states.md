# 09: Cards with states

**What to build:** each recommendation has a state, worked out in the page from the price, its invalidation, the executions, the orders and the later cards; the panel shows the active ones under **Now** and the rest folded under **Earlier today**. State changes are silent. Spec: [../spec.md](../spec.md), *Tarjetas con estado*.

**Blocked by:** 02, 06

**Status:** resolved

- [x] Entries: `active` while within M of the entry and before 15:30 ET; `taken` by an execution of the ticker in its direction (shares, a call for a long; shares short, a put for a short); `invalidated`; `expired`; `superseded` by a newer card of the ticker (a repeat isn't one)
- [x] Management: `followed` (a sale that closes or reduces the holding; a stop moved to within M of the one proposed), `superseded` by a newer card of the holding, `no longer applies`
- [x] `Wait` and replies in words have no state
- [x] Worked out, not stored: the same after a reload
- [x] Panel: **Now** with the active ones, the last seen first (a repeat rises); **Earlier today (n)** folded, each with its state and the journal's outcome, an expired one too
- [x] No voice, popup or notification on a state change; the 30 s highlight and the read-aloud button as today
- [x] vitest for each state and the panel's order
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

`frontend/src/cardStates.ts` (pure, vitest) works the states out; `useSetups` runs it every second while the panel is open, and `CompanionPanel` shows **Now** and **Earlier today (n)**. See `docs/ARCHITECTURE.md`.

How the spec's gaps were read:

- An entry whose price is already more than M from the market when it is said is `expired` at once.
- "A newer card of the ticker" is any newer recommendation, a `Wait` or a `Close` too.
- `Wait`s and replies are under Earlier today, which unfolds by itself when one has just arrived.
- A card naming no holding is matched with any holding of the ticker.
- `Move stop` is told by the orders there are now: a stop moved as proposed and then moved on, or filled, is no longer seen, and the card ends as `no longer applies`, `superseded` or goes back to `active`.
- A ticker on no live chart has no price or ATR: its entries don't expire by price.
- The states are worked out only while the panel is open (ticket 10 will need them with it closed), and stay as they were in a replay.

Not checked in a browser with a backend.
