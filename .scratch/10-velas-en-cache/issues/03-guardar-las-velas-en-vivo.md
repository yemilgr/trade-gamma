# 03 — Las velas en vivo se guardan

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [10 — Velas en caché](../spec.md): "Grabación" (cobertura) y "Backend: velas" (`CandleStream`). Relacionado: `docs/SPEC.md` §7.7.

## Qué construir

Que la caché esté al día durante la sesión sin pedir nada más a IB: si IB cae a media sesión, la caché llega hasta la caída.

- `Subscriptions` le pasa la `CandleCache` (o el `Store`) a cada `CandleStream`.
- En `_on_update` con `has_new_bar`, el stream guarda la vela que acaba de cerrar (`bars[-2]`) con `save_candles`. La cobertura avanza hasta su fin solo si ya llegaba a su inicio, así que nunca tapa un hueco.
- La vela en curso no se guarda en cada actualización.
- Un fallo al escribir (`OSError`, `sqlite3.Error`) es un WARNING. El stream sigue enviando velas.
- Las escrituras no bloquean el bucle (`asyncio.to_thread`, como todo el `Store`), y un stream cerrado no deja ninguna escritura colgando.

## Criterios de aceptación

- [x] Pruebas por la API y `/ws` (con `FakeIB.update_bar`):
  - con un cliente suscrito, una vela nueva hace que la anterior quede en la caché: tras `FakeIB.drop()`, `/api/candles` la trae;
  - la cobertura avanza con las velas en vivo que siguen a la carga, y no avanza si hay un hueco antes;
  - un fallo de escritura deja un WARNING y los mensajes `candle` siguen llegando.
- [x] Documentación actualizada: `docs/SPEC.md` §7.7 y `CLAUDE.md` (`candles.py`, `subscriptions.py`).
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-26 (ticket 03): Hecho, salvo la prueba con `FakeIB.drop()`, que espera al ticket 02.
  - **Backend:**
    - `Subscriptions(ib, contracts, candle_cache)` le pasa la `CandleCache` de la API a cada `CandleStream`.
    - En `_on_update` con `has_new_bar`, el stream guarda `bars[-2]` con `CandleCache.save_closed`, en una tarea propia. Un fallo (`OSError`, `sqlite3.Error`) es un WARNING. `close()` cancela las escrituras pendientes: la siguiente carga le pide esa vela a IB.
    - `Store.save_candles` gana `since`: con él, la cobertura avanza hasta `through` solo si ya llegaba a `since`, en la misma transacción. Sin cobertura, la vela se guarda y no se crea ninguna: la siguiente carga es en frío.
  - **Pruebas, escritas primero** (3 por la API y `/ws`, en `test_api.py`; las de la cobertura y del WARNING fallan también al quitar `since` o el `except`):
    - una vela que cierra en el stream queda en la caché hasta su fin: una recarga 5 s después de su fin no le pide nada a IB y la trae con sus valores finales. **Sin el ticket 02 en la rama, se comprueba así y no tras `FakeIB.drop()`**: `/api/candles` todavía llama a `require_ib()`;
    - tras un hueco (la vela de las 14:05 no llega), la de las 14:10 se guarda pero la cobertura no avanza: la recarga vuelve a pedir la sesión («1 D») y trae la de las 14:10;
    - con la carpeta de la base ocupada por un archivo, queda el WARNING «Couldn't cache…» y los mensajes `candle` siguen llegando.
    - Las pruebas esperan a la escritura leyendo `Store.candles`, solo para sincronizar: lo que se comprueba sale por REST y `/ws`.
  - Pasan 231 del backend y 38 del frontend.
- 2026-10-26 (ticket 02): la prueba «una vela que cierra en el stream queda en la caché hasta su fin» comprueba además que, tras `FakeIB.drop()` (con TWS cerrado), `/api/candles` trae esas mismas velas, la que cerró incluida.
