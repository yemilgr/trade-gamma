# 01: Check the margin and the overnight orders in PAPER

**What to build:** nothing in the app: a script beside the spec, in the manner of [../../71-futuros/probe_ib_futures.py](../../71-futuros/probe_ib_futures.py), and a note `ib-futures-orders.md` with what IB answered. It refuses to run on an account that isn't paper (`D…`). The user runs it, or gives the word to run it: it sends real orders to the paper account. Spec: [../spec.md](../spec.md), "Margen" and "Órdenes"; ADR [0032](../../../docs/adr/0032-index-futures-are-traded-in-the-front-month.md).

**Blocked by:** None (can start immediately)

**Status:** ready-for-human (in progress: [../ib-futures-orders.md](../ib-futures-orders.md) has the day's margin)

- [ ] A what-if of one MNQ, long and short, gives an initial margin change; how long it takes, and what it gives by day, overnight and with the market closed
- [ ] What the what-if gives with an MNQ already held the same way, and with an NQ held the other way (nothing, or a negative change)
- [x] The what-if leaves no order in TWS nor in `openTrades`
- [x] Which tag and currency `AvailableFunds` comes with
- [ ] The commission the what-if gives against the one of the fills
- [ ] Overnight (18:00 to 9:30 ET), an `STP` and a `TRAIL` with `outsideRth` trigger and fill, and an `MKT` fills; whether they do without the mark
- [ ] What IB does with an `MKT` DAY sent between 17:00 and 18:00 ET, and at the weekend: held, refused or cancelled, and with which code
- [ ] Whether IB sends 2109 (its outside-RTH mark ignored) for a future's `MKT` with `outsideRth`, which the app shows as "not working yet", and which `exchange` its portfolio gives a `FUT`
- [ ] For a product quoted in cents (ZC), that `priceMagnifier` is 100 and the portfolio's `averageCost` is in dollars (price × multiplier / 100), as ticket 02 assumes from memory
- [ ] The answers that contradict the spec are taken to the user before tickets 03 and 04 rely on them
