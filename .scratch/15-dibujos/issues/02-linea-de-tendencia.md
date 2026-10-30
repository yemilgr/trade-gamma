# 02 — Línea de tendencia

Status: resolved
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

- [x] vitest de `drawingX` / `drawingTime`: un instante dentro de una vela, en un hueco entre sesiones, después de la última (extrapolado varias velas), antes de la primera, sin velas; una inversa de la otra fuera de los huecos.
- [x] vitest de `drag` y `drawingAt` para `trend`: cada extremo, el cuerpo, la distancia al segmento (no a la recta entera), un extremo antes que el cuerpo.
- [x] vitest de `shortcut.ts`: ⌥T por `event.code`.
- [x] `pytest`: un `PUT` de `trend` se guarda y vuelve igual; uno con un solo punto es un 422.
- [x] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] Comprobado en el navegador:
  - con dos clics y con clic y arrastre sale la línea, y Escape a medias no deja nada;
  - un extremo a la derecha de la última vela queda en el futuro y sigue ahí cuando llegan velas nuevas;
  - al cambiar de 5m a 1m y a 1h los extremos caen en los mismos instantes;
  - en una sesión pasada, una línea dibujada hoy se ve a la derecha, extrapolada (o no se pinta si cae entera fuera de la vista);
  - arrastrar un extremo y el cuerpo, recargar y seguir igual.
- [x] Documentación actualizada: `docs/SPEC.md` (§8.2, §8.6) y `CLAUDE.md` (`drawings.ts`, `drawingsPrimitive.ts`, `shortcut.ts`).

## Comments

Implementado en la rama `spec-15-02-linea-de-tendencia` (2026-10-30), con TDD: ⌥T en `shortcut.test.ts`, `drawingX` / `drawingTime`, `newTrendLine`, `drag` y `drawingAt` de `trend` en `drawings.test.ts`, y el `PUT` de `trend` (y los 422 de uno con uno o tres puntos o sin `time`) en `test_api.py`. Pasan los 344 tests de pytest (5 nuevos) y los 293 de vitest (23 nuevos), con `typecheck` y `lint` limpios.

- `drawingTime` saca el instante desde la x de la primera vela, porque Lightweight Charts espacia las barras por índice; un instante en un hueco va al final de la vela anterior, que es el inicio de la siguiente, así que la inversa vale fuera de los huecos.
- `drag` recibe además el `TimeAxis` (`drag(drawing, handle, from, to, axis)`): un punto se mueve en el tiempo por velas (la diferencia de x de `from` y `to`), no por segundos, así que el cuerpo arrastrado a través del cierre cae tantas velas más allá en vez de saltar la noche. Los extremos también se mueven lo que el puntero, sin saltar a él, como el cuerpo de la línea horizontal. Sin velas, solo el precio.
- Los extremos se llaman `point1` / `point2` (`Handle`); sobre ellos el cursor es `pointer`, y `move` en el cuerpo. La línea de tendencia no lleva precio en el eje.
- El trazo a medias es un `Draft` de `GexChart` (no está en `App`): se enseña encima y seleccionado, y se tira cuando cambia la herramienta (Escape, otra herramienta, otro ticker). Un segundo clic sobre el primero no la acaba.

Comprobado en el navegador (Playwright, backend propio en el 8010 con `IB_CLIENT_ID=21`, sin watchlists y con una copia de la base; Vite en el 5183), con QQQ en vivo:
- ⌥T y dos clics la hacen, viendo el segundo punto seguir al puntero; clic y arrastre también; Escape a medias (entre los dos clics y en mitad del arrastre) no deja nada y vuelve al cursor; al terminar, el cursor y la línea seleccionada;
- un extremo a la derecha de la última vela (12:11:15 ET a las 12:06) queda en el futuro; a las 12:13, a 1m, su asa cae en la vela de las 12:11 (la etiqueta del crosshair, `Oct 30 12:11`);
- a 5m, 1m y 1h los extremos (10:00:38 y 12:11:15 del 30; 14:00:38 y 15:41:03 del 29) caen en sus instantes;
- en la sesión del jueves 29 a 1h, la línea de hoy no se pinta (cae entera a la derecha, fuera de la vista) y, al alejar el zoom, aparece a la derecha de la última vela, extrapolada; la del jueves se ve en su sitio;
- arrastrar un extremo mueve solo su punto, y el cuerpo los dos (1000 s y −4,50 $ los dos), con el cursor `pointer` y `move`; tras recargar sigue igual.
