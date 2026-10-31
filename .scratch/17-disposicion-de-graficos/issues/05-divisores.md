# 05 — Divisores arrastrables

Status: ready-for-agent
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**disposición**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend › Divisores".

## Qué construir

Entre los hijos de cada `Split`, un divisor de 4 px (`col-resize` / `row-resize`, línea de 1 px `--border`, `--selected` al pasar) que cambia los tamaños en vivo con `resize` y sus mínimos, guardados al soltar; doble clic, `equalize`. Cada disposición recuerda los suyos.

## Criterios de aceptación

- [ ] Comprobado en el navegador:
  - arrastrar un divisor redimensiona los gráficos en vivo, y las velas se reajustan;
  - ningún gráfico baja de 160 × 120 px;
  - en `2x2`, el divisor vertical de cada fila va por su cuenta;
  - doble clic reparte a partes iguales;
  - de `2x2` a `4-cols` y vuelta, el `2x2` sigue con sus tamaños; al recargar, también.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
