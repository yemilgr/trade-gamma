# 03: PAPER check of the conditional order

**What to build:** with TWS in PAPER and the market open, buy options with an Underlying stop and write in Comments what IB does with them. If IB doesn't take the order as a leg of the Bracket, stop: tickets 05 and 06 and ADR 0028 have to be thought again. Spec: [../spec.md](../spec.md), "Sin comprobar con IB".

**Blocked by:** 02

**Status:** ready-for-human

- [ ] IB accepts a call and a put with an Underlying stop and a take profit, and TWS shows the condition with the right price and side
- [ ] The status it gives the stop while it waits; the app lists it
- [ ] The underlying crosses the stop: the option is sold and the take profit cancelled
- [ ] The take profit fills: the stop is cancelled
- [ ] Close Half and a changed quantity: IB takes the new quantity and TWS still shows the condition
- [ ] In TWS, the condition's price of the live order can be changed (what ticket 06 will do from the app)
- [ ] After restarting the app, the orders list still names the stop with its price
