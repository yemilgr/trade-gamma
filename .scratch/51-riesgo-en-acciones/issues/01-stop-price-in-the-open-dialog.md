# 01: Stop price in the Open dialog, as the stop loss leg

**What to build:** the Open Long / Open Short dialog gets an optional **Stop price** field under Quantity (placeholder `optional`). The typed stop, on the instrument's tick, becomes the Bracket's stop loss, overriding `Stop loss %`, with a typed or a blank quantity. A blank Stop price behaves as today. The preview refreshes a moment after a keystroke in the field, like the quantity's, and shows `Loss at stop $…` whenever the Open has a stop (typed or from `Stop loss %`), recalculated from the live quote like the legs; a typed stop doesn't move with the quote. Sizing is unchanged (Budget or typed quantity). Spec: [../spec.md](../spec.md), user stories 1–4, 13–15, 21, 31, 32.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] The Open request takes an optional finite `stop_price`; preview and place both accept it
- [x] Rules order: index → Daily Loss Limit → opposite holding → quantity > 0 → stop > 0 → entry → resolved stop and its side
- [x] The typed stop is rounded to the instrument's tick before the side check; a stop at or past the entry (long ≥, short ≤) is refused with a reason naming the stop, the entry and the side, and nothing is sent
- [x] A stop ≤ 0 is refused; a `stop_price` on an option Open is refused
- [x] The typed stop is the SL leg placed on IB, with a typed and with a blank quantity, overriding `Stop loss %`; the take profit still comes from `Take profit %`
- [x] The preview answers `stop_price` (the typed one on the tick, or null) and `loss_at_stop` (quantity × distance, null without a stop)
- [x] Dialog: the field, parsed like the quantity (blank = none; not a number or ≤ 0 = invalid, no preview, Confirm disabled); a late preview for another stop isn't shown; the typed stop is shown without a percent
- [x] Live recalculation in the dialog's model: a typed stop stays fixed, the loss at the stop follows the live entry, and a stop that lands on the wrong side of the live entry disables Confirm with a reason
- [x] Option Opens and Ctrl+Shift+L / S without a stop behave as today
- [x] pytest (Open endpoints against `FakeIB`, new `test_risk_sizing.py`; `test_orders.py` and `test_orders_options.py` green unchanged) and vitest (`openOrder.test.ts`)
- [x] `docs/ARCHITECTURE.md`: the Open's rules and the dialog's stop

## Comments

- 2026-12-15: done with tickets 02 and 03 in one change. `test_orders.py` is not unchanged: its exact-answer preview test lists the new fields.
