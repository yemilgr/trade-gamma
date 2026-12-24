# 06: Open a future on the chart

**What to build:** with **Open futures from** set to `Chart`, Ctrl+L and Ctrl+S on an index future start a pending Open on its chart, as spec 67 does for shares: the entry follows the price, the stop and the take profit are dragged, and Transmit sends it. Spec: [../spec.md](../spec.md), "En el gráfico"; ADR [0027](../../../docs/adr/0027-an-open-of-shares-can-be-sent-from-the-chart.md).

**Blocked by:** 04, 05

**Answer:** the pending Open takes its month and tick from the chart's report (`ChartShown.future`), and sends that month, which the backend refuses after a roll; Transmit waits until the chart says it. The Open dialog sends the month of the preview it shows. Not tried in the browser nor against IB.

**Status:** done

- [x] `fut_order_ticket` in the Futures tab, apart from the shares'
- [x] The pending Open uses the preview's tick, multiplier, margin and commission; its labels are in points and dollars
- [x] With no stop in the settings it's born with one at the distance remembered for futures, which can be dragged but not removed
- [x] The quantity is worked out again while a leg is dragged, with both caps, and Transmit waits for the backend's preview
- [x] It's dropped, with nothing sent, when the chart's future rolls, besides what drops one of shares
- [x] vitest of the pending Open's model
