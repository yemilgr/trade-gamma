# 08: Final check in PAPER

**What to build:** nothing: the user checks in PAPER what the tests can't, before using it on LIVE, and the docs are brought up to date with what was built. Spec: [../spec.md](../spec.md).

**Blocked by:** 04, 05, 06, 07

**Status:** ready-for-human

- [ ] MNQ long and short, in regular hours and overnight: from the dialog, with Ctrl+Shift and from the chart
- [ ] The Bracket in TWS: contract, quantity, prices on the tick, GTC and outside RTH; the stop fills overnight
- [ ] Sized by the Risk, and cut by the Budget and by the available funds; the margin shown against TWS's
- [ ] A stop, a take profit, a trailing stop and a Bracket placed from the chart; a drag; a quantity changed; BE Stop and BE Trail
- [ ] Close, Close Half and a partial close, by day and overnight; a Close sent between 17:00 and 18:00 ET
- [ ] An Open refused while closed; YM1! refused for want of a quote, with IB's reason
- [ ] At a real roll: the notice, the mark, and the old month closed from the drawer
- [ ] `docs/ARCHITECTURE.md`, `CLAUDE.md`, `.env.example` and the shortcuts' help say what was built; ADR 0032's status and its "not checked" list are updated
