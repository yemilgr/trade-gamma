# 05 — Divisores arrastrables

Status: resolved
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**disposición**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend › Divisores".

## Qué construir

Entre los hijos de cada `Split`, un divisor de 4 px (`col-resize` / `row-resize`, línea de 1 px `--border`, `--selected` al pasar) que cambia los tamaños en vivo con `resize` y sus mínimos, guardados al soltar; doble clic, `equalize`. Cada disposición recuerda los suyos.

## Criterios de aceptación

- [x] Comprobado en el navegador:
  - arrastrar un divisor redimensiona los gráficos en vivo, y las velas se reajustan;
  - ningún gráfico baja de 160 × 120 px;
  - en `2x2`, el divisor vertical de cada fila va por su cuenta;
  - doble clic reparte a partes iguales;
  - de `2x2` a `4-cols` y vuelta, el `2x2` sigue con sus tamaños; al recargar, también.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.

## Comments

- 2026-10-31: Hecho y comprobado en el navegador: los gráficos se redimensionan en vivo y las velas se reajustan; en `2x2` cada fila mueve su divisor por su cuenta; los mínimos; el doble clic; de `2x2` a `4-cols` y vuelta, y al recargar, con sus tamaños.
  - **Solo se mueven los dos gráficos de cada lado** (`moveDivider`, puro, con vitest), y cada uno se para en su mínimo; `resize` repartía lo que faltaba entre todos.
  - **El mínimo cuenta el hueco del divisor** (`DIVIDER`, 4 px): cada gráfico cede 2 px por cada lado en que tiene otro, así que el hueco mínimo es 164 × 124 para que el gráfico visible no baje de 160 × 120. Cambian los valores esperados de los tests de `resize`.
  - Un gráfico estrecho recorta lo que no le cabe (`overflow: hidden`): la leyenda de uno de 160 px salía de la página y daba scroll horizontal.
  - Los tamaños que se guardan al soltar son los del último movimiento, en una ref, no los del último render.
