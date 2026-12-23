# 03: Open an index future with a typed quantity

**What to build:** on `MNQ1!`'s chart, Ctrl+L and Ctrl+S open the dialog, and a typed quantity with a stop sends the Open with its Bracket to the front month. Settings gains the **Futures** tab with its order type, stop loss and take profits. This is the whole path end to end, without the automatic quantity (ticket 04). Spec: [../spec.md](../spec.md), "Qué se opera", "Reglas de una Apertura", "Órdenes", "Ajustes" and "Vista previa y página"; ADR [0032](../../../docs/adr/0032-index-futures-are-traded-in-the-front-month.md).

**Blocked by:** 02

**Answer:** `futures.INDEX_FUTURES` and `Orders._plan_future`. An Open opens from the dialog only until ticket 06. Not tried in the browser nor against IB.

**Status:** done

- [x] The four indices in their three sizes (ES, MES, NES; NQ, MNQ, NNQ; RTY, M2K, N2K; YM, MYM, NDOW) are tradable, by one list on each side of the app; the launcher finds the nanos and their charts open; any other future is refused saying it's charted only, and a Buy Call / Buy Put on any future is refused
- [x] The order goes to the front `FUT`, never to a `CONTFUT`; its legs are on the product's tick, GTC and with `outsideRth` (not a market entry), and the entry carries the Open's mark
- [x] The rules in the spec's order: Daily Loss Limit, opposite holding of the same product in any month, typed values, market open, entry price, stop and its side
- [x] NQ against MNQ, MNQ against NNQ, and the stock ES against ES1!, aren't opposite; adding the same way is allowed
- [x] Without a stop, typed or from the settings, it's refused, with a typed quantity too
- [x] Closed (17:00 to 18:00, weekend, IB's holidays) it's refused saying when it opens; at 20:00 ET it's sent with the order type set and an `STP` stop
- [x] The entry price only comes from a recent tick or a snapshot; with no quote, IB's reason is shown
- [x] Settings, Trading, Futures: `fut_order_type`, `fut_sl_percent`, `fut_tp_percent` and `fut_tp_r`, with their environment values, inheriting nothing from Shares; in `.env.example`
- [x] The dialog: title with the month, notional, points and dollars per contract, loss at the stop with the multiplier, all worked out again from the live quote with the preview's tick and multiplier
- [x] A blank quantity is refused asking for one, until ticket 04
- [x] pytest and vitest; the shares' and options' suites pass untouched
