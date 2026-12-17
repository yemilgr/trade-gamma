# 06: The stop on the underlying's chart

**What to build:** an Underlying stop is a line on the chart of its underlying, `SL 396.00 · 5 × 400 C`, that is dragged to move the stop: PAPER sends on release, LIVE asks first. Spec: [../spec.md](../spec.md), user stories 34–37.

**Blocked by:** 02, 03

**Status:** done

- [x] One line per Underlying stop, with its contract and quantity, on the latest session of the underlying's charts, beside the lines of its shares; also while the entry rests. None on the contract's chart
- [x] Dragging it changes the condition's price on the live order, to the cent, the rest of the order kept. If ticket 03 found IB doesn't allow it, it's cancelled and sent again in its pair, as ADR 0017 does
- [x] Its side is checked against the underlying's price now, not the holding's average price: it can go past where the underlying was at the entry. Refused on the wrong side, or with no price of the underlying
- [x] The page shows the same limit while dragging, as it moves
- [x] The LIVE confirmation and the notices name the contract and both prices
- [x] The contract's quantity isn't worked out again
- [x] With the account stale, or an order of another application, the line is locked, as the others
- [x] pytest (the move, each refusal, what the fake IB gets) and vitest (the lines' model: a call, a put, several contracts, none on the contract's chart, the range)
- [x] Docs: `docs/ARCHITECTURE.md`
- [x] In PAPER, with the user: IB takes the new price sent by the app (steps in Comments)

## Comments

- 2026-12-17 (agent): done but for the check against IB. IB takes the condition's price changed on the live order (ticket 03), so there is no cancel and resend.
  - The wait for IB's confirmation reads the price inside the condition; it needs `ib_conn.OrderWrapper`, from ticket 03.
  - With no price of the underlying on the page, the drop goes to the backend, which asks IB for one and refuses with none.
  - The notice of a drop on the wrong side gives the price it was dropped at in the backend's words: `Couldn't move the underlying stop on TSLA 18 Dec 26 400 C from 397.40: TSLA: underlying stop $398.72 must be below $398.00 for a call`.
  - Seen on screen with the app over the tests' fake IB, never TWS: the lines of a call and of a put whose entry rests, a drag in PAPER (one order sent, only its condition's price changed), one on the wrong side (nothing sent), the line held following the price as it crosses, the LIVE question and the click on the quantity.
- **To check in PAPER** (the user, market open, with this version running):
  1. Buy a call with an Underlying stop a little under the price, and wait for it to fill. On the underlying's chart there is a line `SL <price> · <n> × <strike> C`.
  2. Drag it to another price under the underlying's. The line must stay there, with no red notice. A notice `IB did not confirm the new price…` after 30 s, or the line going back, means IB didn't take it.
  3. In TWS, look at the order's condition: the new price, still `≤` and on the same underlying; the quantity, GTC and MKT as before, and one order only.
  4. Drag it over the underlying's price: the line stops a cent short of it, and letting go there shows why it wasn't moved. TWS keeps the last price.
  5. The same with a put, whose stop is over the price (`≥`).
  6. If the underlying rises, drag the stop over where it was when you bought: it must be accepted.
- 2026-12-17 (agent, the user placing and dragging; PAPER, with this version running): steps 1 to 4 for a call, 2 QQQ 17 Dec 665 C at 1.13 with the Underlying stop at 661.00.
  - The line dragged to 662.24: asked from another client, IB has the new price on the same order (same `permId`), still `≤` on QQQ, 2 contracts, GTC, MKT and its mark, and no other order. The line and the orders list show 662.24.
  - Dropped over QQQ's price: no request reached the backend, the line is back at 662.24 and IB keeps it.
  - The condition was read from IB, not looked at in TWS. Close cancelled the stop and sold.
  - Step 5, 2 QQQ 17 Dec 663 P at 1.44 with the stop at 666.00: dragged to 667.11, 668.03 and 666.02, and IB took each on the same order, still `≥`. Dropped under QQQ's price, nothing was sent and the user saw the notice that says why.
  - Step 6, a stop past where the underlying was at the entry, couldn't be tried: QQQ didn't move the holding's way. Left to ticket 07; the tests cover it.
