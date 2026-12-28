# 01: PAPER check of the orders

**What to build:** a probe script, like `.scratch/72-operar-futuros/probe_ib_orders.py`, that sends the orders spec 75 needs to a PAPER account, and a note with what IB answered. Run in regular hours. It refuses to run on a LIVE account and leaves nothing resting. Spec: [../spec.md](../spec.md); ADR [0036](../../../docs/adr/0036-an-open-can-wait-at-a-drawn-entry.md).

**Blocked by:** none

**Status:** ready-for-human

- [x] A market sell of an option with two price conditions joined by "or" is taken as the child of a buy, with no margin warning; it fires at the stop and, in another run, at the target. For a call and a put
- [x] Which condition's conjunction IB reads, and the order in which it gives the two back
- [x] A conditional `MKT` `DAY` buy with that GTC child: it waits, buys at the touch, and the child is active after it
- [x] The conditions of both come back after a restart and survive a changed price and a changed quantity
- [ ] When the entry is cancelled, or expires at the end of the session, its children go too. Written down: what IB says when it expires
- [ ] A partly filled entry that expires or is cancelled: whether its children stay for what was bought. If they go, the spec needs a rule for it before ticket 02 starts
- [x] A `DAY` `LMT` and `STP` entry with GTC legs, for shares and for a future
- [x] An `orderRef` with a mark and a UUID comes back whole
- [ ] The answer to "do options carry a target?" is written in the spec and ADR 0036

## Comments

2026-12-28, in PAPER, in regular hours, with [`../probe_ib_entry_orders.py`](../probe_ib_entry_orders.py). What each run printed is in `../results/` (not in git). **Left: the `expire` phase**, which answers the two unticked boxes about expiry.

### What was tested

| Phase | With | Result |
|---|---|---|
| `conditions` | SPY call and put | answered. A first run picked Flex options and gave no answer |
| `conjunction` | SPY call | answered |
| `fire` | SPY call and put, twice | answered: stop and target, call and put. The put's target only on the second run (SPY never touched the entry on the first) |
| `entries` | AAPL, NNQH7 | answered. A first run with SPY shares was rejected |
| `partial` | PYPL call | three partial fills, after two runs that got none |
| `modify` | SPY call | the control of `partial`'s last step |
| `expire` | | **not run** |

### What IB answered

**Options**

- A market sell with two price conditions is taken as the child of a buy, with no error and no margin warning. Held `PreSubmitted` (`child`) until the buy fills.
- IB reads the conjunction of the **first** condition: `o` there is "or", `a` there is "and", whatever the second says. The conditions come back in the order sent.
- The conditional `MKT` `DAY` buy waited, bought at the touch, and its child then fired at the stop and at the target, call and put. A child whose condition is already met when the buy fills sells at once.
- In one run the underlying touched the target at 10:05:01 ET and the sale filled at 10:05:11.
- Conditions, `orderRef`, `tif` and parent came back after reconnecting, and after a change of quantity and of a price of both orders. A stop moved to a price already met fired in about 3 s.
- Cancelling the buy cancelled the child, confirmed by asking IB again.

**Shares and futures**

- A `DAY` `LMT` and `STP` entry with a `GTC` stop and target: taken, resting, cancelled with their legs, and filled with the legs left active. Both ways, for AAPL and NNQH7.
- A future's `STP`, the entry included, goes with `outsideRth` (as `protective.send` marks it).
- An `STP` can be given back with an `lmtPrice` that isn't its price (`aux 361.24`, `lmt 361.27`): read `auxPrice`.

**Partly filled, then cancelled (options only)**

- The child **stays, for what was bought**: seen three times (1 of 16, 3 of 95, 3 of 95). It keeps the cancelled entry as its `parentId`.
- Its stop moved to a price already met: one run **did not fire in 20 s**, the next fired in about 10 s. The first isn't explained. The sell sent on its own in its place was never needed, so it hasn't been tried.

**Account**

- This PAPER account can't buy SPY shares (error 201, no KID under MiFID). SPY options and single stocks are fine.
- IB lists Flex options (`2SPY`) under `SMART` too, and rejects their orders: the option chain is the one whose trading class is the ticker's.

### Not tested

- A partly filled entry of **shares or a future**, and its legs.
- A restart of TWS: "after a restart" was the script reconnecting, as the app's restart would.
- Anything in LIVE.

### Still to do

1. Run `expire` around 15:00 ET (it waits until 17:15 ET), from `backend/`:

       caffeinate -i uv run python ../.scratch/75-entrar-desde-un-dibujo/probe_ib_entry_orders.py expire --symbol PYPL

2. Write the answer to "do options carry a target?" in the spec and ADR 0036. So far it is **yes**, so ticket 04 isn't `wontfix`.

2026-12-28: every phase but `expire` has run (`../results/`). Options do carry a target: a sell with two conditions joined by "or" was taken as the child of a buy and fired at the stop and at the target; the first condition's conjunction is the one IB reads. A conditional `DAY` buy with a GTC child waits and buys at the touch. Conditions come back after a reconnection, a changed price and a changed quantity. Cancelling an entry takes its children; a partly filled one that is cancelled keeps its child for what was bought, which fired when its condition was moved to a met price (one run out of two didn't fire within its wait). Shares (AAPL) and a future take `DAY` `LMT` and `STP` entries with GTC legs. Still open: what IB says when an entry expires.
