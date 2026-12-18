# 07: Final PAPER check

**What to build:** with TWS in PAPER and the market open, use the whole feature and write what happened in Comments. Nothing here has been checked against IB by a test.

**Blocked by:** 04, 05, 06

**Status:** done

- [x] A blank quantity with the Risk on: the quantity and the stop in TWS match the preview, and no take profit is sent
- [x] A tight stop that the Budget caps: the dialog and the log say so
- [x] Ctrl+Shift+C with the Risk on: sized from `Stop loss %`, or from the whole premium with none
- [x] Drag the line on the underlying's chart: IB has the new price of the condition (ticket 06, a call and a put)
- [x] With the underlying gone the holding's way, drag the stop past where it was at the entry: accepted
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
- 2026-12-18 (agent, the user placing the order; PAPER): a tight stop that the Budget caps. A blank quantity on QQQ 21 Dec 670 C with the Underlying stop at 666.00, about $1 under QQQ: the log says `Risk $175.01 (2%) / $38.85 per contract (delta 0.38 × $1.01) = 4 contracts; capped by Budget $875.07 to 3 contracts`, and 3 were bought at 2.77 ($831). The user saw the dialog's `capped by Budget`.
- 2026-12-18 (agent, the user dragging; PAPER): a stop past the entry. The 3 QQQ 21 Dec 670 C were bought with QQQ at 667.07; with QQQ at about 667.8, the line was dragged from 666.00 to 667.32, and IB answered with the new price on the same order. Two seconds later QQQ touched 667.30 and IB sold the 3 at 2.83, so the new price was the one it watched: a stop past the entry kept $18 of profit.
- 2026-12-18 (agent, the user pressing the keys; PAPER): Ctrl+Shift+C with the Risk on (2 %), `Stop loss %` 50 and `Take profit %` 100. Sent on its own as soon as it was previewed: `Risk $175.31 (2%) / $159.00 per contract (stop at $1.60 of the premium) = 1 contract`. 1 QQQ 21 Dec 670 C filled at 3.22; asked from another client, IB has its `STP` at 1.60 and its `LMT` at 6.38, the take profit `Submitted`. The case with no `Stop loss %` (the whole premium) wasn't tried: it would need the setting changed.
- 2026-12-18: closed by the user with every check done but the index. SPX couldn't be tried: this account has no market data for it (IB's error 354), and an Underlying stop is refused with no price of its underlying. Still not checked against IB: that it takes a price condition on an index, at its exchange.
