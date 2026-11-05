# 03 · Intervalo sincronizado

Status: ready-for-agent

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
