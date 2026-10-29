# 01 — Desplegable de indicadores y medias móviles

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**indicador**, **media móvil (SMA N)**, **intervalo**, **historia**). Spec: [12 — Indicadores](../spec.md): "Indicadores", "Cálculo", "Estado guardado" y "Frontend". Relacionado: `docs/SPEC.md` §8.1, §8.2 y §10.

## Qué construir

El desplegable **indicadores** de principio a fin, con las tres medias: SMA 20, SMA 50 y SMA 200. Encender una dibuja su línea sobre las velas del intervalo que se ve, con su valor en el eje, y se mueve en directo con la vela en curso. El VWAP llega en el ticket 02. Este ticket deja hecho el camino para él: la lista de indicadores, los tramos, los avisos y el primitive.

- **Modelo** (`indicators.ts`, puro): la lista de indicadores en orden, con nombre, título y token de color de cada uno. La SMA N del cierre, como tramos de puntos `{ time, value }`, cruzando sesiones y desde la N-ésima vela. El aviso "pocas velas a {intervalo}" con velas cargadas pero menos de N.
- **Estado guardado** (`indicatorLayers.ts`, como `gexLayers.ts`): qué indicadores están encendidos, en `localStorage` bajo `trade-gamma.indicators`, todos apagados si no se puede leer.
- **Barra superior**: `IndicatorsMenu.tsx` sobre `Menu.tsx`, después de **liquidez**. El botón resume lo encendido (`20 · 200`, o `ninguno`) y el panel tiene un interruptor por media, con una muestra de su línea y el aviso atenuado si lo tiene.
- **Gráfico**: `chart/indicatorsPrimitive.ts`, sobre las velas y bajo las burbujas, recortado a la izquierda de la franja de las barras y sin `autoscaleInfo`. Pone en el eje el valor del último punto de cada media encendida, con su título (`20`, `50`, `200`) y su color. `GexChart` le da las velas enteras en cada carga y cambio de intervalo, y la vela viva en `updateCandle`.
- **Colores**: los tokens `--indicator-sma20` (amarillo), `--indicator-sma50` (violeta) y `--indicator-sma200` (gris claro, más oscuro que `--zero-gamma`) en `index.css`.

## Criterios de aceptación

- [x] Test en vitest de la SMA:
  - valores a mano con N = 3;
  - sin punto antes de la N-ésima vela;
  - ningún tramo con menos de N velas;
  - cruza el cambio de sesión;
  - una vela viva que sustituye a la última cambia el último punto.
- [x] Test en vitest de los avisos: "pocas velas a 1h" con menos de N velas; ninguno sin velas.
- [x] Test en vitest de `loadIndicatorLayers`:
  - nada guardado, algo ilegible y `localStorage` que lanza dan todo apagado;
  - uno guardado vuelve tal cual;
  - un id sin valor válido sale apagado.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - al principio no hay ninguna media y el botón dice `ninguno`;
  - encender la SMA 20 dibuja su línea y pone `20` con su valor en el eje, y el botón dice `20`;
  - con la SMA 200 encendida a 5m la línea empieza unas 200 velas después de la primera de la historia;
  - a 1h la SMA 200 no se dibuja y su interruptor dice "pocas velas a 1h";
  - una SMA lejos del precio no cambia la escala de precios;
  - con el mercado abierto el último punto se mueve con la vela en curso;
  - cambiar de intervalo recalcula las medias, y cambiar de ticker las vacía y las vuelve a dibujar al cargar;
  - en una sesión pasada se dibujan sobre sus velas;
  - al recargar siguen encendidas las mismas, y en una ventana privada empieza sin ninguna y sin errores;
  - las tres se distinguen de los niveles del GEX.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §8.1 (el desplegable **indicadores**), §8.2 (las medias) y §10 (Indicadores ya no está fuera de alcance);
  - `CLAUDE.md`: `indicators.ts`, `indicatorLayers.ts`, `IndicatorsMenu.tsx`, `indicatorsPrimitive.ts`, la entrada de `GexChart` y la lista de `npm test`.

## Comments

Implementado en la rama `t12-01-medias` (2026-10-29), con TDD: `indicators.test.ts` (SMA, vela viva, avisos y resumen del botón) e `indicatorLayers.test.ts`. Typecheck, lint y los 218 tests de vitest pasan, y `npm run build` también.

No se ha comprobado nada en el navegador: queda todo el bloque "Comprobado en el navegador" por hacer a mano, y ajustar a ojo los tonos de `--indicator-sma20` (`#f2d544`), `--indicator-sma50` (`#a77bf3`) y `--indicator-sma200` (`#b0b6c3`) junto a los niveles del GEX. Conviene mirar también que la etiqueta del eje (`200 763.53`, texto `--bg` sobre el color de la línea) se lea entera: Lightweight Charts ensancha la escala con ella.

Para el ticket 02 queda preparado: `INDICATORS` es una lista de `Indicator` (nombre, título, color, `segments`, `notice`), los tramos son `Segment[]` y el primitive dibuja cada tramo aparte, y un `Notice` lleva `disables`, que deshabilita el interruptor y lo saca del resumen (`indicatorSummary`). El VWAP es una entrada más en `INDICATORS`, el id `vwap` en `IndicatorId` (primero) y su token en `index.css`.

Decidido sobre la marcha: los avisos se calculan con las velas cargadas en pantalla, no con las vivas que llegan después (como mucho unas pocas velas de diferencia); y el resumen cuenta una media encendida aunque diga "pocas velas" (no está deshabilitada), solo excluye las que su aviso deshabilita.
