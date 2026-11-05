# 03 · Intervalo sincronizado

Status: resolved

Spec: [../spec.md](../spec.md)

## Qué construir

Con **Interval** encendido, elegir un intervalo en el activo (el desplegable **candles** o el diálogo de dígitos, ambos por `applyInterval` del handle del activo) lo aplica también a los demás.

- Cada gráfico mostrado, por `applyInterval` de su `ChartViewHandle` en `chartRefs` (mismo ticker, velas pedidas de nuevo; el que ya lo tiene no pide nada).
- Cada gráfico oculto, solo su `ChartConfig`, por `syncChange`.
- Las cargas no propagan: `chartLoaded` sigue escribiendo por gráfico. Un gráfico que falla al cargar el intervalo vuelve al suyo anterior y no deshace a los demás.

## Criterios de aceptación

- [ ] Con **Interval** encendido, pasar el activo a 15m deja todos a 15m, desde el menú y desde el diálogo; apagado, solo el activo.
- [ ] El fallo de carga de un gráfico no cambia el intervalo de los demás.
- [ ] Los ocultos tienen el intervalo nuevo al volver a mostrarse.
- [ ] No hay un bucle de peticiones: un gráfico que ya tiene el intervalo no vuelve a pedir velas.
- [ ] Una prueba cubre el reparto a gráficos mostrados y ocultos, si queda lógica pura que probar.

Blocked by: 01

## Answer

`App.applyInterval` (menu and digit dialog) applies the interval to the active chart and, with Interval on, to every other shown chart through its handle's `applyInterval` (a chart that already has it asks nothing; one that fails to load keeps its own, and nothing writes the others' config). Hidden charts get it in their `ChartConfig` through `syncHiddenInterval` (`layout.ts`, tested in `layout.test.ts`). Loads don't propagate.
