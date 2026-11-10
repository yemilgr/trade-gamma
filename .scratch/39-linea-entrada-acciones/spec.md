# Spec 39: Avg entry line on the stock chart

On a ticker chart, while the account holds shares of it (long or short), a dashed `Avg entry <price>` line (the same `entryLevel` as the contract chart, spec 31) marks the holding's average price. Only on the latest session (like the order lines); gone when the position is flat. Options already have it (spec 31).

Built: `stockEntryPrice(symbol, account)` in `orderLines.ts`, `entryPrice` prop of `ChartView`, appended to the GEX levels.
