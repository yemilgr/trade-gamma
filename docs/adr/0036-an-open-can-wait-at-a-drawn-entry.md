# 36. An Open can wait at IB for the entry of a drawn position

Date: 2026-12-27 · Status: accepted, not implemented · Spec 75 · Amends 0027 in "the entry is the live price and isn't dragged" and "calls and puts keep the dialog", and 0028 in "no take profit goes beside it" (if IB takes it in PAPER)

## Context

Every Open enters at the live price. The user plans on the chart with a long or short position drawing (entry, stop, target) and wants to enter from it, with shares, an index future or options, when the price touches the drawn entry.

## Decision

- The Open **waits at IB**, not in the app. Shares and futures: a `LMT` or a `STP` at the entry, by the side the price is on. Options: a market buy of the contract with a price condition on the underlying.
- So an option's contract and quantity are **fixed when it is sent**, by the delta and the premium estimated at the entry line (delta and gamma), not by today's.
- An option's stop is the drawing's, as an Underlying stop. Its target goes in the **same order**, as a second condition joined by "or": one sell can't fill twice, so IB has nothing to hold back for margin. **Options carry a target**: PAPER took the order and fired it at the stop and at the target (2026-12-28). IB reads the "or" from the first condition's conjunction. The order with a target has its own `orderRef`, so one that comes back with a condition lost is never sent.
- The entry is `DAY`; what protects the holding stays GTC.
- The backend cancels a waiting entry when the price reaches the stop or the target first, and all of them when the Daily Loss Limit is reached. It never cancels one that has partly filled, whose stop could go with it.
- The drawing is only the template. Once sent, moving or deleting it changes no order; a drawing has one waiting entry at most.
- A waiting entry counts as the holding it would become in the rule that refuses opposite Opens (0006).
- A Close or Close Half of the same contract **leaves it**, with its legs, and says so: it is a plan of its own, not the holding's protection. One already partly filled is cancelled by a full Close, as its legs protect what is being sold.
- **A conditional buy is never sent, changed or sent again without its condition**: without it, it buys at once.

## Considered options

- **The backend watching the price and buying at the touch**: a contract, a size and a Daily Loss Limit of that moment, but no entry with the app closed, and some delay. Missing the entry was judged worse than a contract that is no longer the best.
- **A limit at the estimated premium for options**: bounds the price, but can stay unfilled, or fill later with the underlying on its way to the stop.
- **Orders tied to the drawing**: one thing to move, but a stray drag would change a live order, and a drawing would stop being only a plan.
- **Expiring at the drawing's right edge**: 20 candles by default, rarely a decision. **GTC**: a forgotten entry could fill days later.
- **The target as a second order**: tried in 0028, IB holds it back.

## Consequences

- With the app closed or disconnected nothing cancels an entry whose plan is spoiled, or over the Daily Loss Limit, until the session ends. The preview says so.
- The estimate leaves out time and implied volatility: the loss at the stop can be more than the Risk.
- A market buy of an option pays the spread there is at the touch; the spread filter only sees the one at sending.
- A `LMT` can be touched and not fill, and a `STP` can fill past the entry. A gap can fill an entry with the price already past its stop, which then sells at once.
- BE Stop and BE Trail replace an option's stop, and the target goes with it: the app says so first. A trail on the underlying moves only the stop's condition and keeps the target.
- **Checked in PAPER** (spec 75, ticket 01, 2026-12-28): two conditions joined by "or", a conditional `DAY` buy with a GTC child, that the conditions survive a changed price, a changed quantity and a reconnection, that cancelling an entry takes its children, and that a partly filled one cancelled keeps its child, which still works.
- **Checked in PAPER** (the same day): an entry that **expires** unfilled is `Cancelled` with error 202 and no reason, and its children go with it: a conditional option at 16:30 ET with its child, a future at 17:02 with its legs, shares without `outsideRth` at 16:00 and their legs only at 16:33, listed `PreSubmitted` until then.
- **Not checked**: a **partly filled** entry that expires, and an entry of shares with `outsideRth`.
