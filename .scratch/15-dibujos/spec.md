# 15 — Dibujos

Fecha: 2026-10-30 · Status: resolved

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**dibujo**, **herramienta de dibujo**, **línea horizontal**, **línea de tendencia**, **posición**, **R:R**). Decisión: [ADR 0002 — Drawings are kept in the backend](../../docs/adr/0002-drawings-in-the-backend.md). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar (§7.6, §7.8, §8.1, §8.2, §8.6). Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)).

## Problema

El gráfico enseña el GEX, la liquidez y los indicadores, pero el trader no puede marcar nada suyo. No hay forma de dejar un precio que le importa, trazar una tendencia o plantear una operación con su entrada, su stop y su objetivo. Hoy eso se hace en otra plataforma, mirando el GEX aquí y dibujando allí.

## Solución

Una barra lateral estrecha a la izquierda del gráfico con las **herramientas de dibujo**: el cursor (no dibuja), **línea horizontal**, **línea de tendencia**, **posición larga** y **posición corta**, y abajo **borrar todos**. Un **dibujo** pertenece al ticker, se ve en todos sus intervalos y sesiones y se ancla a instantes y precios, así que sigue el zoom y el desplazamiento. Se selecciona con un clic, se edita arrastrando sus asas o su cuerpo y se borra con Supr. Se guarda en el backend (ADR 0002), sin IB.

## Historias de usuario

1. Como trader, quiero una barra lateral a la izquierda con las herramientas de dibujo, para tenerlas a mano sin abrir un menú.
2. Como trader, quiero poner una línea horizontal en un precio con un clic, para marcar un soporte, una resistencia o un precio que vigilo.
3. Como trader, quiero ver el precio de cada línea horizontal en el eje de precios, para leerlo sin adivinar.
4. Como trader, quiero trazar una línea de tendencia entre dos puntos, con dos clics o arrastrando, para marcar una tendencia o un canal.
5. Como trader, quiero dibujar una posición larga o corta con un clic, con un stop y un objetivo ya puestos, para plantear una operación y ajustarla luego.
6. Como trader, quiero ver en una posición cuánto hay de la entrada al objetivo y al stop, en precio y en %, y su R:R, para juzgar si merece la pena.
7. Como trader, quiero que la herramienta vuelva al cursor después de cada dibujo, y que Escape cancele uno a medias, para no dibujar sin querer.
8. Como trader, quiero seleccionar un dibujo con un clic y moverlo entero o por sus asas, para corregirlo.
9. Como trader, quiero que el stop y el objetivo de una posición no puedan cruzar la entrada, para que una larga siga siendo larga.
10. Como trader, quiero borrar el dibujo seleccionado con Supr o Retroceso, y todos los del ticker con un botón y una confirmación, para limpiar el gráfico.
11. Como trader, quiero que los dibujos de un ticker se vean en todos sus intervalos, en vivo, en una sesión pasada y en un perfil pasado, para no repetirlos.
12. Como trader, quiero que un dibujo siga al zoom y al desplazamiento y que pueda llegar al futuro, a la derecha de la última vela, para plantear una operación que aún no ha pasado.
13. Como trader, quiero que mis dibujos se guarden aunque borre los datos del navegador, y que uno hecho con el backend caído no se pierda, para no rehacer mi trabajo.
14. Como trader, quiero los atajos ⌥H (línea horizontal) y ⌥T (línea de tendencia), como en TradingView.
15. Como trader, quiero que pasar el ratón por un dibujo tenga prioridad sobre los tooltips de las burbujas y las barras, para poder agarrarlo.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Un dibujo es del ticker, en todos sus intervalos y sesiones | Del ticker y el intervalo; global | Un precio o una tendencia valen a cualquier intervalo; es lo que hace TradingView |
| Guardados en la SQLite del backend (ADR 0002) | `localStorage`, como las capas | Son trabajo del usuario, no preferencias: no deben perderse al borrar los datos del sitio |
| El navegador da el id (UUID) de cada dibujo | El backend lo asigna al crearlo | Un dibujo se puede crear con el backend caído, y reintentar un guardado es la misma escritura |
| Anclas de (instante, precio), libres, sin imán | Índice de vela; imán a OHLC | Un instante sobrevive al cambio de intervalo; el crosshair ya está en `Normal` |
| Fuera de las velas, el instante se extrapola a velas del intervalo | `timeX`, que pega lo de después de la última vela a la vela en curso | Una posición llega al futuro, y un dibujo de hoy debe verse en una sesión pasada |
| Una posición es un plan estático, solo de precios | El resultado según lo que hizo el precio; cuenta y cantidad | Primero el plan; el resultado es otra spec (Fuera de alcance) |
| Stop y objetivo por defecto a 10 % y 20 % del rango visible, 20 velas de ancho | Una distancia fija en $ o en % | Escala igual con cualquier ticker y cualquier zoom, como en TradingView |
| Un dibujo y vuelta al cursor | La herramienta se queda puesta | Es lo de TradingView por defecto; evita dibujos sin querer |
| Colores fijos por tipo, sin editor de estilo ni deshacer | Editor de color y grosor; ⌘Z | Primero lo básico (Fuera de alcance) |
| Sin sincronizar pestañas; gana la última escritura de cada dibujo | Mandar los cambios por `/ws` | Un usuario y una app local: dos pestañas sobre el mismo dibujo es raro |
| Los dibujos no aportan `autoscaleInfo` | Estirar la escala hasta ellos | Una línea lejos del precio no debe aplastar las velas, como los indicadores |

