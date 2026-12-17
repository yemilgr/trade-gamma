# 05: Actions on a holding with an Underlying stop

**What to build:** what ticket 02 refuses now works. BE Stop, BE Trail and a stop or a trailing stop placed on the contract's chart replace the Underlying stop, and the notice says so. A take profit and Bracket stay refused beside it: IB would hold the take profit back for margin (ticket 03, ADR 0028). The companion knows the holding has a stop and at what price of the underlying. Spec: [../spec.md](../spec.md), user stories 39–41 and 44; ADRs 0017 and 0020.

**Blocked by:** 02, 03

**Status:** ready-for-agent

- [ ] BE Stop, BE Trail and a protective stop or trailing stop replace it in the order of ADR 0017; if IB turns the new one down, the Underlying stop is put back with its condition
- [ ] The previews, the LIVE confirmation and the notices name it: `replaces the underlying stop at 396.00`
- [ ] A take profit and a Bracket are refused while it rests, with a reason that says why, nothing sent or cancelled
- [ ] Never more than one stop on a holding, whatever the order of the actions
- [ ] The companion's holdings say the stop's price is the underlying's, and it isn't told as a price of the premium
- [ ] The refusals of ticket 02 are gone, but for those two
- [ ] pytest through the endpoints against the fake IB (each action, its failure and what is put back) and vitest (the pending Bracket, the break-even buttons and the protective orders' models)
- [ ] Docs: `docs/ARCHITECTURE.md`
