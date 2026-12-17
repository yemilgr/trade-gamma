# 03: PAPER check of the conditional order

**What to build:** with TWS in PAPER and the market open, buy options with an Underlying stop and write in Comments what IB does with them. If IB doesn't take the order as a leg of the Bracket, stop: tickets 05 and 06 and ADR 0028 have to be thought again. Spec: [../spec.md](../spec.md), "Sin comprobar con IB".

**Blocked by:** 02

**Status:** done

- [x] IB accepts a call and a put with an Underlying stop and a take profit, and TWS shows the condition with the right price and side
- [x] The status it gives the stop while it waits; the app lists it
- [x] The underlying crosses the stop: the option is sold and the take profit cancelled
- [x] ~~The take profit fills: the stop is cancelled~~ No take profit is sent beside it any more: IB held it back (Comments)
- [x] Close Half and a changed quantity: IB takes the new quantity and keeps the condition
- [x] In TWS, the condition's price of the live order can be changed (what ticket 06 will do from the app)
- [x] After restarting the app, the orders list still names the stop with its price

## Comments

- 2026-12-17 (agent, with the user placing the orders; PAPER, market open, about $7,500 of available funds): **with an Underlying stop, IB holds the Bracket's take profit back for margin.** One run of each, the same contract and quantity (4 QQQ 17 Dec 659 C, entry at market, filled):
  - Underlying stop 656.00, take profit 3.40: both legs accepted and alive; asked from another client, IB gives back the condition (`PriceCondition`, QQQ, `isMore=False`, 656.0), `conditionsIgnoreRth=False` and the mark in `orderRef`. The stop waits in `PreSubmitted`. The take profit stays in `PreSubmitted` too, over two minutes after the fill, and TWS shows a warning on one of the two rows: "The order has been accepted by the system but will not be sent to the exchange until the financial capacity of this account is sufficient to cover the margin requirements". TWS's Orders tab shows it on the take profit.
  - The same with no Underlying stop (the percent one: `STP` 0.84, `LMT` 3.36): the take profit is `Submitted` at once, with no warning.
  - In both, IB puts the legs in a group of its own with `ocaType` 3, so the type alone isn't the cause. Guess, not checked: IB doesn't take the conditional market sell as the other exit of the same holding, and counts the second sell as a short sale (as in ADR 0020).
  - The app says nothing of it: no error arrives, and the list only differs in the status (`PreSubmitted` instead of `Submitted`).
  - Close with an Underlying stop: IB confirms both cancels, then the sale fills.
- 2026-12-17 (agent, the user placing the order; PAPER): **the stop triggers, sells and cancels the take profit.** 4 QQQ 17 Dec 656 P bought at 1.81, Underlying stop 657.85 (`isMore=True`), take profit 3.62.
  - The take profit was held back for margin again: TWS shows the warning on the `ProfitTaker` row.
  - About three minutes later, with QQQ rising past the stop, IB sold the 4 at 1.63 (the fill's `permId` is the stop's, no Close was sent) and cancelled the take profit in the same second. Loss before commissions $72; the dialog had estimated $65 to $77 as the price moved.
  - TWS lists the stop as an `MKT` with a clock ("The conditions for this order will be triggered during regular trading hours only") and nothing in Stop Price.
  - Not checked yet: the condition's price and side as TWS shows them, a changed quantity, Close Half, the condition's price changed in TWS, and a restart. The take profit can't fill while it is held back.
- 2026-12-17 (agent, the user placing the order; PAPER): **an OCA group of the app's with `ocaType` 1 doesn't free the take profit.** Tried with both legs born in one group (`US-…`, the change since undone, never committed): 4 QQQ 17 Dec 661 C, Underlying stop 656.00, take profit 3.08. IB keeps the type 1 (it renames the group), and the take profit is still `PreSubmitted` with TWS's margin warning on `ProfitTaker`. So the group's type isn't it, in either direction.
  - In that same trial a Close Half (4 → 2) was refused: IB turned down both resized legs with `10326 OCA group revision is not allowed`, because it had renamed the group the app sent. The app answered 409, the Half wasn't sent and both legs stayed for 4; a Close then went through. A Bracket's legs must not carry a group of the app's. Close Half with the legs as they are in `main` is still to be checked.
- 2026-12-17 (agent, the user placing the order; PAPER): **the Underlying stop can't be an `STP`.** Tried as a conditional `STP` with a trigger far over the premium (the change since undone, never committed). IB refuses it with 148: "Conditional submission of orders is supported for Limit, Market, MidPrice, Relative and Snap order types only".
  - The stop is the Bracket's second order and is sent with `transmit=False`, yet the refusal leaves the whole Bracket in TWS **untransmitted** (a Transmit button on each row): nothing was bought. IB doesn't list those orders to the API. The app waited its 30 s, answered 503 ("IB didn't confirm the order in 30 s…") with Confirm enabled again, and leaves the three rows for the user to discard in TWS. The same would happen with any leg IB refuses before the last one is sent.
  - So neither the group's type nor the order's type gets a take profit to work beside an Underlying stop, with an account that can't cover the options sold short.
- 2026-12-17: the user decided to send no take profit with an Underlying stop, with the dialog saying so (ADR 0028 amended; tickets 05 and 07 changed to match). The stop itself works, so 05 and 06 can go on once what is left here is checked: the condition as TWS shows it, a changed quantity, Close Half, the condition's price changed in TWS and a restart.
- 2026-12-17 (agent, the user placing and changing the orders; PAPER), with no take profit sent: 4 QQQ 17 Dec 660 C at 1.71, Underlying stop 655.50. After each step IB was asked from another client for what it holds.
  - Only the stop goes with the entry, with no margin warning. It waits in `PreSubmitted`; the orders list reads `Stop · QQQ ≤ 655.50`.
  - Its quantity changed from the app, 4 → 3 → 4: IB takes it on the same order (same `permId`), with its condition and its mark.
  - Close Half: the stop goes to 2, two are sold at 1.51, and the condition stays.
  - The condition's price changed in TWS, 655.50 → 655.00: IB takes it on the live order, which is what ticket 06 will do from the app.
  - **The app went on showing 655.50**: ib_async doesn't copy the conditions of an order it knows already. A quantity changed from the app, or a Close Half, would have sent the old price back to IB. Fixed in `ib_conn.OrderWrapper`, with a test; ticket 06 needs it too, to hear IB confirm a move.
  - A restart with the stop alive: the list names it with its price (655.00 by then) and its holding.
  - With the fix running: the condition changed again in TWS, 655.00 → 654.50, shows in the app without a restart. The quantity then changed from the app, 2 → 1 → 2, also on the order heard back after a restart, and IB keeps 654.50 both times.
- 2026-12-17: the user confirms that TWS showed the condition right: QQQ, `≤` and the price. Seen for a call; the put's, `≥ 657.85`, was read from IB and it fired there. Every check is done; the index is ticket 07's.
