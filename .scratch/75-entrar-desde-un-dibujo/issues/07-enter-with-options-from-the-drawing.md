# 07: Enter with options from the drawing

**What to build:** the options button: calls from a long, puts from a short, previewed on the chart. Spec: [../spec.md](../spec.md).

**Blocked by:** 03, 04, 06

**Status:** ready-for-agent

- [ ] `Enter with calls` / `Enter with puts` on stocks, ETFs and indices; none on futures
- [ ] The bar shows the contract, the quantity and, with `≈`, the premium, the delta and the loss at the stop, all at the entry
- [ ] With the manual contract selection it opens the Open dialog with the drawing's prices
- [ ] It says whether the target is sent
- [ ] vitest of the model
