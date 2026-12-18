# 07: Final PAPER check

**What to build:** with TWS in PAPER and the market open, use the whole feature and write what happened in Comments. Nothing here has been checked against IB by a test.

**Blocked by:** 04, 05, 06

**Status:** ready-for-human

- [x] A blank quantity with the Risk on: the quantity and the stop in TWS match the preview, and no take profit is sent
- [ ] A tight stop that the Budget caps: the dialog and the log say so
- [ ] Ctrl+Shift+C with the Risk on: sized from `Stop loss %`, or from the whole premium with none
- [x] Drag the line on the underlying's chart: IB has the new price of the condition (ticket 06, a call and a put)
- [ ] With the underlying gone the holding's way, drag the stop past where it was at the entry: accepted
- [x] BE Stop, BE Trail and Alt+S on the contract's chart replace the stop; TWS never shows two (steps in ticket 05's Comments)
- [x] Add a take profit beside an Underlying stop: refused with the reason, nothing sent
- [ ] An index (SPX): IB takes the condition on the index
- [x] A stop and a take profit on a holding (`ocaType` 2, ADR 0020): IB takes both with no margin warning; if the take profit fills in part, the stop stays for what is left; filled whole, the stop is cancelled
- [x] When a stop fires, note the real loss against the estimated one

## Comments
- 2026-12-17 (agent, from the PAPER checks of tickets 03, 05 and 06):
  - A blank quantity with the Risk on: 1 QQQ 17 Dec 666 C (`Risk $174.40 (2%) / $116.45 per contract (delta 0.42 × $2.75) = 1 contract`), with its Underlying stop at 662.50 and no take profit; IB, asked from another client, had that quantity and condition. The same with 3 contracts and the stop at 664.00. Read from IB, not looked at in TWS.
  - When a stop fired (ticket 03): 4 QQQ 17 Dec 656 P bought at 1.81, Underlying stop 657.85, sold at 1.63: $72 lost before commissions, against the $65 to $77 the dialog estimated as the price moved.
- 2026-12-18 (agent, the user placing the orders; PAPER): a stop and a take profit on a holding, in an `ocaType` 2 group (ADR 0020). 2 QQQ 18 Dec 668 C bought at 1.84 with an Underlying stop; ⌥S put a `STP` in its place, ⌥P a take profit beside it.
  - Asked from another client, IB keeps both in the app's group with type 2; the take profit is `Submitted`, with no margin warning, and the stop waits as `PreSubmitted`.
  - The take profit, dragged to 2.10, filled in two parts: at the first, IB took the stop from 2 to 1; at the second it cancelled it. Both sold at 2.10. With type 1 (2026-12-17) the stop was cancelled at the first.
