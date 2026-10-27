# 04 — Fallos de IB en las operaciones

Status: resolved
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Datos de IB" (límites, regla de los 15 s), "Backend: liquidez" (errores de IB, IB caído), "API" (mensaje `liquidity`) y "Frontend" (avisos).

## Qué construir

Que las burbujas digan por qué faltan y vuelvan solas cuando IB lo permite.

- **Mensaje** `{"type": "liquidity", "symbol", "book", "trades"}`, cada campo `"ok"`, `"off"`, `"no-subscription"` o `"limit"`.
  - `book` va siempre `"off"` hasta el ticket 07.
  - `trades` es `"off"` cuando no se toman: fuera de horario, o en un índice.
  - Se envía al suscribirse un cliente (como mensaje de puesta al día) y cada vez que cambia.
- **Operaciones rechazadas:**
  - Por falta de suscripción: `trades: "no-subscription"`. No se vuelven a pedir hasta que el flujo se abra otra vez.
  - Por el límite de suscripciones tick a tick: `trades: "limit"`. Se vuelven a pedir cada minuto hasta que entren, y entonces pasa a `"ok"`.
- **IB caído:** el flujo cierra los grupos que tenía y deja de esperar operaciones. Al volver IB, pide otra vez las operaciones (la reconexión de ib_async las olvida), como el `reopen` de las demás suscripciones. No cancela nada que tuviera la conexión caída.
- **Regla de los 15 s:** IB no admite dos peticiones tick a tick del mismo instrumento en menos de 15 s. Si un ticker se deja y se vuelve a pedir antes (SPY → QQQ → SPY), o IB vuelve enseguida, la petición espera lo que falte.
- **Avisos** en el frontend, junto a "cierre" y "descartados", solo en la vista en vivo:
  - `trades: "no-subscription"` → "sin burbujas: falta Level 1";
  - `trades: "limit"` → "sin burbujas: límite de IB".
  - `"off"` no da aviso.

## Criterios de aceptación

- [x] `FakeIB` rechaza una petición tick a tick por falta de suscripción y por límite, con los códigos de IB, y guarda la hora de cada petición.
- [x] Pruebas por la API (`/ws`):
  - un cliente recibe el `liquidity` al suscribirse: `trades: "ok"` en una acción con el mercado abierto, `"off"` en un índice o con el mercado cerrado;
  - un rechazo por suscripción da `"no-subscription"` y no se reintenta;
  - un rechazo por límite da `"limit"`, se reintenta cada minuto (con el reloj inyectado) y, cuando IB lo admite, pasa a `"ok"` y llegan grupos;
  - al volver IB se piden otra vez las operaciones, sin cancelar nada de la conexión caída;
  - una petición repetida antes de 15 s espera, y se hace al cumplirse.
- [ ] Hechos 2 (códigos de error tick a tick) y 5 (si las suscripciones tick a tick cuentan como líneas) de la spec, comprobados con TWS si se puede, con el resultado en Comments.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: el mensaje `liquidity` en §7.8 y los avisos en §8.2;
  - `CLAUDE.md`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

Hecho. Backend: `TradesStream` (`backend/src/liquidity.py`) gana `status`, `liquidity_message`, la escucha de `errorEvent`, el reintento de 1 min por límite, la regla de los 15 s (hora de la última petición por ticker, compartida por `Subscriptions`, con `sleep` inyectado: `create_app(connection, now, sleep)`) e `interrupt()` (IB caído, desde `Subscriptions.interrupt()`). Un índice recibe `liquidity` con `off` al suscribirse. `FakeIB` gana `tick_by_tick_rejections` y `tick_by_tick_requests`; las pruebas nuevas están en `backend/tests/test_liquidity_failures.py` y las que contaban mensajes de `/ws` cuentan ahora el `liquidity` de puesta al día. Frontend: tipo `LiquidityMessage`, `liquidityStatus.ts` (con vitest) y los avisos en `App`. Docs: SPEC §7.8, §7.10 y §8.2, y CLAUDE.md. `uv run pytest` (275), `npm run typecheck`, `npm run lint` y `npm test` pasan.

Pendiente (necesita TWS, no se ha hecho; no se simula):
- Hecho 2 de la spec: los códigos de error reales de IB para operaciones tick a tick sin suscripción y por límite. Hasta entonces `NO_SUBSCRIPTION_ERRORS = {10089}` y `LIMIT_ERRORS = {10190}` son suposiciones; ojo: el 10089 también lo puede dar la línea de Level 1 del mismo contrato (el flujo no distingue por request id).
- Hecho 5: si las suscripciones tick a tick cuentan como líneas de datos.
- Al volver IB con `limit`, se pide otra vez al momento y se sigue reintentando; con `no-subscription` no se pide.
