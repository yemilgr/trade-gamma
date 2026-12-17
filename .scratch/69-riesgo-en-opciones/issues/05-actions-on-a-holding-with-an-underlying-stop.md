# 05: Actions on a holding with an Underlying stop

**What to build:** what ticket 02 refuses now works. BE Stop, BE Trail and a stop or a trailing stop placed on the contract's chart replace the Underlying stop, and the notice says so. A take profit and Bracket stay refused beside it: IB would hold the take profit back for margin (ticket 03, ADR 0028). The companion knows the holding has a stop and at what price of the underlying. Spec: [../spec.md](../spec.md), user stories 39–41 and 44; ADRs 0017 and 0020.

**Blocked by:** 02, 03

**Status:** done

- [x] BE Stop, BE Trail and a protective stop or trailing stop replace it in the order of ADR 0017; if IB turns the new one down, the Underlying stop is put back with its condition
- [x] The previews, the LIVE confirmation and the notices name it: `replaces the underlying stop at 396.00`
- [x] A take profit and a Bracket are refused while it rests, with a reason that says why, nothing sent or cancelled
- [x] Never more than one stop on a holding, whatever the order of the actions
- [x] The companion's holdings say the stop's price is the underlying's, and it isn't told as a price of the premium
- [x] The refusals of ticket 02 are gone, but for those two
- [x] pytest through the endpoints against the fake IB (each action, its failure and what is put back) and vitest (the pending Bracket, the break-even buttons and the protective orders' models)
- [x] Docs: `docs/ARCHITECTURE.md`

## Comments

- 2026-12-17 (agent): done but for the check against IB, which is ticket 07's (steps below).
  - Refused beside the take profit and the Bracket, and not in the list above, because replacing it then isn't safe: while its Open is only **partly filled** (`… has a partly filled Open with an underlying stop; try again once it fills or is cancelled`: what is still to fill would have no stop), once it has **started to sell**, and if it has **lost its condition**. Nothing is cancelled in any of them.
  - If it fires while IB is asked for the other applications' orders, before anything is cancelled, nothing is sent either: the portfolio may still show the holding, and the new stop would open a short. This holds for any order of the app on the contract, so for shares too.
  - If IB says nothing of the new stop nor of its cancel, the Underlying stop isn't put back, since the holding could then have two; the refusal says to check TWS. Before this, an ordinary stop was put back in that case: it isn't any more.
  - The entry line's SL button on the contract's chart works (a pending stop, whose bar says `Replaces the underlying stop at 396.00`); its TP and the Bracket button don't, the last with the reason.
  - A holding that also has a take profit on part of it (from another Open) gets the new stop for what that take profit covers, as ADR 0020 says, so part can be left with no stop: the preview and the notice say how many.
  - Seen on screen with the app over the tests' fake IB, never TWS: the BE Stop and BE Trail dialogs, the Bracket button, the SL button with its bar, and a trailing stop placed in LIVE, its question and its notice, leaving only the `TRAIL`.
- **To check in PAPER** (the user, market open, with this version running; use 2 contracts):
  1. Buy a call with an Underlying stop a little under the price and wait for it to fill. On the contract's chart press ⌥S and click under the premium. The notice ends `replaces the underlying stop at <price>`; TWS shows one order on the contract, a `STP`, and the line on the underlying's chart is gone.
  2. ⌥P and a click over the premium: now a take profit is accepted beside the `STP`, and TWS shows no margin warning on it.
  3. Close it. Buy another with an Underlying stop and press ⌥⇧S on its chart: only a `TRAIL` is left in TWS.
  4. Close it. Buy another and, before anything else, press ⌥P and click: refused with the reason, and TWS still has the Underlying stop with its condition. The Bracket button is disabled with the same reason.
  5. With that one at least a cent in profit, **BE Stop**: the dialog says `Replaces the underlying stop at <price>`, and TWS is left with one `STP` at what it cost.
  6. The same with **BE Trail** on another: one `TRAIL`.
  7. If IB ever turns a new stop down, the refusal ends `the underlying stop was put back`: look at its condition in TWS (the price, `≤` or `≥`, and the underlying) before going on. It can't be forced from the app.
- 2026-12-17 (agent, the user placing the orders; PAPER, with this version running; QQQ 17 Dec 666 C). After each step IB was asked from another client for what it holds.
  - Step 1, a stop from the contract's chart: the conditional order is cancelled, IB confirms, and one `STP` at 0.85 is left for the 2.
  - Step 2, a take profit right after: accepted beside the `STP` (the pair sent again in one group), `Submitted`, no margin warning. It filled at 1.15 and IB cancelled the stop.
  - Step 3, a trailing stop: one `TRAIL`, 0.35 behind, and the line on QQQ's chart is gone.
  - Step 4, a take profit beside the Underlying stop: refused with the reason, nothing sent, the stop as it was. The Bracket button wasn't tried.
  - Step 5, BE Stop: one `STP` at 1.24, the break-even, for the 3. The dialog's text wasn't seen by the agent.
  - Step 6, BE Trail, on 4 QQQ 17 Dec 664 P at 1.13 with the stop at 666.00: one `TRAIL`, 0.04 behind from 1.14, the break-even. The dialog's text wasn't seen by the agent.
  - Found on the way, not of this ticket, and fixed the same day (the page goes by the live P&L; `OrderWrapper` copies `trailStopPrice`; the pairs are `ocaType` 2, ADR 0020, still to be checked in PAPER):
    - The page checks a stop's side against the holding's market value as IB's portfolio has it, which lags: a valid stop was refused as not `below the market (0.90)` with the option at 1.03. The backend uses the live P&L.
    - The app shows a `TRAIL` at the price it was sent with (0.88) while IB trails it (0.99, asked from another client): ib_async leaves `trailStopPrice` out of an order it knows, as it did the conditions. It answers ADR 0017's open question: IB does update it.
    - With `ocaType` 1 the stop of a pair is cancelled at the take profit's first partial fill, so what is left of it has no stop until it fills.
