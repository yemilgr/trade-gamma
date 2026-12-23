# 05: The holding on the future's chart

**What to build:** `MNQ1!`'s chart shows what is held of the month it follows, as a stock's does: the entry, the order lines, the fill marks and the pending Bracket. From it the user drags orders, changes quantities and places a stop, a take profit, a trailing stop or a Bracket. Labels are in points and dollars. Another month's holding isn't drawn there. Spec: [../spec.md](../spec.md), "En el gráfico".

**Blocked by:** 02

**Answer:** the account's `FUT` rows say `followed`, and `onTickerChart` (account.ts) is the one test. The trailing stop on a future's chart is IB's `TRAIL`, as the app doesn't trail futures itself (spec 74). Not tried in the browser nor against IB.

**Status:** done

- [x] The entry, the order lines and the holding a shortcut protects are found by the conId of the month the chart follows
- [x] With holdings in two months, only the followed one is drawn and protected; with only the old one, the chart draws nothing and the shortcuts say there's no holding here
- [x] Fill marks of every month of the product show, on the candles of when each was the front
- [x] Dragging and placing snap to the product's tick, and the results count the multiplier, in the bar, the lines and the pending Bracket
- [x] The Bracket button of a futures holding, disabled since ticket 02 (`bracketDisabled`), is offered; the order lines' model takes its tick from `tick.ts`
- [x] Labels read `SL 24,960.00 · −40.00 pts · −$80`, with the tick's decimals
- [x] The distances the Bracket remembers are kept apart for futures, to two decimals of a percent, starting at 0.15 and 0.30; the ones already kept for shares and options aren't touched
- [x] vitest of the pure models; the shares' and options' suites pass untouched