### Modelo (`drawings.ts`, puro)

- `Drawing`, con `id` (UUID, `crypto.randomUUID()`) y un `kind`:
  - `hline`: `price`;
  - `trend`: `points`, dos `{ time, price }`;
  - `long` / `short`: `entry`, `stop`, `target` (precios), `start`, `end` (instantes).
- Precios redondeados a 0,01 y instantes a segundos enteros al crear y al soltar un arrastre (`TICK`, 0,01).
- **Tiempo y x** (`drawingX(time, axis)` / `drawingTime(x, axis)`, sobre el mismo `TimeAxis` de `timeX`):
  - dentro de las velas, como `timeX`: el inicio de su vela más la fracción transcurrida por `barSpacing`, y un instante en un hueco entre velas, al final de la anterior;
  - después de la última vela, extrapolado: su x más `(time − su inicio) / intervalo × barSpacing`, sin tope;
  - antes de la primera, igual hacia la izquierda;
  - `drawingTime` es la inversa (una x en una vela da su inicio más la fracción), así que un clic a la derecha de la última vela da un instante del futuro;
  - sin velas, ninguna x.
- **Posición nueva** (`newPosition(kind, at, view)`): la entrada y el inicio en el clic. El stop a X y el objetivo a 2X de la entrada (R:R 2), con X = el 10 % del rango de precios visible; en la larga el stop por debajo, en la corta por encima. El fin, `start + 20 × intervalSeconds(interval)`.
- **Arrastres** (`drag(drawing, handle, to)`): cada asa mueve lo suyo, con las reglas de abajo. Devuelve el dibujo nuevo sin tocar el viejo.
  - `hline`: el cuerpo mueve el precio.
  - `trend`: cada extremo mueve su punto, y el cuerpo los dos.
  - posición:
    - **entrada** (borde izquierdo, a la altura de la entrada): el precio de la entrada y el inicio, sin mover el stop ni el objetivo;
    - **stop** y **objetivo** (borde izquierdo de su caja): solo su precio;
    - **fin** (borde derecho): el fin;
    - **cuerpo**: todo, en precio y en tiempo.
  - Ningún precio cruza a otro: en la larga, `stop ≤ entry − TICK` y `target ≥ entry + TICK`; en la corta, al revés. Un asa arrastrada más allá se queda a un tick. El fin se queda al menos una vela después del inicio, y el inicio una antes del fin.
- **Etiquetas de una posición** (`positionLabels(position)`):
  - objetivo: `Target 765.93 · +2.40 (0.31%)`;
  - stop: `Stop 762.33 · −1.20 (0.16%)`;
  - entrada: `R:R 2.00`;
  - el % sobre la entrada, con dos decimales, en `en-US`.
- **Hit-test** (`drawingAt(drawings, x, y, coords)`, con `coords` las funciones de precio y tiempo a píxeles): el dibujo y el asa bajo el puntero, a unos 5 px de una línea o de un asa; el seleccionado se prueba primero, y luego de arriba abajo.
- La herramienta activa: `Tool` = `cursor` | `hline` | `trend` | `long` | `short`.

### Backend

- **`Store`**: una tabla nueva, creada en el primer uso como las otras:

  ```sql
  CREATE TABLE IF NOT EXISTS drawing (
    symbol TEXT NOT NULL,
    id     TEXT NOT NULL,
    kind   TEXT NOT NULL,
    data   TEXT NOT NULL,   -- JSON del dibujo sin id ni kind
    PRIMARY KEY (symbol, id)
  );
  ```

  `drawings(symbol)` (los del ticker, en el orden en que se crearon), `save_drawing(symbol, drawing)` (upsert por ticker e id: el mismo id en otro ticker es otro dibujo, como al borrar; sin `updated_at`, que nadie leía), `delete_drawing(symbol, id)` y `delete_drawings(symbol)`.
