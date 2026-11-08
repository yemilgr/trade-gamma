# 01 — Backend: tramo anterior de velas

Status: ready-for-agent
Spec: [`../spec.md`](../spec.md) (sección Backend y Decisiones de pruebas)

`CandleCache.earlier(symbol, interval, before)`, `Store` support if needed (sin mover la cobertura), y `GET /api/candles/{symbol}?before=` con la cabecera `X-Candles-End`. Tests en `backend/tests/` con el `FakeIB`. Actualizar `CLAUDE.md` (`candles.py`, `store.py`, `api.py`).

Blocked by: none
