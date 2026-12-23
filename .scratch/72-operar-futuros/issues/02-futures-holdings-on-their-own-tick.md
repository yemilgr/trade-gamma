# 02: Futures holdings on their own tick

**What to build:** a futures holding opened in TWS is managed from the Account drawer at prices that exist. Today everything that isn't an option is put on a cent. Close, Close Half, BE Stop, BE Trail, a price dragged and an order sent again use the product's tick, and the orders placed carry `outsideRth`. The drawer names each month (`MNQ Mar27`) and counts in contracts. One place decides the tick of an instrument. Spec: [../spec.md](../spec.md), "El tick", "Órdenes" and "Cuenta".

**Blocked by:** None (can start immediately)

**Answer:** `ticks.py` and `tick.ts` decide the tick; `protective.send` marks every order of a future `outsideRth`, but a market one since the check in PAPER (ticket 01): IB ignores the mark there and warns of it, which showed as "not working yet" on every Close. Found on the way: IB's portfolio gives a future with no exchange, and the app routed it through SMART, so a Close would have been turned down; it goes to the product's own exchange now. The order lines' model (`orderLines.ts`) still knows shares and options only, as no future is drawn until ticket 05; meanwhile a futures holding's Bracket button is disabled, since its chart would be the stock's of the same symbol.

**Status:** done

- [x] One function gives an instrument's tick: an option's by its price, a future's from IB by its contract (kept once asked), a cent for a share; no `0.01` is left written for "not an option" in `closing.py` nor in the page's models
- [x] It works for a month that isn't the front one and for a future that isn't an index's; with no tick from IB the action is refused and nothing is sent
- [x] BE Stop and BE Trail on MNQ (0.25), M2K (0.1) and MYM (1), rounded to the profit side
- [x] Every order placed, moved or sent again on a futures holding carries `outsideRth`, a trailing stop too, and keeps its type: no `STP LMT`
- [x] A Close is an `MKT` at any hour the future trades. While it's closed, it's accepted and its notice says it waits, when the market opens, and that the holding has no stop meanwhile
- [x] The rows of holdings, orders and trades of a `FUT` carry their month, multiplier and tick; the page names them `MNQ Mar27`, in contracts
- [x] The fills of ES1! don't show on the stock ES's chart, nor the other way round (`marksOf` only leaves options out today)
- [x] pytest against the fake IB and vitest of the page's models; the shares' and options' suites pass untouched
