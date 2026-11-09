# 01 · Velas de un contrato por `conId` en el backend

Status: ready-for-agent
Spec: [../spec.md](../spec.md) (seam 1: HTTP contra el IB falso)

Un endpoint de velas de contrato, paralelo a `/api/candles/{symbol}`, por `conId` (el `id` de una fila de posición) y los mismos intervalos: historia TRADES, MIDPOINT si TRADES viene vacío; contrato desconocido o sin datos = rechazo con motivo en inglés; todo por `answers.answered`. Más la suscripción en vivo del contrato por el socket (variante de contrato junto a la de ticker, por `Level1Lines`, nunca un segundo streaming). Sin premarket, sesiones ni perfiles.

Hecho cuando: pruebas en `backend/tests` (TRADES, MIDPOINT, sin datos/desconocido, vivo, IB sin respuesta) en verde con `uv run pytest`, y `docs/ARCHITECTURE.md` actualizado.
