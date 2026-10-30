# 03 — Posiciones larga y corta

Status: ready-for-agent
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

- [ ] vitest de `newPosition`: larga y corta, stop y objetivo al 10 % y al 20 % del rango visible, R:R 2, 20 velas de ancho, precios redondeados a 0,01.
- [ ] vitest de `drag` de una posición: cada asa mueve solo lo suyo; el stop y el objetivo se quedan a un tick de la entrada en la larga y en la corta; la entrada tampoco los cruza; el fin queda al menos una vela después del inicio; el cuerpo lo mueve todo.
- [ ] vitest de `positionLabels`: larga y corta, signos, % sobre la entrada y R:R con dos decimales.
- [ ] vitest de `drawingAt` de una posición: un asa antes que el cuerpo, dentro de una caja, fuera.
- [ ] `pytest`: un `PUT` de `long` y de `short` se guarda y vuelve igual; uno sin `stop` es un 422.
- [ ] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - un clic con **Long position** pone una larga con el objetivo verde arriba y el stop rojo abajo, con sus etiquetas y `R:R 2.00`; la corta, al revés;
  - con más o menos zoom de precio, la posición nueva sale proporcionada;
  - una posición en la última vela llega al futuro y se corta en la franja de las barras;
  - arrastrar cada asa: las etiquetas y el R:R cambian en vivo; el stop no pasa de la entrada;
  - recargar, cambiar de intervalo y ver una sesión pasada la dejan igual.
- [ ] Documentación actualizada: `docs/SPEC.md` (§8.1, §8.2) y `CLAUDE.md` (`drawings.ts`, `drawingsPrimitive.ts`, `DrawingToolbar.tsx`), y el glosario si algo cambió al implementarlo.

## Comments
