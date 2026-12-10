# Spec 39: Avg entry line on the stock chart

On a ticker chart, while the account holds shares of it (long or short), a dashed `Avg entry <price>` line (the same `entryLevel` as the contract chart, spec 31) marks the holding's average price. Only on the latest session (like the order lines); gone when the position is flat. Options already have it (spec 31).

Built: `heldEntry(contract, symbol, account)` in `orderLines.ts`, `entry` prop of `ChartView`, appended to the GEX levels.

## Later: only while held, and shaded towards the profit

The line is on the contract chart too only while the position is open, at its current average (it was the price kept with the chart, which stayed after closing). As in TWS, a soft gradient goes from it towards the profit side: up for a long, down for a short (`chart/entryZonePrimitive.ts`).
