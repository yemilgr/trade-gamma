# 07: Enter with options from the drawing

**What to build:** the options button: calls from a long, puts from a short, previewed on the chart. Spec: [../spec.md](../spec.md).

**Blocked by:** 03, 04, 06

**Status:** done

- [x] `Enter with calls` / `Enter with puts` on stocks, ETFs and indices; none on futures
- [x] The bar shows the contract, the quantity and, with `≈`, the premium, the delta and the loss at the stop, all at the entry
- [x] With the manual contract selection it opens the Open dialog with the drawing's prices
- [x] It says whether the target is sent
- [x] vitest of the model

## Comments

- Tried in the browser over the tests' fake IB: the two buttons, the calls' preview and Transmit. The manual selection's dialog, puts, an index and LIVE weren't tried there.
