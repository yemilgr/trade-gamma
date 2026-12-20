# 05: The launcher finds futures

**What to build:** typing a future's root in the launcher lists its continuous future: `MNQ1!`, tagged `FUTURES`, with its product name and its exchange (CME). It lists only CME Group products in USD, one row per root and exchange. The launcher gains its **Futures** tab. In that tab, Enter on a typed root (`MNQ`) loads `MNQ1!`; typing `MNQ1!` loads it in any tab. A future loaded becomes a recent ticker, kept with its kind. Its icon is a monogram of its root.

The futures come from IB's own search answer (ticket 01, [../ib-futures.md](../ib-futures.md)): each product is an `IND` entry with `FUT` among its derivatives, its exchange in `primaryExchange` and the product's name in its description. No contract details are needed. Spec: [../spec.md](../spec.md), "Búsqueda" and "Modelo del Lanzador".

**Blocked by:** 01, 03, 04

**Status:** ready-for-agent

- [ ] The search answers each match with its kind: `stock`, `index` or `future`
- [ ] A future's match is `ROOT1!`, from an `IND` entry with `FUT` among its derivatives, on CME, CBOT, NYMEX or COMEX and in USD, named by its description; one row per root and exchange; ICE, Eurex and non-USD products (ESTR, CME, EUR) don't show
- [ ] An entry whose `ContFuture` doesn't qualify is left out
- [ ] `ES` lists both the stock and `ES1!`
- [ ] Each qualification added to the search goes through `answers.answered`; the search still asks IB for one search at a time
- [ ] The launcher has the Futures tab, between Stocks and Indices; All lists futures too
- [ ] In Futures, Enter on a typed root loads `ROOT1!`; `ROOT1!` typed loads it in every tab
- [ ] Recents keep their kind; a recent kept before this spec reads as it did
- [ ] A future's row carries the `FUTURES` tag and a monogram icon of its root
- [ ] The fake IB answers a search with futures the way ticket 01's note found IB does: `IND` entries with `FUT` among their derivatives, beside stocks, bonds and other exchanges' products
- [ ] pytest through the endpoint: `MNQ` gives `MNQ1!` with name and exchange; `ES` gives the stock and the future; a non-CME or non-USD future isn't listed
- [ ] vitest: the Futures tab's rows, the typed row in Futures, a recent future, a recent with no kind
- [ ] `docs/ARCHITECTURE.md`'s search entry says where futures come from
