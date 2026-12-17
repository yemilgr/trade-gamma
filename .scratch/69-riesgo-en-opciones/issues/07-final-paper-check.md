# 07: Final PAPER check

**What to build:** with TWS in PAPER and the market open, use the whole feature and write what happened in Comments. Nothing here has been checked against IB by a test.

**Blocked by:** 04, 05, 06

**Status:** ready-for-human

- [ ] A blank quantity with the Risk on: the quantity and the stop in TWS match the preview, and no take profit is sent
- [ ] A tight stop that the Budget caps: the dialog and the log say so
- [ ] Ctrl+Shift+C with the Risk on: sized from `Stop loss %`, or from the whole premium with none
- [x] Drag the line on the underlying's chart: IB has the new price of the condition (ticket 06, a call and a put)
- [ ] With the underlying gone the holding's way, drag the stop past where it was at the entry: accepted
- [x] BE Stop, BE Trail and Alt+S on the contract's chart replace the stop; TWS never shows two (steps in ticket 05's Comments)
- [x] Add a take profit beside an Underlying stop: refused with the reason, nothing sent
- [ ] An index (SPX): IB takes the condition on the index
- [ ] A stop and a take profit on a holding (`ocaType` 2, ADR 0020): IB takes both with no margin warning; if the take profit fills in part, the stop stays for what is left; filled whole, the stop is cancelled
- [ ] When a stop fires, note the real loss against the estimated one
