# 01 — Backend: velas del premarket

Status: ready-for-agent
Spec: [`../spec.md`](../spec.md) (sección Backend y Decisiones de pruebas)

Ajuste `premarket_candles` (`settings.py`, `config.py`), columna `premarket` y `premarket_cover` en `Store` (con migración), segunda petición `useRTH=False` en `CandleCache` (carga y `earlier()`), el campo `premarket` y la cabecera `X-Premarket-Error` en `/api/candles`, y `CandleStream` con `useRTH=False` descartando ≥16:00. Tests en `backend/tests/` con el `FakeIB`. Actualizar `docs/ARCHITECTURE.md`.

Blocked by: none
