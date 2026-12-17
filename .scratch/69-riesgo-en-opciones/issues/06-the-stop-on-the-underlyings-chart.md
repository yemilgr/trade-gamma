# 06: The stop on the underlying's chart

**What to build:** an Underlying stop is a line on the chart of its underlying, `SL 396.00 · 5 × 400 C`, that is dragged to move the stop: PAPER sends on release, LIVE asks first. Spec: [../spec.md](../spec.md), user stories 34–37.

**Blocked by:** 02, 03

**Status:** ready-for-agent

- [ ] One line per Underlying stop, with its contract and quantity, on the latest session of the underlying's charts, beside the lines of its shares; also while the entry rests. None on the contract's chart
- [ ] Dragging it changes the condition's price on the live order, to the cent, the rest of the order kept. If ticket 03 found IB doesn't allow it, it's cancelled and sent again in its pair, as ADR 0017 does
- [ ] Its side is checked against the underlying's price now, not the holding's average price: it can go past where the underlying was at the entry. Refused on the wrong side, or with no price of the underlying
- [ ] The page shows the same limit while dragging, as it moves
- [ ] The LIVE confirmation and the notices name the contract and both prices
- [ ] The contract's quantity isn't worked out again
- [ ] With the account stale, or an order of another application, the line is locked, as the others
- [ ] pytest (the move, each refusal, what the fake IB gets) and vitest (the lines' model: a call, a put, several contracts, none on the contract's chart, the range)
- [ ] Docs: `docs/ARCHITECTURE.md`
