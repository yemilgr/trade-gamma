# 01: PAPER check of the orders

**What to build:** a probe script, like `.scratch/72-operar-futuros/probe_ib_orders.py`, that sends the orders spec 75 needs to a PAPER account, and a note with what IB answered. Run in regular hours. It refuses to run on a LIVE account and leaves nothing resting. Spec: [../spec.md](../spec.md); ADR [0036](../../../docs/adr/0036-an-open-can-wait-at-a-drawn-entry.md).

**Blocked by:** none

**Status:** ready-for-human

- [ ] A market sell of an option with two price conditions joined by "or" is taken as the child of a buy, with no margin warning; it fires at the stop and, in another run, at the target. For a call and a put
- [ ] Which condition's conjunction IB reads, and the order in which it gives the two back
- [ ] A conditional `MKT` `DAY` buy with that GTC child: it waits, buys at the touch, and the child is active after it
- [ ] The conditions of both come back after a restart and survive a changed price and a changed quantity
- [ ] When the entry is cancelled, or expires at the end of the session, its children go too. Written down: what IB says when it expires
- [ ] A partly filled entry that expires or is cancelled: whether its children stay for what was bought. If they go, the spec needs a rule for it before ticket 02 starts
- [ ] A `DAY` `LMT` and `STP` entry with GTC legs, for shares and for a future
- [ ] An `orderRef` with a mark and a UUID comes back whole
- [ ] The answer to "do options carry a target?" is written in the spec and ADR 0036

## Comments

2026-12-28: [`../probe_ib_entry_orders.py`](../probe_ib_entry_orders.py) is written and has only run against the fake IB: nothing has been asked of IB yet. With TWS on a PAPER account, in regular hours, from `backend/`:

    uv run python ../.scratch/75-entrar-desde-un-dibujo/probe_ib_entry_orders.py PHASE

`conditions`, `conjunction`, `fire`, `entries` and `partial`, then `expire` in the afternoon (it waits until 17:15 ET). "After a restart" is checked as the app's: the script reconnects, TWS isn't restarted. What each prints is kept in `../results/`. The note of what IB answered, and the answer in the spec and ADR 0036, come from those.
