# 33 · Marcas de ejecución en el gráfico

Status: done

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Marca de ejecución**, **Gráfico de contrato**, **Sesión**, **Capas**). ADR: [0008](../../docs/adr/0008-fill-marks-are-recorded-for-the-session.md), que matiza el [0003](../../docs/adr/0003-account-is-read-only-and-not-recorded.md) en lo de no grabar. Todo el texto de la UI en inglés (ADR 0001).

## Problem Statement

En el gráfico no veo dónde entré ni dónde salí de una operación, como sí hace Interactive Brokers. Para el precio de entrada de una opción solo tengo el label `Avg entry` en el eje.

## Solution

Cada ejecución de una orden de la cuenta se dibuja como un triángulo en el gráfico del contrato ejecutado: ▲ verde si fue una compra, ▼ rojo si fue una venta, con las acciones o contratos al lado (`+100`, `-50`). Una Apertura larga y su Cierre dan ▲ y ▼; una corta, ▼ y ▲. Duran la sesión completa y se descartan en la siguiente. Como las marcas dicen dónde se entró, el label `Avg entry` del eje de precios desaparece (la línea discontinua y su precio en la leyenda se quedan).

## Decisions

- Cuentan todas las ejecuciones de la cuenta (esta app, TWS a mano, patas de un Bracket).
- Una marca por orden y contrato: las ejecuciones de una orden se suman (acciones, precio medio ponderado, hora de la primera). Una ejecución posterior de la misma orden hace crecer la marca.
- Va en la vela que contiene la hora (la anterior más cercana del mismo día si esa no existe, p. ej. una opción que no operó en ese minuto), al precio de la ejecución. Varias marcas del mismo lado en una vela se apilan.
- Gráficos de acciones/ETF: marcas de ese ticker (no opciones). Gráfico de contrato: las de su `conId`. Sesiones pasadas: ninguna.
- Capa "Trades" en el menú Indicators, activada por defecto, por gráfico, en el grupo de sincronización `indicators`.
- Backend: `Fills` graba cada ejecución del día en la tabla `fill` (clave `execId`; descarta las de sesiones anteriores) y envía `fill_mark` con la marca de la orden como queda. `GET /api/fill-marks` devuelve las de hoy. Al conectar, el `reqExecutions` de la cuenta rellena las del día sin popups.

## Out of Scope

- Tooltip al pasar el ratón con precio y hora (el precio es la posición, la cantidad el texto).
- Marcas en sesiones pasadas o un historial de ejecuciones.
- Marcar las opciones sobre el gráfico del subyacente.

## Testing

Backend (HTTP contra el `ib_async.IB` falso): `test_fills.py` (marca, suma de piezas, replay, otra cuenta, otra sesión). Frontend (vitest): `fillMarks.test.ts` (selección, vela, apilado, texto), `chart/fillMarksPrimitive.test.ts` (triángulo), `chart/levels.test.ts` (`hasAxisLabel`), `layout.test.ts` (capa y sincronización). El dibujo se comprueba a mano en PAPER.
