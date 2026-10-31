# 02 — `layout.ts`: el modelo de la disposición

Status: ready-for-agent
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**disposición**, **gráfico**, **gráfico activo**, **capas**). Spec: [17 — Disposición de gráficos](../spec.md): "Catálogo" y "Estado de la disposición".

## Qué construir

El modelo puro de la disposición, con vitest, sin usarlo aún en la UI.

- El catálogo: las 16 `LayoutKind` como árboles de `Split` (`row` / `column`) con sus huecos numerados en orden de lectura, y el número de gráficos de cada una.
- `ChartConfig` (`symbol`, `interval`, `metric`, `gex`, `liquidity`, `indicators`) y `Layout` (`kind`, `charts`, `active`, `sizes`).
- `setKind`, `setActive`, `nextActive`, `updateChart`, `resize` (con `MIN_CHART_WIDTH` 160 y `MIN_CHART_HEIGHT` 120), `equalize` y `chartRects`.
- `loadLayout()` / `saveLayout()` en `localStorage` (`trade-gamma.layout`, `version: 1`), validando campo a campo y a salvo de un `localStorage` que lanza; sin la clave, la migración desde las de hoy (el primer reciente o SPY, `loadInterval`, `loadGexLayers`, `loadLayers`, `loadIndicatorLayers`, `VOL`), sin borrarlas.

## Criterios de aceptación

- [ ] vitest (`layout.test.ts`):
  - cada disposición tiene sus huecos, numerados en orden de lectura;
  - `setKind`: de 4 a 2 recuerda el 3.º y el 4.º; de 2 a 4 los devuelve; de 1 a 3 sin recordados copia el activo dos veces; el activo que queda fuera pasa al 1.º;
  - `nextActive` adelante y atrás, dando la vuelta;
  - `resize`: las fracciones suman 1 y ningún hueco baja de los mínimos; `equalize`; los tamaños de una disposición no tocan los de otra;
  - `chartRects` cubre el área sin solapes;
  - `loadLayout`: migración, valores inválidos campo a campo, `active` fuera de rango, `localStorage` que lanza.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
