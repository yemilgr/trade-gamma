# 03: Apply the filter in `_plan_option` and `chain()`

**What to build:** `_plan_option` asks for the `IvContext` after `_candidates` and before `rank`, and raises `Refused("SPY IV rank 82% > 70%: options are expensive; order not sent")` (or the IV / HV one). Not applied when the request names a `con_id`: there it only warns. `chain()` adds `iv_rank`, `iv_hv_ratio` and `iv_reject` to its answer. Runs after the Daily Loss Limit and the Budget, which it never replaces. An unavailable measure that is active leaves the order going, with the notice `IV rank unavailable` in the preview.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] Auto selection refused over a cap, with the reason naming the measure
- [ ] Named contract (`con_id`) never refused by it, only warned
- [ ] No data: order goes, preview says the measure is unavailable
- [ ] `chain()` reports the measures and the reject reason
- [ ] pytest with the fake IB
