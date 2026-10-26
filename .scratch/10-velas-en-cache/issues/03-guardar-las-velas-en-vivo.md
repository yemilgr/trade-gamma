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

- [ ] Pruebas por la API y `/ws` (con `FakeIB.update_bar`):
  - con un cliente suscrito, una vela nueva hace que la anterior quede en la caché: tras `FakeIB.drop()`, `/api/candles` la trae;
  - la cobertura avanza con las velas en vivo que siguen a la carga, y no avanza si hay un hueco antes;
  - un fallo de escritura deja un WARNING y los mensajes `candle` siguen llegando.
- [ ] Documentación actualizada: `docs/SPEC.md` §7.7 y `CLAUDE.md` (`candles.py`, `subscriptions.py`).
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
