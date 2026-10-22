# 02 — Velas en vivo de un ticker

Status: resolved
Blocked by: 01

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.2 (resolución del ticker y spot), §7.7, §7.8 (`/api/candles` y mensajes `subscribe`, `spot` y `candle`), §8.1 y §8.2 (velas, SPOT, cuenta atrás, marca de agua). Vocabulario: SPEC §2.

## Qué construir

Escribes un ticker de una acción o un ETF (SPY, AAPL…) en la barra superior y pulsas Enter. El gráfico muestra:

- las velas de la sesión en curso, solo del horario regular, en el intervalo elegido (1m, 5m o 15m; 5m por defecto);
- la vela en curso actualizándose en vivo;
- la línea del SPOT siguiendo el precio en tiempo real;
- la cuenta atrás de la vela y la marca de agua (`SPY 5m`).

Las velas ocupan la mitad izquierda del panel; la derecha queda libre para el perfil de GEX del ticket 03. Los índices llegan en el ticket 06: aquí, un ticker que no sea una acción o un ETF que IB reconozca da un error claro.

## Criterios de aceptación

- [x] Un ticker desconocido muestra un error claro en la UI (la API responde 404).
- [x] `GET /api/candles/{symbol}?interval=…` devuelve las velas de la sesión en curso, solo del horario regular.
- [x] Al enviar `subscribe` por WebSocket llegan mensajes `spot` y `candle`. Cambiar de ticker o de intervalo sustituye la suscripción anterior.
- [x] Hay una sola suscripción de velas en IB por cada par (ticker, intervalo), compartida entre clientes, y se cancela cuando no queda ningún cliente. La del spot también se cancela cuando no queda ninguno.
- [x] El spot es el último precio (`last`); si no hay, el punto medio, y si tampoco, el `close`.
- [x] Las velas se mantienen en la mitad izquierda al cambiar el tamaño de la ventana.
- [x] La cuenta atrás va en hora ET y llega a cero justo al cierre de la vela.
- [x] Se mantiene el `attributionLogo` de Lightweight Charts.
- [x] Hay tests contra el IB falso que cubren la resolución de acciones y ETFs, la suscripción compartida y su cancelación, y la elección del spot.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-22 (implementer): Probado contra TWS paper (puerto 7497) y en el navegador, con el mercado ya cerrado:
  - `GET /api/candles/SPY?interval=5m` devuelve las 78 velas de 09:30 a 15:55 ET;
  - `ZZZZQ` y `SPX` dan 404, y la UI lo explica;
  - por `/ws` llegan el spot y, al suscribirse, las dos últimas velas;
  - el gráfico deja la sesión en la mitad izquierda en 1m, 5m y 15m, también al cambiar el tamaño de la ventana;
  - el eje de tiempo va en ET y la cuenta atrás llega a 00:00 justo al cierre de la vela.

  **Queda por ver en horario regular:** que lleguen las actualizaciones de la vela en curso. Están cubiertas por los tests contra el IB falso, pero con el mercado cerrado IB no envió ninguna en 60 s.

  Decisiones de la revisión de código:
  - **Corregido:**
    - Al suscribirse, el stream de velas envía sus dos últimas velas. Antes, si una vela cerraba entre la respuesta REST y la primera actualización, se quedaba con los valores viejos.
    - Las velas en vivo pasan al gráfico una a una, por un handle, y no por estado de React: dos seguidas en el mismo render perdían la primera.
    - El gráfico vuelve a encajar la sesión en la mitad izquierda con cada vela nueva, no solo al cargar y al cambiar el tamaño. A cambio, el zoom del usuario se pierde con cada vela nueva.
    - Un `subscribe` a un ticker desconocido deja al cliente sin suscripción, porque "sustituye a la suscripción anterior".
    - Se añade `streams.Stream`, la base común de `SpotStream` y `CandleStream`: oyentes, envío y `catch_up()`. También el tipo `Subscription` en lugar de la tupla (ticker, intervalo), y `_join`/`_leave` en lugar del `_move` genérico.
    - Una sola petición de barras para REST y para el stream.
    - El vocabulario del glosario: "suscrito" en lugar de "watch".
    - Nombres más claros en el frontend: `useBackendSocket`, `Loaded`, `Chart.series`.
    - Se actualizan los docstrings de los tests y se usa un solo `UTC`.
    - Hay test de resolución para una acción además de para un ETF.
    - SPEC §4 recoge `spot.py`, `streams.py`, `subscriptions.py` y `time.ts`.
  - **No se cambia:**
    - Los tests que comprueban la petición a IB (`SMART`/`USD`, `'1 D'`, `TRADES`, `useRTH`): los valores salen de SPEC §7.2 y §7.7, no del código, y es lo que ve IB.
    - La lista de intervalos (1m, 5m, 15m) está a cada lado de la API, en el backend y en el frontend: la fija la spec.
  - **Añadido sin que el ticket lo pidiera:**
    - La UI arranca cargando SPY 5m, como la referencia.
    - El spot solo se envía cuando cambia.
    - Un cliente que se une a un ticker ya suscrito recibe el spot actual al momento, porque si no la línea SPOT no sale hasta que el precio se mueve.
  - **Para más adelante:** IB responde a cada cancelación de velas con "Error 162 … query cancelled", y ib_async lo registra como ERROR en el log del backend. Es ruido, no un fallo.
