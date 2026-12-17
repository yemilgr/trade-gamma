# 02: Buy Call / Buy Put with an Underlying stop

**What to build:** the Buy Call / Buy Put dialog has an **Underlying stop** field. Confirmed, the Bracket's stop is a GTC market sell of the option with an IB condition on the underlying's price (below for a call, above for a put), in place of the `Stop loss %` one. The preview shows the stop, how far the underlying is, the estimated loss at the stop and the whole premium. The quantity is still the Budget's, or the one typed. The orders list reads `Stop · TSLA ≤ 396.00`. Until ticket 05, the actions that would add or replace a stop on that holding are refused, so it never has two. Spec: [../spec.md](../spec.md), user stories 1, 3–10, 14, 15, 22–25, 27, 28, 30, 31, 38, 42, 43, 45.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The Open takes `underlying_stop`, in the preview and when placed; refused for shares, as `stop_price` is for options
- [ ] It must be > 0 and goes on the cent before its side is checked; at or past the underlying's price for the side, it's refused naming both prices. With no price of the underlying, refused
- [ ] The order: a market sell, GTC, hanging from the entry beside the take profit, with one price condition on the underlying (an index's on the index, at its exchange), only evaluated in regular hours, and the app's own mark in its reference
- [ ] With an Underlying stop the `Stop loss %` leg isn't sent; with the field blank the legs are exactly as today
- [ ] An order with the mark and no condition is never sent
- [ ] Loss per contract = min(|delta| × distance, entry) × 100, to the cent; the preview answers `underlying_stop`, `spot`, `loss_per_contract` and `loss_at_stop`
- [ ] Each order of the account says its underlying stop (`{price, above}`, else null), known by the mark: also after a restart or a reconnection, and not for a conditional order placed in TWS
- [ ] Dialog: the field under Quantity (placeholder `optional`, not in the automatic mode), read as the shares' Stop price is, with the same delay and late answers dropped; the lines `TSLA ≤ $396.00 · $2.00 away`, `≈ $400.00` at the stop and the max loss
- [ ] The dialog works them out again from the live premium, underlying and delta, and blocks Confirm with the reason if the underlying crosses the stop
- [ ] The orders list names it `Stop · TSLA ≤ 396.00` (`≥` for a put)
- [ ] Close cancels it, Close Half shrinks it and its quantity can be changed, the condition kept
- [ ] BE Stop, BE Trail, a protective order and a Bracket on a holding with an Underlying stop are refused with a reason that names it, nothing sent or cancelled
- [ ] pytest (calls and puts, an index, each refusal, the orders that reach the fake IB) and vitest (the Open's model, the orders list)
- [ ] Docs: `docs/ARCHITECTURE.md`, `CLAUDE.md` (trading summary)
