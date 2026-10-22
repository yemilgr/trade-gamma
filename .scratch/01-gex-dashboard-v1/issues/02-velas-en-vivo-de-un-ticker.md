# 02 — Velas en vivo de un ticker

Status: ready-for-agent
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

- [ ] Un ticker desconocido muestra un error claro en la UI (la API responde 404).
- [ ] `GET /api/candles/{symbol}?interval=…` devuelve las velas de la sesión en curso, solo del horario regular.
- [ ] Al enviar `subscribe` por WebSocket llegan mensajes `spot` y `candle`. Cambiar de ticker o de intervalo sustituye la suscripción anterior.
- [ ] Hay una sola suscripción de velas en IB por cada par (ticker, intervalo), compartida entre clientes, y se cancela cuando no queda ningún cliente. La del spot también se cancela cuando no queda ninguno.
- [ ] El spot es el último precio (`last`); si no hay, el punto medio, y si tampoco, el `close`.
- [ ] Las velas se mantienen en la mitad izquierda al cambiar el tamaño de la ventana.
- [ ] La cuenta atrás va en hora ET y llega a cero justo al cierre de la vela.
- [ ] Se mantiene el `attributionLogo` de Lightweight Charts.
- [ ] Hay tests contra el IB falso que cubren la resolución de acciones y ETFs, la suscripción compartida y su cancelación, y la elección del spot.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
