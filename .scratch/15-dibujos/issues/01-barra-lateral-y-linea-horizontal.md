# 01 — Barra lateral y línea horizontal

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**dibujo**, **herramienta de dibujo**, **línea horizontal**). Spec: [15 — Dibujos](../spec.md): "Modelo", "Backend" y "Frontend". Decisión: [ADR 0002](../../../docs/adr/0002-drawings-in-the-backend.md).

## Qué construir

Los dibujos de principio a fin con su primer tipo, la **línea horizontal**: la barra lateral, crear, seleccionar, arrastrar, borrar uno y todos, y el guardado en el backend con sus avisos. Los otros tipos llegan en los tickets 02 y 03, cada uno con su botón en la barra.

- **Backend**:
  - `Store`: la tabla `drawing`, y `drawings(symbol)`, `save_drawing`, `delete_drawing` y `delete_drawings`;
  - API: `GET /api/drawings/{symbol}`, `PUT` y `DELETE /api/drawings/{symbol}/{id}` y `DELETE /api/drawings/{symbol}`, sin IB, con el ticker normalizado; el cuerpo, una unión discriminada por `kind` que de momento solo tiene `hline` (otro `kind` es un 422).
- **Modelo** (`drawings.ts`, puro): el tipo `Drawing` (con `hline`), `Tool` (`cursor`, `hline`), el redondeo a `TICK`, `drag` del cuerpo de una `hline` y `drawingAt` para líneas horizontales.
- **Cola de guardado** (`drawingsSync.ts`, puro): lo último pendiente por dibujo (`PUT` o `DELETE`) y borrar todos.
- **Barra lateral** (`DrawingToolbar.tsx`): cursor, **Horizontal line** y, abajo, **Remove all drawings**, con su diálogo de confirmación (`ConfirmDialog.tsx`, sobre `DialogBackdrop`, en la regla de los diálogos). Deshabilitada mientras carga un ticker o si el `GET` falló.
- **Primitive** (`drawingsPrimitive.ts`, el último de la serie): la línea de 1 px `--drawing-line` en la zona de las velas, su precio en el eje, el asa del seleccionado.
- **Interacción** (`GexChart`): un clic con la herramienta crea la línea, que queda seleccionada, y la herramienta vuelve al cursor. Con el cursor, clic para seleccionar o deseleccionar, y arrastrar el cuerpo sin pan del gráfico, guardando al soltar. Los cursores del puntero y la prioridad sobre los tooltips de burbujas y barras.
- **Teclado**: `HLINE_TOOL` (⌥H) en `SHORTCUTS` y en la ayuda; Escape cancela la herramienta o deselecciona; Supr / Retroceso borra el seleccionado.
- **`App`**: pide los dibujos con cada ticker; al cambiar de ticker, cursor, sin selección y sin dibujos hasta que lleguen; los avisos "drawings not saved" y "drawings not loaded", y el reintento al volver a `active`.

## Criterios de aceptación

- [x] `pytest`: el `Store` guarda, reemplaza por id, lista por ticker en orden de creación y borra uno y todos sin mezclar tickers; los cuatro endpoints funcionan con IB caído, un cuerpo inválido es un 422 y el ticker se normaliza.
- [x] vitest de `drawings.ts`: redondeo a 0,01, `drag` del cuerpo de una `hline` y `drawingAt` a menos y a más de 5 px.
- [x] vitest de `drawingsSync.ts`: dos `PUT` del mismo dibujo dejan uno; un `DELETE` reemplaza un `PUT`; borrar todos descarta lo pendiente del ticker.
- [x] vitest de `shortcut.ts`: ⌥H por `event.code`.
- [x] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] Comprobado en el navegador:
  - la barra lateral a la izquierda, con el tooltip `Horizontal line · ⌥H`, y el gráfico ocupando el resto;
  - ⌥H o el botón y un clic ponen una línea con su precio en el eje; la herramienta vuelve al cursor;
  - arrastrarla la mueve sin desplazar el gráfico, y al recargar sigue donde se dejó;
  - pasar por encima cambia el cursor y no enseña el tooltip de una barra o burbuja que esté debajo;
  - Supr la borra; **Remove all drawings** pide confirmación, y Cancel y Escape no borran nada;
  - se ve igual en otro intervalo, en una sesión pasada y en un perfil pasado, y otro ticker no la tiene;
  - con el backend parado, una línea nueva se queda en pantalla con "drawings not saved", y se guarda al arrancarlo (sigue tras recargar);
  - con IB caído pero el backend en marcha, se guarda sin aviso.
