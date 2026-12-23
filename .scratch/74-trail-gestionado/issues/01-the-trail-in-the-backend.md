# 01: The trail in the backend

**What to build:** a Managed Trail in `$` and `%` for shares and for an option on its premium. The backend places the stop, moves it behind the live price and keeps it across a restart. Spec: [../spec.md](../spec.md).

**Blocked by:** none

**Status:** ready-for-agent

- [ ] The level is a pure function, tested for long and short: never against the holding, on the tick, never within a tick of the market
- [ ] At most one change a second, and only for a tick or more
- [ ] Endpoints to preview, place, edit, pause, resume and end a trail; the trails reach the page through the websocket
- [ ] Its side is checked against the market, not the average price: a stop in profit is moved
- [ ] The take profit beside it is kept, born in one group with it (ADR 0020)
- [ ] It belongs to the account and the conId: it follows a stop sent again with another order id, and waits while another action runs on the holding
- [ ] Restart and reconnection resume it from the price then; a stop moved elsewhere pauses it; three failures in a row pause it, the stop staying put
- [ ] It ends when the holding closes, or its stop fills, is cancelled or is replaced
- [ ] Prices go through `Level1Lines`, orders through `Closer` and `protective.send`