- **API**, sin IB (funciona con IB caído), el ticker normalizado con `symbol.strip().upper()`:
  - `GET /api/drawings/{symbol}` → `[Drawing]`;
  - `PUT /api/drawings/{symbol}/{id}` con el dibujo: lo crea o lo reemplaza. Un cuerpo que no es un dibujo válido es un 422 (pydantic, una unión discriminada por `kind`; cada ticket añade su `kind`);
  - `DELETE /api/drawings/{symbol}/{id}`: lo borra (un id que no existe también es un 204);
  - `DELETE /api/drawings/{symbol}`: borra todos los del ticker.

### Frontend

- **Barra lateral** (`components/DrawingToolbar.tsx`): una columna de unos 40 px a la izquierda del gráfico, bajo la barra superior, que le quita ese ancho al gráfico. Lleva un botón con icono por herramienta (el cursor primero), con `aria-pressed` en la activa y un tooltip con el nombre y el atajo (`Horizontal line · ⌥H`). Abajo, **Remove all drawings**, deshabilitado sin dibujos. Mientras carga un ticker ("loading XYZ…"), todo deshabilitado.
- **Diálogo de borrar todos** (`components/ConfirmDialog.tsx`, sobre `DialogBackdrop`): `Remove all drawings of SPY?`, con **Remove** y **Cancel**. Escape o un clic fuera cancelan, y el foco vuelve donde estaba. Entra en la regla de los diálogos: nunca dos abiertos.
- **Dibujo** (`chart/drawingsPrimitive.ts`, un primitive de serie añadido el último, así que va encima de todo lo demás y bajo el crosshair):
  - `hline`: línea continua de 1 px, `--drawing-line`, a todo el ancho de la zona de las velas; con su precio en el eje (`priceAxisViews`, `763.53`, texto `--bg` sobre `--drawing-line`, como los indicadores);
  - `trend`: segmento de 1 px, `--drawing-line`, entre sus dos puntos;
  - posición: dos cajas semitransparentes que se tocan en la entrada, la del objetivo `--drawing-target` y la del stop `--drawing-stop`, de `drawingX(start)` a `drawingX(end)`, con una línea en la entrada y las etiquetas de `positionLabels` centradas en cada caja;
  - el seleccionado, encima de los demás y con sus asas (cuadraditos de unos 7 px);
  - todo recortado a la zona de las velas, a la izquierda de `stripWidth`, y en píxeles de medio, como los demás primitives; sin `autoscaleInfo`.
- **Colores**: variables nuevas en `index.css`, `--drawing-line` (blanco suave), `--drawing-target` (verde) y `--drawing-stop` (rojo), en tonos apartados de VOL+ / VOL−, de los indicadores y del SPOT.
- **Interacción** (`GexChart`):
  - Con una herramienta activa, el cursor es una cruz. Un clic crea (`hline`, posiciones). La línea de tendencia se hace con dos clics o con clic y arrastre, viendo el segundo punto seguir al puntero. Al terminar, la herramienta vuelve al cursor y el dibujo nuevo queda seleccionado.
  - Con el cursor, un clic en un dibujo lo selecciona, y uno en vacío deselecciona. Pulsar sobre un asa o sobre el cuerpo y arrastrar lo edita: mientras tanto, el gráfico no hace pan ni zoom (`handleScroll` / `handleScale` apagados del pointerdown al pointerup), y se guarda al soltar.
  - Con una herramienta activa tampoco hay pan con el arrastre.
  - Al pasar por un dibujo, el cursor cambia (`move` en el cuerpo, `ns-resize` en un asa de precio, `ew-resize` en la del fin) y no se enseñan los tooltips de las burbujas ni de las barras: `drawingAt` se pregunta antes que `bubbleAt` y `barAt`.
- **Teclado** (`shortcut.ts`, en `SHORTCUTS` y en la ayuda ⌘/):
  - `HLINE_TOOL` (⌥H / Alt+H) y `TREND_TOOL` (⌥T / Alt+T), por `event.code` como ⌥R; nada con un diálogo abierto ni mientras carga un ticker;
  - Escape: cancela un dibujo a medias y vuelve al cursor; si no hay ninguno, deselecciona;
  - Supr / Retroceso: borra el seleccionado, fuera de un campo de texto y sin diálogo abierto;
  - las posiciones, sin atajo.
