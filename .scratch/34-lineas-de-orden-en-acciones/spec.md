# 34 · Líneas de orden en el gráfico de ticker (acciones)

Status: ready-for-agent

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Línea de orden**, **Bracket**, **Marca de ejecución**, **Capas**). ADR: [0007](../../docs/adr/0007-modify-order-prices-from-the-chart.md) (sin ADR nuevo). Extiende el [spec 32](../32-lineas-de-orden/spec.md), que dejó fuera los gráficos de ticker. Todo el texto de la UI en inglés (ADR 0001).

## Problem Statement

Las líneas de orden (TP, SL, límites, stops) y su arrastre solo existen en el gráfico de contrato de opciones. Para ver o mover una orden de acciones sobre el gráfico de su ticker tengo que ir a TWS.

## Solution

El gráfico de ticker dibuja cada orden viva con precio sobre acciones de ese símbolo como una Línea de orden, con el mismo comportamiento que en opciones: etiqueta con rol, precio y cantidad; arrastre para cambiar el precio; envío al soltar (confirmación en LIVE).

Las marcas de ejecución de acciones ya existen (spec 33, capa "Trades"): no cambian.

## Decisions

- Solo órdenes `sec_type` STK del símbolo del ticker. Las de opciones no salen en el gráfico del subyacente.
- Tick fijo de 0.01, precio mínimo 0.01 (el backend ya usa 0.01 si `secType != OPT`).
- Mismas reglas que en opciones: roles TP/SL de un Bracket por `parent_id`; `LMT`/`STP` que cierra la posición es TP/SL con el `avg_price` de la posición de acciones como referencia; una orden que no protege nada es libre sobre 0.01; bloqueo por otra aplicación y por cuenta `stale`.
- Etiqueta `TP 150.20 · 100` (cantidad en acciones; restante si hay llenado parcial). Confirmación LIVE: `Move the take profit on SPY from 150.20 to 150.50?`. En PAPER se envía al soltar.
- Sin líneas en sesiones pasadas. Sin capa nueva en el menú Indicators.
- Se atienden antes que los dibujos y solo con la herramienta cursor; el autoescalado ignora sus precios (como en el de contrato).
- Sin cambios de backend previstos; se verifica con tests que `PUT /api/orders/{id}/price` cubre STK.

## Testing

Backend (HTTP contra el `ib_async.IB` falso): precio de una orden STK aceptado con tick 0.01, lado equivocado rechazado (`test_order_price.py`). Frontend (vitest): `orderLines.test.ts` (selección por símbolo STK, sin opciones, tick, rango, etiqueta, confirmación sin contrato). El arrastre se comprueba a mano en PAPER.

## Out of Scope

- Acciones bajo $1 con tick de 0.0001.
- Cambios a las marcas de ejecución.
- Cantidad, lado o tipo por arrastre; crear o cancelar desde el gráfico.
