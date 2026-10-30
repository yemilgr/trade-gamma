# 03 — Posiciones larga y corta

Status: resolved
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**posición**, **R:R**). Spec: [15 — Dibujos](../spec.md): "Modelo" (posición nueva, arrastres, etiquetas) y "Frontend".

## Qué construir

Las herramientas **Long position** y **Short position**: un plan de operación estático, con su entrada, su stop y su objetivo entre un inicio y un fin, sin cuenta ni cantidad.

- **Modelo** (`drawings.ts`):
  - los `kind` `long` y `short` (`entry`, `stop`, `target`, `start`, `end`);
  - `newPosition(kind, at, view)`: la entrada y el inicio en el clic; el stop a X y el objetivo a 2X, con X = el 10 % del rango de precios visible (en la larga el stop debajo, en la corta encima); el fin a 20 velas del intervalo;
  - `drag` de sus cinco asas (entrada: su precio y el inicio; stop; objetivo; fin; cuerpo), sin que ningún precio cruce a la entrada (se queda a un tick) ni el fin pase del inicio (al menos una vela);
  - `positionLabels`: `Target 765.93 · +2.40 (0.31%)`, `Stop 762.33 · −1.20 (0.16%)` y `R:R 2.00`;
  - `drawingAt` de una posición: sus asas antes que el cuerpo, y el cuerpo, las dos cajas.
- **Backend**: `long` y `short` en la unión del cuerpo del `PUT`.
- **Barra lateral**: los botones **Long position** y **Short position**, sin atajo.
- **Primitive**: las dos cajas semitransparentes (`--drawing-target`, `--drawing-stop`) de `drawingX(start)` a `drawingX(end)`, la línea de la entrada y las etiquetas centradas en cada caja, siempre visibles; las cinco asas del seleccionado. Recortado a la zona de las velas: una posición que llega a la franja de las barras se corta en ella.
- **Interacción**: un clic crea la posición, que queda seleccionada; vuelta al cursor. Cursores `ns-resize` en las asas de precio y `ew-resize` en la del fin.
- **Colores**: `--drawing-target` y `--drawing-stop` en `index.css`.

## Criterios de aceptación

- [x] vitest de `newPosition`: larga y corta, stop y objetivo al 10 % y al 20 % del rango visible, R:R 2, 20 velas de ancho, precios redondeados a 0,01.
- [x] vitest de `drag` de una posición: cada asa mueve solo lo suyo; el stop y el objetivo se quedan a un tick de la entrada en la larga y en la corta; la entrada tampoco los cruza; el fin queda al menos una vela después del inicio; el cuerpo lo mueve todo.
- [x] vitest de `positionLabels`: larga y corta, signos, % sobre la entrada y R:R con dos decimales.
- [x] vitest de `drawingAt` de una posición: un asa antes que el cuerpo, dentro de una caja, fuera.
- [x] `pytest`: un `PUT` de `long` y de `short` se guarda y vuelve igual; uno sin `stop` es un 422.
- [x] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] Comprobado en el navegador:
  - un clic con **Long position** pone una larga con el objetivo verde arriba y el stop rojo abajo, con sus etiquetas y `R:R 2.00`; la corta, al revés;
  - con más o menos zoom de precio, la posición nueva sale proporcionada;
  - una posición en la última vela llega al futuro y se corta en la franja de las barras;
  - arrastrar cada asa: las etiquetas y el R:R cambian en vivo; el stop no pasa de la entrada;
  - recargar, cambiar de intervalo y ver una sesión pasada la dejan igual.
- [x] Documentación actualizada: `docs/SPEC.md` (§8.1, §8.2) y `CLAUDE.md` (`drawings.ts`, `drawingsPrimitive.ts`, `DrawingToolbar.tsx`), y el glosario si algo cambió al implementarlo.

## Comments

Implementado en la rama `spec-15-03-posiciones` (2026-10-30), con TDD: `newPosition`, `positionLabels`, `drag` y `drawingAt` de las posiciones en `drawings.test.ts`, y el `PUT` de `long` y `short` (y los 422 de una sin `stop` o sin `end`) en `test_api.py`. Pasan los 348 tests de pytest (4 nuevos) y los 317 de vitest (24 nuevos), con `typecheck` y `lint` limpios.

- `newPosition(id, kind, at, view)` lleva el id delante, como `newHorizontalLine` y `newTrendLine`; `view` es `{low, high, interval}`. X se redondea a 0,01 antes de calcular el stop y el objetivo (al menos un tick), así que el R:R sale 2 exacto.
- Las asas: la entrada, el stop y el objetivo en el borde izquierdo, cada una a su precio, y el fin en el derecho a la altura de la entrada (`positionHandles`); el cuerpo, dentro de cualquiera de las dos cajas. Cursores `ns-resize` en las tres de precio (también la entrada, aunque mueva el inicio) y `ew-resize` en el fin.
- Además de lo pedido: una caja demasiado baja (un stop a un tick de la entrada) lleva su etiqueta justo fuera, para que no la tape la píldora del R:R; y las etiquetas se centran en la parte visible de la posición pero se quedan enteras a la izquierda de la franja, así que una posición cortada por ella no corta sus etiquetas.
- Los colores `--drawing-target` y `--drawing-stop` ya estaban en `index.css` desde el ticket 01.

Comprobado en el navegador (Playwright, backend propio en el 8010 con `IB_CLIENT_ID=21`, sin watchlists y con una copia de la base; Vite en el 5183), con QQQ en vivo:
- un clic con **Long position** pone el objetivo verde arriba y el stop rojo abajo con `Target 712.73 · +6.84 (0.97%)`, `Stop 702.47 · −3.42 (0.48%)` y `R:R 2.00`, seleccionada y de vuelta al cursor; la corta, al revés (`Stop 715.67 · +3.42 (0.48%)`, `Target 705.41 · −6.84 (0.96%)`);
- con el eje de precios comprimido (unos 14,8 $ visibles en vez de 34), la nueva sale con 1,48 y 2,96: proporcionada;
- una larga en la última vela acaba 20 velas después, en el futuro, y se corta en la franja de las barras, con las etiquetas enteras a su izquierda;
- arrastrar el stop cambia la etiqueta y el R:R en vivo (`R:R 3.89`), y pasado de la entrada se queda a un tick (695,19 con la entrada en 695,20); el objetivo, el fin, la entrada (precio e inicio) y el cuerpo (todo +3,40 $ y la misma duración) mueven solo lo suyo y se guardan al soltar; cursores `ns-resize`, `ew-resize` y `move`;
- tras recargar, a 5m (las mismas posiciones, ahora de 4 velas) y en la sesión del jueves 29 (fuera de la vista a la derecha y, al alejar el zoom, a la derecha de la última vela, extrapoladas) siguen igual.

