# 32 · Precio y líneas de orden en el gráfico de contrato

Status: ready-for-agent

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Gráfico de contrato**, **Línea de orden**, **Bracket**, **Capas**). ADR: [0007](../../docs/adr/0007-modify-order-prices-from-the-chart.md), que enmienda 0006 y el spec 25 en lo de modificar órdenes. Sigue al [spec 31](../31-grafico-de-contrato/spec.md). Todo el texto de la UI en inglés (ADR 0001).

## Problem Statement

En el gráfico de contrato no veo dónde está el precio actual del contrato como en los gráficos de ticker, ni dónde tengo mis órdenes de take profit y stop loss sobre él. Para ver o mover un TP/SL tengo que ir a TWS.

## Solution

El gráfico de contrato dibuja el último precio con la misma línea y etiqueta de eje que el del ticker. Dibuja también cada orden viva con precio sobre ese contrato como una **Línea de orden**, y puedo arrastrarla con el ratón para cambiar su precio; el cambio se envía a IB al soltar (con confirmación en LIVE).

## User Stories

1. As a trader, I want the contract's last price drawn as a line with an axis label in the same style as a ticker chart's, so that I see where price is at a glance.
2. As a trader, I want that label to follow the contract's live price, so that it stays current.
3. As a trader, I want every live order with a price on the contract drawn as a horizontal line, so that I see my take profit and stop loss on the chart.
4. As a trader, I want each line labelled with its role and price and quantity (e.g. `TP 4.20 · 2`, `SL 2.10 · 2`), so that I know what it is.
5. As a trader, I want a plain limit or stop order drawn too (labelled `LMT` / `STP`), so that entries and other orders show.
6. As a trader, I want market orders not drawn, so that there is no price to show.
7. As a trader, I want a partly filled order to show the remaining quantity, so that the label is true.
8. As a trader, I want a line to disappear when its order fills or is cancelled, so that the chart never shows dead orders.
9. As a trader, I want orders at the same price stacked and the top one grabbed, so that overlapping orders stay usable.
10. As a trader, I want to drag a line with the mouse from its label or the line itself, with a `ns-resize` cursor, so that I can adjust it naturally.
11. As a trader, I want a click without dragging to do nothing, so that I never move an order by accident.
12. As a trader, I want to see the line and its new price move while dragging, so that I know where it will land.
13. As a trader, I want Esc to cancel a drag, so that I can back out.
14. As a trader, I want the price snapped to the option's tick, so that IB accepts it.
15. As a trader, I want a take profit to stay on the profit side and a stop loss on the loss side, so that I can't invert them by mistake.
16. As a trader, I want a drop outside the allowed side rejected with a notice, so that nothing wrong is sent.
17. As a trader in PAPER, I want the change sent on release, so that adjusting is quick.
18. As a trader in LIVE, I want a small confirmation with the old and new price before it is sent, so that a slip doesn't move real money.
19. As a trader, I want the line to return to its place with an English notice naming IB's reason if the change is rejected, so that the chart stays true.
20. As a trader, I want only the price changed, never the quantity or type, so that a drag can't resize a position.
21. As a trader, I want orders of other applications that this connection can't modify drawn with a lock and a tooltip saying why, so that I see them without being able to break them.
22. As a trader, I want the lock rule to match the cancel rule (own orders, or all as the master client), so that behaviour is consistent.
23. As a trader, I want a Bracket's other leg left untouched when I move one, so that the rest of the Bracket keeps working.
24. As a trader, I want lines in the order's role colours (profit side vs loss side), readable in every theme, so that I tell them apart.
25. As a trader, I want order lines only on contract charts, with ticker charts unchanged, so that nothing else moves.
26. As a trader, I want times and numbers formatted as everywhere else (`en-US`, ET 24 h), so that it is consistent.

## Implementation Decisions

- **Price line.** The contract chart draws the contract's last price like the ticker chart's spot line and label; the price comes from the contract's live price (spec 31) and the last candle's close until it arrives.
- **Order lines model (frontend, pure).** From the account's live orders, select those whose instrument is the shown contract (`conId`) and that have a price (limit or stop); role from the order (take profit / stop loss legs of a Bracket by parent link and side, else the order type); label text; remaining quantity; whether this connection can modify it; stacking at equal prices; snap to tick; allowed range per role from the position's side; the drag result (new price or rejected with a reason).
- **Rendering and mouse.** A chart primitive draws the lines and labels (theme-aware); the chart layer handles pointer down/move/up on a line or label, a small movement threshold before a drag starts, `ns-resize`, Esc to cancel. Drops go through the model; LIVE shows a confirmation with old and new price.
- **Backend: modify an order's price.** A new endpoint takes the order and the new price, validates (tick, role side, order modifiable by this connection, price present), resends the same order with only the price changed through the existing order path, and returns once IB has taken it. Rejections are 409 with the reason in English; no-answer from IB goes through the usual 30 s guard. Never changes quantity, side, type or the other legs of a Bracket.
- **Modifiable rule.** Same as cancelling (spec 25): own orders, or all as the master client; the account message tells the frontend which orders are modifiable, or the frontend derives it from data it already has.
- **Live status.** The lines follow the account's orders stream; no new stream.
- **Docs.** ADR 0007 is written. `GLOSSARY.md` has **Línea de orden**. `docs/ARCHITECTURE.md` updated for each touched module.

## Testing Decisions

A good test checks external behavior only. Two seams (as spec 31); no component tests; the mouse drag itself is checked by hand in PAPER.

1. **Backend, HTTP against the fake `ib_async.IB`** (prior art: `test_orders.py`, `test_orders_options.py`, `test_closing.py`, `test_rejections.py`). Cases: price accepted and the same order resent with only the price changed; wrong side for TP/SL rejected; not on tick snapped or rejected as decided; an order this connection can't modify rejected; an unknown/dead order rejected; IB never answers ends via `answers.answered`; quantity/type untouched; the other Bracket leg untouched.
2. **Frontend, vitest on the pure models** (prior art: `account.test.ts`, `contractChart.test.ts`, `openOrder.test.ts`). Cases: which orders become lines (conId, priced, MKT excluded); labels and remaining quantity; locked vs modifiable; stacking; snap to tick; allowed range per role; a drag result; lines vanish when an order leaves the stream.

## Out of Scope

- Order lines on ticker charts (share orders).
- Changing quantity, side, type or time in force by dragging.
- Creating orders by clicking on the chart.
- Cancelling from the chart.
- Any change to the Orders tab.

## Further Notes

- How IB treats a price change of a Bracket leg, and which orders the connection may modify, are guesses until checked against TWS in PAPER, like the other IB behaviors in CLAUDE.md.
