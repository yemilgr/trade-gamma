# 07: Final PAPER check

**What to build:** with TWS in PAPER and the market open, use the whole feature and write what happened in Comments. Nothing here has been checked against IB by a test.

**Blocked by:** 04, 05, 06

**Status:** ready-for-human

- [ ] A blank quantity with the Risk on: the quantity, the stop and the take profit in TWS match the preview
- [ ] A tight stop that the Budget caps: the dialog and the log say so
- [ ] Ctrl+Shift+C with the Risk on: sized from `Stop loss %`, or from the whole premium with none
- [ ] Drag the line on the underlying's chart: TWS shows the new price of the condition
- [ ] BE Stop, BE Trail and Alt+S on the contract's chart replace the stop; TWS never shows two
- [ ] Add a take profit beside an Underlying stop: TWS shows both, the condition is there and nothing is sold
- [ ] An index (SPX): IB takes the condition on the index
- [ ] When a stop fires, note the real loss against the estimated one
