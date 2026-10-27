# 07 — Mapa de liquidez en vivo

Status: resolved
Blocked by: 02, 03

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md), y los términos nuevos de la spec (**libro**, **muestra**, **mapa de liquidez**, **muro**). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Datos de IB" (libro), "Backend: liquidez" (muestras), "API" (mensaje `book`), "Configuración" y "Frontend" (modelo, mapa, controles).

## Qué construir

Detrás de las velas, el mapa de calor del libro de órdenes del ticker cargado (y de la watchlist de liquidez, si ya está hecho el 06), en vivo. Todavía sin grabar (ticket 09) y sin avisos del libro (ticket 08).

- **Libro:** cada flujo de liquidez pide también el libro SMART del ticker (`reqMktDepth` sobre el subyacente en `SMART`, `isSmartDepth=True`, `LIQ_DEPTH_ROWS` filas por lado), y lo cancela con el flujo.
  - Con el error 317 (reset), el libro se vacía y se llena con lo que llegue después.
  - Al volver IB se pide otra vez, como las operaciones.
- **Muestras:** cada `LIQ_SAMPLE_SECONDS`, el estado del libro en ese momento, con sus bids y sus asks (precio y tamaño por nivel).
  - Se envían como `{"type": "book", "symbol", "sample": {"time", "bids": [[precio, tamaño], …], "asks": […]}}`.
  - Sin libro, o vacío, no hay muestra.
  - El reloj y las esperas se inyectan, como en el scheduler.
- **Configuración:** `LIQ_DEPTH_ROWS` (por defecto 50) y `LIQ_SAMPLE_SECONDS` (por defecto 2), en `.env.example`.
- **Modelo de liquidez** (el módulo puro del 02), dos funciones nuevas:
  - `heatmap(samples, view)`: celdas de 2 px de alto, y del ancho de una muestra, nunca de menos de 2 px.
    - Valor de una celda: la suma del tamaño de los niveles (bids y asks) de su fila, promediada entre las muestras de su columna.
    - Intensidad: el valor entre el percentil 98 de las celdas no vacías en pantalla, con tope en 1. Por debajo de 0,1 no se pinta.
    - Nada fuera de la zona de las velas.
  - `heatColor(intensity)`: rampa de azul oscuro transparente a cian, amarillo y blanco opaco.
- **Mapa** (primitiva nueva):
  - Dibuja `heatmap` recortado a la zona de las velas (fuera de la franja de las barras de GEX).
  - Va por encima de las zonas de gamma y por debajo del volumen, las velas, las burbujas y las líneas de precio.
  - Sin `autoscaleInfo`: la escala de precios la siguen marcando los strikes.
  - Sigue el zoom y el desplazamiento.
- **Controles:**
  - ⌥L (Alt+L) enciende y apaga el mapa: por `event.code`, porque en Mac escribe `¬`. Sale en la ayuda y se recuerda como ⌥B.
  - El botón **liquidez** (ticket 03) pasa a controlar las dos capas.
- **Datos en `App`:** las muestras se guardan mientras el ticker está cargado en vivo, igual que los grupos.

## Criterios de aceptación

- [ ] `FakeIB` gana `reqMktDepth` / `cancelMktDepth`, con niveles que las pruebas ponen y cambian, y un reset (317).
- [ ] Pruebas por la API (`/ws`, con el reloj inyectado):
  - una muestra cada `LIQ_SAMPLE_SECONDS`, con los bids y asks del libro en ese momento;
  - un reset vacía el libro;
  - el libro se cancela con el flujo;
  - un índice no pide libro, y con el mercado cerrado no se pide nada;
  - al volver IB se pide otra vez;
  - dos clientes comparten un libro.
- [ ] Pruebas del modelo con vitest:
  - `heatmap`: la suma de una fila, la media de una columna, la escala por el percentil 98, sin celdas por debajo de 0,1, y nada fuera de la zona de las velas;
  - `heatColor`: los extremos de la rampa.
- [ ] `shortcut.test.ts`: ⌥L por `event.code`, también cuando la tecla escribe `¬`.
- [ ] Hechos 1 (cuántas filas da IB: probar 50, 100 y 200, y dejar `LIQ_DEPTH_ROWS` en el máximo sin cortes) y 2 (si ib_async vacía el libro con el 317) de la spec, comprobados con TWS y Level II si se puede, con el resultado en Comments.
- [ ] Comprobado en el navegador con Level II y el mercado abierto, SPY:
  - el mapa contra BookTrader del mismo ticker;
  - que no tapa velas, burbujas ni niveles, y no entra en la franja de GEX;
  - el zoom en la escala de precios;
  - ⌥L y el botón.

  Si falta el Level II o el mercado está cerrado, se anota en Comments como pendiente.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: §5 (las variables), §7 (el libro y las muestras), §7.8 (el mensaje `book`), §8.2 (el mapa) y §8.6 (⌥L);
  - `GLOSSARY.md`: libro, muestra, mapa de liquidez y muro;
  - `CLAUDE.md`.
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- Hecho: `backend/src/book.py` (`BookStream`, un libro SMART por acción o ETF con clientes, solo con el mercado abierto, muestras cada `LIQ_SAMPLE_SECONDS` con el reloj inyectado), `LIQ_DEPTH_ROWS` y `LIQ_SAMPLE_SECONDS` (config y `.env.example`), `FakeIB.reqMktDepth` / `cancelMktDepth` / `book` / `reset_book`, `heatmap`, `sampleSeconds` y `heatColor` en `liquidity.ts`, `heatmapPrimitive.ts`, ⌥L (`LIQUIDITY_MAP`), la capa `map` en `layers.ts` (el botón **liquidez** controla las dos capas) y las muestras en `App`. Documentación: `docs/SPEC.md` (§5, §7.8, §7.10, §8.1, §8.2, §8.6, §11.14), `GLOSSARY.md` y `CLAUDE.md`. Pasan `uv run pytest` (302), `npm run typecheck`, `npm run lint` y `npm test`.
- Hecho 2 (reset 317): por el código de ib_async (`wrapper.py`, `error`), con el 317 vacía `domBids` y `domAsks` del `Ticker` él mismo, y `BookStream` no hace nada. **Pendiente de comprobar con TWS y Level II.**
- Hecho 1 (filas: 50, 100 y 200): **pendiente**, sin TWS ni Level II aquí. `LIQ_DEPTH_ROWS` queda en 50 hasta probarlo (§11.14).
- **Pendiente** (sin navegador, TWS ni Level II): el mapa contra BookTrader de SPY con el mercado abierto; que no tape velas, burbujas ni niveles ni entre en la franja de GEX; el zoom en la escala de precios; ⌥L y el botón.
- Nota: `ruff` no está en el entorno del backend, así que no se corrió.
