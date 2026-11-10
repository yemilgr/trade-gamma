# 02: Model and order bar on the chart

**What to build:** `src/protectiveOrders.ts` with the pure logic (side rule against the market, snap to the tick, trail distance, the pill's text), and the **order bar** in `src/chart/GexChart.tsx` / a primitive beside `orderLinesPrimitive.ts`: a horizontal line with a pill that follows the cursor, red on the wrong side, placed by a click, cancelled by Escape. It only arms where order lines are drawn (`linesDrawn`) and with a holding to protect. The click calls an `onProtect(kind, price)` callback; sending is ticket 03.

**Blocked by:** none (the callback is wired in 03). Which action a click means (move, replace, create) is left to the backend's preview, shown in the LIVE dialog, not duplicated here.

**Status:** done

- [x] The side rule, tick snapping and trail distance are covered by vitest, for long and short
- [x] The bar follows the cursor, snapped to the tick, with the pill text of each kind
- [x] Red and inert on the wrong side of the market
- [x] One click on a valid price calls `onProtect` once and disarms; Escape disarms without calling
- [x] It doesn't fight the order-line drag, the drawing tools or Alt+click
- [x] Not armable on other charts, past sessions, or without a holding
