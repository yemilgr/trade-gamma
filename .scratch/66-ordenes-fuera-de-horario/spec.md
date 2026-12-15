# 66 · Órdenes de acciones fuera del horario regular

Status: implemented; the PAPER check (ticket 01) is pending

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Apertura larga / corta**, **Cierre**, **Bracket**, **Riesgo**, **Fuera de horario**). ADR: [0026](../../docs/adr/0026-shares-trade-outside-regular-hours.md). Los textos de la UI, en inglés (ADR 0001).

## Problema

Una Apertura larga o corta enviada en el premarket no se ejecuta: la orden sale sin `outsideRth` y espera a las 9:30 ET. Con la marca sola no basta, porque fuera del horario regular IB solo trabaja `LMT` y `STP LMT` en acciones: el stop loss (`STP`) no protegería y el Cierre (`MKT`) dejaría la tenencia abierta y sin Bracket.

## Solución

En el premarket y el after-hours, solo para acciones y ETFs:

| Orden | En horario regular | Fuera de horario |
| --- | --- | --- |
| Entrada | `LMT` o `MKT`, según el ajuste | `LMT` al ask (larga) o al bid (corta) |
| Stop loss | `STP` | `STP LMT`, con el límite a un margen del disparo |
| Take profit | `LMT` | `LMT` |
| Cierre y parciales | `MKT` | `LMT` a un margen del bid (venta) o del ask (compra) |
| Stop del gráfico, BE Stop, Bracket sobre una tenencia | `STP` | `STP LMT`; un `STP` que no trabaja se sustituye |
| Trailing stop, BE Trail | `TRAIL` | `TRAIL`, que espera al horario regular (se avisa) |

Todas las `LMT` y `STP LMT` de la columna derecha llevan `outsideRth`. El margen es el ajuste `Pre/post-market limit offset %` (`ORDER_OUTSIDE_RTH_OFFSET_PERCENT`, 0.5; de 0.05 a 10).

## Reglas

- La sesión sale de las horas de SPY que da IB (festivos y medias sesiones incluidos); si no responde en 3 s, de las horas fijas.
- Fuera de horario, el precio de la línea abierta vale si llegó hace 30 s o menos; si no, se pide una instantánea.
- El Cierre toma su precio antes de cancelar nada: sin precio, se rechaza y el Bracket sigue.
- Un Cierre que no se ejecuta en 3 s queda en el mercado y la página lo avisa. Otro Cierre lo sustituye, y mientras está no se ponen órdenes de protección.
- Mover un `STP LMT` mueve su límite con él, a la misma distancia.
- El 15 de diciembre de 2026 IB lista la negociación de SPY de 21:00 a 20:00 ET del día siguiente. Desde las 21:00 la app lo trata como premarket; si IB ejecuta algo antes de las 4:00 está sin comprobar.
- Una sesión regular de más de 8 horas en la lista de IB no es una: se recorta a 9:30–16:00 ET (`contracts._regular`).
- Con el mercado cerrado (entre el fin del after-hours y la siguiente negociación que lista IB, fines de semana y festivos) las órdenes salen como siempre y esperan a la apertura; el diálogo de Apertura lo dice.

## Fuera de alcance

- El destino nocturno de IB (`OVERNIGHT`).
- Un trailing stop que trabaje fuera de horario.
- Volver el `STP LMT` a `STP` a las 9:30.
- Las opciones.
