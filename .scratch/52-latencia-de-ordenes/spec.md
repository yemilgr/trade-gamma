# 52 · Latencia de las órdenes

Status: implemented, closed by the user (2026-12-15); ticket 07 not built (wontfix)

Las órdenes de la app tardan más que las de otra terminal del usuario que usa la misma librería (`ib_async`) contra el mismo TWS. La diferencia no está en la librería sino en lo que la app hace antes y alrededor de cada orden. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Apertura**, **Bracket**, **Cierre**, **Presupuesto**). ADR: [0006](../../docs/adr/0006-trading-from-the-app.md) (las órdenes salen por el backend, que aplica los límites). Sin ADR nuevo salvo que el ticket 02 cambie cómo se conecta el cliente (entonces, uno corto). Todo el texto de la UI en inglés (ADR 0001).

## Problem Statement

Del clic en Open / Close a ver la orden en pantalla pasan más segundos que en la otra terminal. El análisis del código encontró estas causas, de mayor a menor impacto probable:

1. **Cola de `ib_async`.** El cliente envía como máximo 45 mensajes por segundo, en orden de llegada y sin prioridades. El ciclo del GEX (`chain.py`: `reqMktData` + `cancelMktData` por contrato, ~100 mensajes por lote de 50) llena esa cola durante ~2 s por lote, y los `placeOrder` / `cancelOrder` esperan detrás.
2. **Snapshot en cada Apertura de acciones.** `Orders._entry` usa `reqTickersAsync` (snapshot de IB: hasta ~11 s fuera de horario) aunque el gráfico ya tenga la línea Level 1 abierta, y tanto la vista previa como el envío lo piden.
3. **Respuestas HTTP que esperan a IB sin necesidad.** Protect, BE Stop, BE Trail, Bracket, Cancel y cambio de precio hacen `await account.refresh_orders()` (dos viajes a IB, con el candado del sondeo) antes de responder.
4. **La página se entera tarde de las órdenes propias.** `AccountStream` no escucha `orderStatusEvent`, `openOrderEvent` ni `execDetailsEvent`: la lista de órdenes y las líneas del gráfico se actualizan con el sondeo de 5 s y el límite de envío de 1 s.
5. **Close en serie.** `reqAllOpenOrders`, cancelar las patas, sondear cada 100 ms hasta que IB confirma, y recién entonces la orden a mercado; Close Half duerme además 0,7 s fijos.
6. **Cotizaciones de opciones.** Abren líneas por candidato (que también pasan por la cola) y esperan hasta 3 s; al confirmar vuelven a cotizar el contrato elegido.

Descartado: SQLite (todo va por `asyncio.to_thread`), la resolución de contratos (en caché), la conexión (`StartupFetchNONE`) y el frontend (solo los 250 ms de espera de la vista previa).

## Solution

Medir primero (ticket 01) para poder comparar antes y después, y luego quitar cada causa por separado, de modo que cada ticket se pueda dejar o revertir solo. Ninguno cambia las reglas de riesgo del ADR 0006: lo que se acorta es la espera, no las comprobaciones.

## User Stories

1. As a trader, I want an order I send to reach IB without waiting behind the GEX's market data requests, so that Open and Close are as quick as in a bare terminal.
2. As a trader, I want the GEX refresh to leave room in the request budget, so that an order sent mid-cycle still goes out at once.
3. As a trader, I want an Open of shares priced from the line the chart already streams, so that it doesn't wait for a snapshot.
4. As a trader, I want an Open of shares to fall back to the snapshot when there's no fresh line, so that it never goes out without a price.
5. As a trader, I want the stop, break-even, bracket, cancel and price-change dialogs to close when IB confirms the order, not after the account's orders are asked for again.
6. As a trader, I want my own orders to appear in the orders list and on the chart as IB reports them, not up to six seconds later.
7. As a trader, I want orders placed in other applications to keep appearing through the 5 s poll, as today.
8. As a trader, I want Close and Close Half to send the market order as soon as the legs are confirmed cancelled, without fixed sleeps or 100 ms polling.
9. As a trader, I want every check that guards a Close (orders placed outside the app, a Close already in flight, the holding as confirmed) kept as it is.
10. As a trader, I want the backend log to say where an order's time went (request received, queued, sent, acknowledged), so that I can tell what is slow.
11. As a trader, I want an automatic option choice to ask IB for fewer lines and wait less for them, without changing which contract is chosen.

## Implementation Decisions

- Tickets 02–07 are independent of each other except where `Blocked by` says; all but 01 and 08 can be done in any order after 01.
- The request budget is IB's (50 messages/s); no ticket exceeds it. Priority only reorders what is queued.
- Order messages are `placeOrder` and `cancelOrder`; everything else keeps first-come order.
- The snapshot stays as the fallback wherever a streamed price isn't fresh, reusing `SPOT_FRESH_SECONDS` and the market-hours rule of `Orders._streamed_price`.
- Rules, refusals and logs of specs 25, 35, 37, 45 and 51 are unchanged.

## Out of Scope

- Leaving the app's shared `IB` connection, or a second connection for orders.
- Changing the GEX's cycle, window or batch contents beyond the pacing of ticket 02.
- Changing what the frontend shows or says.

## Tickets

[issues/](issues/): 01 timing log · 02 orders ahead of the queue · 03 shares' entry from the streamed line · 04 respond before refreshing orders · 05 own orders at once · 06 faster Close · 07 fewer option lines to wait for · 08 PAPER check.