- [x] Documentación actualizada: `docs/SPEC.md` (§7.6, §7.8, §8.1, §8.2, §8.6) y `CLAUDE.md` (`store.py`, `api.py`, `drawings.ts`, `drawingsSync.ts`, `drawingsPrimitive.ts`, `DrawingToolbar.tsx`, `ConfirmDialog.tsx`, `shortcut.ts` y la lista de `npm test`).

## Comments

Implementado en la rama `spec-15-01-linea-horizontal` (2026-10-30), con TDD: el `Store` y los cuatro endpoints contra la base de un `tmp_path` y el IB falso caído; `drawings.ts`, `drawingsSync.ts` y ⌥H en vitest. Pasan los 339 tests de pytest (15 nuevos) y los 270 de vitest (24 nuevos), con `typecheck` y `lint` limpios.

- El modelo deja sitio a los tickets 02 y 03: `Drawing` y `Handle` son uniones que crecen, `Tool` es `cursor` o un `Drawing['kind']`, `drag` recibe el punto agarrado y el actual (`Anchor`, con `time` `null` mientras nadie lo calcule: `drawingTime` es del 02), y en el backend `Drawing` es una unión de pydantic discriminada por `kind` con un solo miembro, `HorizontalLine`.
- Además de lo pedido, `withPending` pone lo pendiente encima de lo que llega del `GET`, así que un `GET` que responde antes de que se guarde un cambio no lo borra de la pantalla; y lo pendiente se reintenta también cuando vuelve el backend con IB caído (los dibujos no necesitan IB), no solo al volver a `active`.

Comprobado en el navegador (Playwright, backend propio en el 8010 con `IB_CLIENT_ID=21` y una copia de la base, Vite en el 5183):
- la barra de 40 px a la izquierda, el gráfico en el resto; el tooltip `Horizontal line · ⌥H` (`title`);
- ⌥H y un clic ponen la línea con su precio en el eje, y la herramienta vuelve al cursor; también un clic a la derecha de la última vela, en el hueco del `rightOffset`;
- arrastrarla la mueve sin desplazar el gráfico (el eje de tiempo, idéntico píxel a píxel; un arrastre en vacío justo después sí lo desplaza) y se guarda al soltar; sigue tras recargar;
- encima, el cursor es `move` y no sale el tooltip de una burbuja que sí sale sin la línea (una barra del GEX nunca queda debajo: la línea se corta antes de su franja);
- Supr la borra; un clic en vacío deselecciona; Escape deja el cursor; **Remove all drawings** pide confirmación, Cancel y Escape no borran nada (el foco vuelve al botón) y **Remove** borra los del ticker y no los de otro;
- la misma línea a 1m, el jueves 29 y en el perfil de las 10:30; QQQ no la tiene;
- con el backend parado, una línea nueva se queda con "drawings not saved", se guarda al arrancarlo, el aviso se va y sigue tras recargar;
- con IB caído (el backend con `IB_HOST=127.0.0.2`, sin tocar TWS) y el backend en marcha, se guarda sin aviso.

Hechos de la spec comprobados: apagar `handleScroll` / `handleScale` en el `pointerdown` en captura basta (Lightweight Charts los lee en cada movimiento con el botón pulsado y escucha `mousedown`, que llega después), y encenderlos en el `pointerup` deja el gráfico desplazable; los clics en el hueco del `rightOffset` llegan, porque van por eventos del puntero en el contenedor y no por `subscribeClick`; ⌥H va por `event.code` (`KeyH`): en el navegador llega con Alt aunque el carácter sea otro; con un teclado español físico no se ha probado a mano.