- **Estado y guardado** (`App`, con un módulo `drawingsSync.ts` puro para la cola):
  - Los dibujos se piden con cada ticker que se carga (`GET /api/drawings`), a la vez que las velas. Cambiar de intervalo, de sesión o de perfil no los pide otra vez ni cambia la herramienta. Cambiar de ticker vuelve al cursor, deselecciona y vacía los dibujos hasta que lleguen los nuevos; si el ticker falla y vuelve el anterior, vuelven los suyos.
  - Cada cambio (crear, soltar un arrastre, borrar, borrar todos) cambia la pantalla al momento y se manda al backend. Por cada dibujo pendiente se guarda solo lo último (`PUT` o `DELETE`); borrar todos descarta lo pendiente del ticker y queda pendiente él mismo.
  - Si algo falla (`no-backend` o un error), sale el aviso **"drawings not saved"** junto a los otros, y lo pendiente se reintenta cada vez que el estado vuelve a `active` (`hear` en `ws.ts`, como las velas y el perfil). Al guardarse todo, el aviso se va.
  - Si el `GET` falla, el aviso es **"drawings not loaded"**, las herramientas quedan deshabilitadas (así borrar todos no borra lo que no se ve) y se vuelve a pedir al volver a `active`.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: la salida de las funciones puras y las respuestas de la API. Nada de espiar el canvas ni de probar la forma de los componentes.
- **`drawings.test.ts`** (vitest):
  - `drawingX` / `drawingTime`: dentro de una vela, en un hueco, después de la última (extrapolado, sin tope), antes de la primera, sin velas; y que una es la inversa de la otra fuera de los huecos;
  - `newPosition`: larga y corta, con el stop y el objetivo al 10 % y el 20 % del rango, R:R 2 y 20 velas de ancho;
  - `drag`: cada asa de cada tipo; el stop y el objetivo se quedan a un tick de la entrada; la entrada tampoco los cruza; el fin no pasa del inicio; el cuerpo lo mueve todo; redondeo a 0,01;
  - `positionLabels`: larga y corta, el signo y el %, y el R:R;
  - `drawingAt`: una línea a menos de 5 px y a más, un asa antes que el cuerpo, el seleccionado primero.
- **`drawingsSync.test.ts`**: un `PUT` y luego otro del mismo dibujo dejan uno pendiente; un `DELETE` reemplaza un `PUT`; borrar todos descarta lo pendiente del ticker.
- **`shortcut.test.ts`**: ⌥H y ⌥T por `event.code`.
- **Backend** (`pytest`):
  - `test_store.py`: guardar, reemplazar por id, listar por ticker y en orden, borrar uno y todos, sin mezclar tickers;
  - `test_api.py`: los cuatro endpoints, con IB caído; un cuerpo inválido es un 422; el ticker se normaliza.
- El resto (el dibujo, los arrastres, el cursor, los avisos) se comprueba a mano en la app.

## Fuera de alcance

- El resultado de una posición: rellenar la caja según lo que hizo el precio después del inicio, cerrada al tocar el objetivo o el stop, con su P&L.
- Tamaño de la cuenta, riesgo en $ y cantidad de una posición.
- Más herramientas (rayo horizontal, línea vertical, canal, Fibonacci, texto, rectángulo) y prolongar una línea de tendencia.
- Editor de estilo (color, grosor, trazo), deshacer y rehacer, copiar y pegar.
- Ocultar todos, bloquear un dibujo, imán a OHLC.
- Sincronizar los dibujos entre pestañas o por `/ws`.
- Alertas al cruzar una línea.
- Etiquetas de la posición en el eje de precios.

## Hechos que hay que comprobar al implementar

- Que apagar `handleScroll` / `handleScale` en el `pointerdown` (en fase de captura, antes que Lightweight Charts) basta para que un arrastre de un dibujo no desplace el gráfico, y que volver a encenderlos en el `pointerup` no deja el gráfico a medio arrastrar.
- Que un clic a la derecha de la última vela, en el espacio del `rightOffset`, llega a `GexChart` (`subscribeClick` da `time` vacío ahí; el instante sale de `drawingTime(x)`).
- Que ⌥H y ⌥T llegan bien en un Mac con teclado español: ⌥ escribe otro carácter con cada letra, así que van por `event.code`, como ⌥R, ⌥L y ⌥B.

## Notas

- Al terminar: actualizar `docs/SPEC.md` (§7.6 la tabla `drawing`, §7.8 la API, §8.1 la barra lateral, §8.2 los dibujos, §8.6 los atajos) y el `CLAUDE.md` (`store.py`, `api.py`, `drawings.ts`, `drawingsSync.ts`, `drawingsPrimitive.ts`, `DrawingToolbar.tsx`, `shortcut.ts` y la lista de `npm test`).
