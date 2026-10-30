# 02 — Línea de tendencia

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**dibujo**, **línea de tendencia**). Spec: [15 — Dibujos](../spec.md): "Modelo" (tiempo y x, arrastres, hit-test) y "Frontend".

## Qué construir

La **línea de tendencia**, el primer dibujo con instantes, y con ella la conversión de tiempo a x de los dibujos, que también usarán las posiciones.

- **Tiempo y x** (`drawings.ts`): `drawingX(time, axis)` y `drawingTime(x, axis)`. Dentro de las velas, como `timeX`; después de la última y antes de la primera, extrapolado a velas del intervalo, sin tope; sin velas, nada. `drawingTime` es la inversa, así que un clic a la derecha de la última vela da un instante del futuro.
- **Modelo**: el `kind` `trend` (`points`, dos `{ time, price }`), su `drag` (cada extremo y el cuerpo) y su `drawingAt` (distancia al segmento, los extremos antes que el cuerpo).
- **Backend**: `trend` en la unión del cuerpo del `PUT`.
- **Barra lateral**: el botón **Trend line** (`Trend line · ⌥T`), después de la línea horizontal.
- **Primitive**: el segmento de 1 px `--drawing-line` de `drawingX` a `drawingX`, recortado a la zona de las velas; las asas en los extremos del seleccionado.
- **Interacción**: dos clics, o clic y arrastre, con el segundo punto siguiendo al puntero hasta fijarlo; Escape lo cancela a medias. Después, vuelta al cursor con la línea seleccionada.
- **Teclado**: `TREND_TOOL` (⌥T) en `SHORTCUTS` y en la ayuda.

## Criterios de aceptación

- [ ] vitest de `drawingX` / `drawingTime`: un instante dentro de una vela, en un hueco entre sesiones, después de la última (extrapolado varias velas), antes de la primera, sin velas; una inversa de la otra fuera de los huecos.
- [ ] vitest de `drag` y `drawingAt` para `trend`: cada extremo, el cuerpo, la distancia al segmento (no a la recta entera), un extremo antes que el cuerpo.
- [ ] vitest de `shortcut.ts`: ⌥T por `event.code`.
- [ ] `pytest`: un `PUT` de `trend` se guarda y vuelve igual; uno con un solo punto es un 422.
- [ ] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - con dos clics y con clic y arrastre sale la línea, y Escape a medias no deja nada;
  - un extremo a la derecha de la última vela queda en el futuro y sigue ahí cuando llegan velas nuevas;
  - al cambiar de 5m a 1m y a 1h los extremos caen en los mismos instantes;
  - en una sesión pasada, una línea dibujada hoy se ve a la derecha, extrapolada (o no se pinta si cae entera fuera de la vista);
  - arrastrar un extremo y el cuerpo, recargar y seguir igual.
- [ ] Documentación actualizada: `docs/SPEC.md` (§8.2, §8.6) y `CLAUDE.md` (`drawings.ts`, `drawingsPrimitive.ts`, `shortcut.ts`).

## Comments
