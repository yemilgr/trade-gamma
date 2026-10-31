# 01 — Backend: `subscribe` con la lista de suscripciones

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**ticker activo**, **gráfico**). Spec: [17 — Disposición de gráficos](../spec.md): "Backend" y "Frontend › Socket".

## Qué construir

Que un solo `/ws` pueda tener varias suscripciones (ticker, intervalo), declaradas todas en cada `subscribe`. El frontend sigue con un solo gráfico y manda una lista de uno.

- **`api.py`** (`receive_subscriptions`): el mensaje es `{"type": "subscribe", "subscriptions": [{"symbol", "interval"}…]}`. Una entrada inválida (un ticker que no es texto, o un intervalo que no está en `INTERVALS`) se ignora con un WARNING, y el resto sigue; las repetidas cuentan una vez; más de 4, se toman las 4 primeras con un WARNING.
- **`Subscriptions.subscribe(client, subscriptions)`**: el conjunto nuevo sustituye al que tenía el cliente, diferenciado:
  - une el cliente a los streams de lo nuevo antes de quitarlo de los de lo que sobra;
  - una sola vez por ticker en `SpotStream`, `TradesStream` y `BookStream` (o el mensaje `liquidity` `"off"` de un índice), y una vez por (ticker, intervalo) en `CandleStream`;
  - un `UnknownTicker` deja fuera esa entrada (WARNING) y no las demás;
  - con IB caído, recuerda el conjunto entero en `_pending` (y `ConnectionError`), que `resubscribe()` suscribe al volver;
  - `unsubscribe(client)`, `active()` y `on_inactive` como hoy, por ticker.
- **`Subscriptions.send(symbol, message)`**: una sola vez por cliente con ese ticker.
- **`ws.ts`**: `subscribe` manda `subscriptions: [{symbol, interval}]` (de momento, una).

## Criterios de aceptación

- [x] `pytest`:
  - dos tickers abren dos spots; quitar uno cierra el suyo y avisa a `on_inactive`, el otro sigue;
  - el mismo ticker a 1m y 5m: un spot, dos `CandleStream`, y un `profile` (`send`) llega una vez;
  - cambiar solo el intervalo no cierra el spot ni los streams de liquidez;
  - un ticker desconocido en la lista no impide los demás;
  - con IB caído se recuerda la lista, y `resubscribe()` la suscribe entera;
  - una lista vacía deja al cliente sin nada;
  - `api`: una entrada inválida se ignora y las otras se suscriben.
- [x] La watchlist de liquidez sigue igual: un cliente de SPY se une a su stream sin abrir otro.
- [x] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador: la app de un gráfico funciona igual (velas en vivo, perfil, burbujas, libro, cambiar de ticker e intervalo).
- [x] `CLAUDE.md` (`api.py`, `subscriptions.py`, `ws.ts`) al día.

## Comments

- 2026-10-31: Hecho.
  - **`Subscriptions.subscribe(client, subscriptions)`** fija el conjunto del cliente (`_set_subscriptions`): se une a lo nuevo antes de dejar lo que sobra, una vez por ticker en spot, trades y libro, una por (ticker, intervalo) en velas. Además de `UnknownTicker`, deja fuera con un WARNING un ticker por el que IB no contesta (`NoAnswer`, un `ConnectionError`), para que uno colgado no impida los demás; si IB se cae mientras se resuelven, se recuerda la lista entera en `_pending`.
  - **`api.wanted_subscriptions`**: un mensaje sin lista se ignora (no deja al cliente sin nada); las entradas inválidas se ignoran con un WARNING; los tickers se normalizan (`strip().upper()`) antes de quitar repetidas y de tomar las 4 primeras (`MAX_SUBSCRIPTIONS`).
  - **`ws.ts`**: `subscribeMessage(subscriptions)` (con vitest), el hook sigue mandando una lista de uno.
  - **Navegador**: comprobado el sábado 31, con el mercado cerrado: SPY 1m carga con su perfil y sus muros, cambiar a 5m con el diálogo y a QQQ con el lanzador funciona, estado Active, sin WARNINGs en el log. **Falta** ver en horario las velas en vivo, las burbujas y el libro.

