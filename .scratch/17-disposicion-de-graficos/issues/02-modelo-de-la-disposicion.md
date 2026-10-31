# 02 — `layout.ts`: el modelo de la disposición

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**disposición**, **gráfico**, **gráfico activo**, **capas**). Spec: [17 — Disposición de gráficos](../spec.md): "Catálogo" y "Estado de la disposición".

## Qué construir

El modelo puro de la disposición, con vitest, sin usarlo aún en la UI.

- El catálogo: las 16 `LayoutKind` como árboles de `Split` (`row` / `column`) con sus huecos numerados en orden de lectura, y el número de gráficos de cada una.
- `ChartConfig` (`symbol`, `interval`, `metric`, `gex`, `liquidity`, `indicators`) y `Layout` (`kind`, `charts`, `active`, `sizes`).
- `setKind`, `setActive`, `nextActive`, `updateChart`, `resize` (con `MIN_CHART_WIDTH` 160 y `MIN_CHART_HEIGHT` 120), `equalize` y `chartRects`.
- `loadLayout()` / `saveLayout()` en `localStorage` (`trade-gamma.layout`, `version: 1`), validando campo a campo y a salvo de un `localStorage` que lanza; sin la clave, la migración desde las de hoy (el primer reciente o SPY, `loadInterval`, `loadGexLayers`, `loadLayers`, `loadIndicatorLayers`, `VOL`), sin borrarlas.

## Criterios de aceptación

- [x] vitest (`layout.test.ts`):
  - cada disposición tiene sus huecos, numerados en orden de lectura;
  - `setKind`: de 4 a 2 recuerda el 3.º y el 4.º; de 2 a 4 los devuelve; de 1 a 3 sin recordados copia el activo dos veces; el activo que queda fuera pasa al 1.º;
  - `nextActive` adelante y atrás, dando la vuelta;
  - `resize`: las fracciones suman 1 y ningún hueco baja de los mínimos; `equalize`; los tamaños de una disposición no tocan los de otra;
  - `chartRects` cubre el área sin solapes;
  - `loadLayout`: migración, valores inválidos campo a campo, `active` fuera de rango, `localStorage` que lanza.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.

## Comments

- 2026-10-31: Hecho.
  - **Numeración de los huecos**: "en orden de lectura… el grande primero" se lee como que el grande es siempre el 1.º (índice 0) y los demás van en orden de lectura; así en `2-left-1-right` el 1.º es el de la derecha. Hay que confirmarlo contra el catálogo de TradingView (hechos que hay que comprobar).
  - **`sizes`**: por `LayoutKind`, las fracciones de cada `Split` en preorden (`splitPaths`); `resize` recorta con el mínimo de cada hijo en la dirección de la `Split` (los hijos lado a lado suman, los apilados toman el mayor), y una `Split` demasiado pequeña reparte según los mínimos.
  - **`loadLayout`**: los cargadores de hoy exponen su lectura (`gexLayersOf`, `layersOf`, `indicatorLayersOf`) para leer cada capa igual; un `charts[i]` que no es un objeto se descarta; sin `version: 1` legible, la migración.

