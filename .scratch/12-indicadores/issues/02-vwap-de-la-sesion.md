# 02 — VWAP de la sesión

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**VWAP**, **sesión**, **indicador**). Spec: [12 — Indicadores](../spec.md): "Cálculo" (VWAP y avisos) y "Frontend". Relacionado: `docs/SPEC.md` §8.1 y §8.2.

## Qué construir

El VWAP como cuarto indicador del desplegable, el primero en el orden: `VWAP · 20 · 200`. Es el precio medio ponderado por volumen desde la primera vela de cada sesión, dibujado en todas las sesiones de la historia y cortado entre ellas. En un índice no hay VWAP.

- **Modelo** (`indicators.ts`):
  - el VWAP agrupa las velas por sesión (fecha ET, como `sessionStarts`) y da un tramo por sesión;
  - en cada vela, Σ(precio típico × volumen) / Σ volumen desde la primera de su sesión, con el precio típico `(high + low + close) / 3`;
  - una vela con `volume` `null` no suma, y no hay punto hasta la primera con volumen;
  - una sesión sin volumen no da tramo;
  - con velas cargadas y ninguna con volumen, el aviso "sin volumen".
- **Estado guardado**: el id `vwap` en `indicatorLayers.ts`, apagado al principio. El aviso no cambia lo guardado.
- **Barra superior**: el interruptor **VWAP**, primero, con su muestra. Con "sin volumen" sale deshabilitado, con el aviso, y no cuenta en el resumen.
- **Gráfico**: el primitive dibuja los tramos del VWAP sin unirlos entre sesiones y pone `VWAP` con su valor en el eje.
- **Color**: el token `--indicator-vwap` (magenta) en `index.css`.

## Criterios de aceptación

- [x] Test en vitest del VWAP:
  - valores a mano con el precio típico;
  - vuelve a empezar en la primera vela de cada sesión, un tramo por sesión;
  - una vela con `volume` `null` no suma;
  - una sesión sin volumen no da tramo;
  - velas sin ningún volumen no dan ninguno y dan el aviso "sin volumen";
  - una vela viva que sustituye a la última cambia el último punto.
- [x] Test en vitest: `loadIndicatorLayers` con `vwap`, apagado si falta.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - en SPY a 5m, el VWAP empieza en la primera vela de cada sesión, cortado de la anterior, y su valor de hoy se parece al de TradingView a 5m;
  - a 1h sigue saliendo, una línea corta por sesión;
  - se mueve con la vela en curso;
  - en SPX el interruptor sale deshabilitado con "sin volumen" y el resumen no lo nombra, y al volver a SPY reaparece encendido;
  - en una sesión pasada y con un perfil pasado sigue a las velas.
- [x] Documentación actualizada: `docs/SPEC.md` §8.1 y §8.2 (el VWAP) y las entradas de `indicators.ts` e `indicatorsPrimitive.ts` en `CLAUDE.md`.

## Comments

Implementado en la rama `t12-02-vwap` (2026-10-29), con TDD: `vwap(candles)` en `indicators.ts` (las velas agrupadas por su fecha ET con `sessionStarts`, un tramo por sesión), la entrada `vwap` primera en `INDICATORS` con su aviso "sin volumen" (`disables: true`) y el token `--indicator-vwap` (`#e65bd4`). El primitive, el desplegable y `indicatorLayers.ts` no han cambiado: recorren `INDICATORS`. Typecheck, lint y los 226 tests de vitest pasan.

Cambio pedido sobre la marcha, de acuerdo con la spec ("el resumen de los encendidos y dibujables"): `indicatorSummary` deja fuera cualquier indicador con aviso, no solo el que su aviso deshabilita, porque un aviso siempre quiere decir que no se dibuja; así "pocas velas a 1h" tampoco cuenta en el resumen. Lo dicho en el ticket 01 sobre el resumen queda sustituido por esto.

"Sin volumen" sale cuando todas las velas cargadas tienen `volume` `null` (el backend da `null` para el 0 de un índice). Como los demás avisos, se calcula con las velas cargadas, no con las vivas.

No se ha comprobado nada en el navegador: queda todo el bloque "Comprobado en el navegador" por hacer a mano, y ajustar a ojo el tono de `--indicator-vwap` junto a `--negative` y a los niveles de VOL.

Revisión (2026-10-29, rama `t12-revision`): el resumen, los avisos y las líneas salen ya de las mismas velas, las que dibuja el primitive (cargadas y vivas). `indicatorLines(candles, interval)` da de cada indicador sus tramos y, solo si hay velas y no tiene ninguno, su aviso; el primitive se lo cuenta a `App` por `GexChart` (`onIndicatorStatuses`, solo cuando cambia), y `indicatorSummary(on, statuses)` nombra los encendidos con línea. Así la vela viva que completa N velas dibuja la media, la nombra y le quita el aviso, y mientras carga un ticker el resumen dice `ninguno` sin avisos. Lo dicho arriba de que los avisos se calculan con las velas cargadas queda sustituido; "sin volumen" sale ahora cuando el VWAP no tiene ningún tramo con velas (también con volumen 0). Un tramo de un solo punto (la primera vela del día a 4h, una media con justo N velas) se dibuja como una raya horizontal del ancho de su vela (`strokePoints`). Además: `perIndicator` y `PerIndicator<T>` para lo de cada indicador, `IndicatorStatuses` en vez de `Record<IndicatorId, Notice | null>`, el prop `indicatorLayers` de `GexChart` (y `indicators`, solo el primitive) y una sola regla de `.menu-switch` deshabilitado en `index.css`. Queda por comprobar a mano en el navegador.

Cambio tras probarlo (2026-10-29, rama `indicadores-vwap-ultima-sesion`): el VWAP se dibuja solo en la última sesión de las velas que se ven (`vwap` sobre `lastSessionLength`), no en todas las de la historia; y los colores pasan a VWAP amarillo (`#f2d544`), SMA 20 azul (`#2f6bff`), SMA 50 rojo carmesí (`#f43f5e`) y SMA 200 púrpura (`#a855f7`), por ajustar a ojo.
