# 03 — Logos de los tickers

Status: resolved
Blocked by: 01

Spec: [spec.md](../spec.md), historias 14, 17 y 18, "Decisiones de implementación" (Frontend: icono) y "Notas" (el CDN). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

Las filas del **lanzador** muestran el logo de cada acción o ETF, como en la referencia:

- **Logo.** Se carga de `https://financialmodelingprep.com/image-stock/<SYMBOL>.png`, sin clave, en el mismo tamaño y con las mismas esquinas que el monograma.
- **Respaldo.** Si la imagen no carga, o mientras falla, se ve el monograma del ticker 01, sin icono roto ni hueco.
- **Índices.** SPX, NDX y RUT siguen con su monograma fijo y no se piden al CDN.
- **CDN.** Antes de nada, comprueba que el CDN sirve logos sin clave. Si no es así, propón otro en un comentario de este ticket antes de seguir.

## Criterios de aceptación

- [x] Comprobado en el navegador:
  - AAPL, SPY y QQQ con logo;
  - un ticker sin logo en el CDN con monograma;
  - el CDN bloqueado (sin red, o con la URL mal a propósito) da monogramas en todas las filas;
  - los índices no hacen petición al CDN.
- [x] Documentación actualizada: el icono en `docs/SPEC.md` (apartado del lanzador) y en `CLAUDE.md`.
- [x] Pasan `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-24 (ticket 03): Hecho.
  - **CDN comprobado antes de empezar:** `image-stock/<SYMBOL>.png` responde 200 sin clave (AAPL, SPY, QQQ, MSFT), 404 para ZZZZQ, y manda `access-control-allow-origin: *`.
  - **`TickerIcon`:**
    - El logo se pinta encima del monograma, oculto hasta que carga. Si falla (un 404 o el CDN inaccesible, sin distinguirlos), el `<img>` se quita y queda el monograma.
    - Un símbolo sin logo no se vuelve a pedir hasta recargar la página (`NO_LOGO`).
    - Los índices (`kind` `index`) y la fila "cargar «XYZ»" no piden logo. Antes del arreglo, la fila "cargar" pedía un PNG en cada tecla.
  - **Además del ticket, la placa bajo el logo:** los logos del CDN vienen de tres maneras, y una placa blanca fija dejaba invisible el de QQQ (blanco sobre transparente). El logo se lee en un canvas de 16 px (`crossOrigin`, que el CORS del CDN permite) y la placa es:
    - del color de su propio fondo, si las cuatro esquinas son opacas y parecidas (AAPL trae fondo blanco; las de MSFT son cuatro colores, así que no cuenta);
    - `--logo-tile-dark` si es una marca clara sobre transparente (QQQ);
    - `--logo-tile` (blanco) en el resto.

    La placa se guarda por símbolo (`TILES`).
  - **Revisión de código:** arreglados:
    - tokens propios para las placas;
    - nombres (`withLogo`, `showLogo`);
    - un solo estado, que se apoya en las cachés;
    - los umbrales con su nombre y su comentario;
    - el comentario sobre CORS, que estaba mal (sin la cabecera el logo no carga);
    - el índice se reconoce por su `kind`;
    - un `key` por símbolo en el `<img>`.
  - **Comprobado en el navegador**, con recientes metidos a mano en `localStorage` y luego restaurados:
    - SPY (SPDR) y MSFT sobre blanco, AAPL sobre su fondo blanco, y QQQ (Invesco) sobre la placa oscura;
    - SPX con `500` y ninguna petición al CDN;
    - ZZZZQ con su monograma, pedido una sola vez aunque se reabra el lanzador;
    - con la URL rota a propósito (`127.0.0.1:9`), todas las filas vuelven al monograma;
    - en una búsqueda (`nvda`, `msf`) salen los logos de los resultados, y ya no se piden PNG de lo que se va escribiendo.
  - **Pasan** `npm run typecheck`, `npm run lint` y `npm test` (24).
