# 01 — Historia de 20 sesiones desde la caché

Status: ready-for-agent
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [10 — Velas en caché](../spec.md): "Datos de IB", "Grabación", "Backend: velas", "API", "Configuración" y "Frontend" (`GexChart`). Relacionado: `docs/SPEC.md` §7.6, §7.7, §7.8 y §8.2.

## Qué construir

Que cada carga traiga las últimas 20 sesiones de velas, guardadas en SQLite, y que a IB solo se le pida lo que falta. La vista sigue abriéndose con la última sesión.

- **Grabación:** las tablas `candle` y `candle_cover` en el esquema de `Store`, y sus métodos `save_candles`, `candles` y `cover` (spec, "Grabación"). Upsert por `(symbol, interval, time)`. La cobertura nunca retrocede.
- **`CandleCache`** en `candles.py`, con IB conectado:
  - en frío (caché vacía, o que no llega a la historia entera), pide a IB la historia entera;
  - en caliente, pide solo desde la cobertura (el día de la cobertura incluido, en días naturales mientras no se compruebe el hecho 1);
  - guarda lo recibido y sirve desde la caché las últimas `CANDLE_HISTORY_SESSIONS` sesiones;
  - con `session`, la historia acaba en esa sesión. Una sesión pasada cuya cobertura ya pasó de su cierre, con su historia completa, no pide nada a IB;
  - una petición en curso por (ticker, intervalo) se comparte;
  - reutiliza `_session_bars` (con el `durationStr` que toque) y `candle()`. `session_candles` desaparece.
- **API:** `/api/candles` usa `CandleCache`. Por ahora sigue con `require_ib()`: el servicio sin IB es el ticket 02. Un ticker desconocido sigue siendo 404 y una `date` mal escrita, 400.
- **Config:** `CANDLE_HISTORY_SESSIONS` (20) en `Config` y en `.env.example`.
- **`GexChart`:** `keepCandlesLeft` y `resetView` (⌥R) ajustan solo las velas de la última sesión de los datos (la fecha ET de la última vela). La historia queda a la izquierda. Una vela nueva que abre otra sesión mueve el ajuste a esa sesión. El cálculo va en una función pura (en `time.ts` o junto al gráfico), con su test en vitest.

## Criterios de aceptación

- [ ] `FakeIB.reqHistoricalDataAsync` devuelve solo las velas del rango pedido (`durationStr` hasta `endDateTime` o hasta ahora).
- [ ] Pruebas por la API (`TestClient`) y del `Store`:
  - una carga en frío pide la historia entera y devuelve 20 sesiones, no más aunque IB tenga más;
  - una segunda carga pide solo el hueco y devuelve lo de antes más lo nuevo, sin velas repetidas;
  - dos cargas a la vez del mismo (ticker, intervalo) hacen una sola petición a IB;
  - `?date=` de una sesión pasada que ya está en la caché no pide nada a IB y trae las 20 sesiones que acaban en ella;
  - un ticker desconocido sigue siendo 404;
  - `Store.candles` devuelve las últimas N fechas de sesión hasta `until`, ordenadas por `time`, con `volume` `null` donde no hay.
- [ ] Test en vitest de las velas de la última sesión: varias sesiones, una sola, una vela que abre sesión, y una sesión que cruza la medianoche UTC pero no la de ET.
- [ ] Hechos 1 a 3 de la spec, comprobados contra TWS, con el resultado en Comments y en `docs/SPEC.md` §11. Si «N D» cuenta sesiones, la carga en caliente se ajusta para pedir solo sesiones.
- [ ] Comprobado en el navegador: SPY 5m se abre con la última sesión del mismo tamaño que antes; al arrastrar a la izquierda aparecen las sesiones anteriores con su volumen; ⌥R vuelve; 1m y 15m igual; una sesión pasada se ve con las anteriores; cambiar a un ticker ya cargado es casi instantáneo.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: §5 (`CANDLE_HISTORY_SESSIONS`), §7.6 (las tablas), §7.7 (la caché y la historia: ya no «las velas no se graban»), §7.8 (`/api/candles`) y §8.2 (el ajuste a la última sesión);
  - `CLAUDE.md`: las entradas de `store.py`, `candles.py`, `api.py` y `GexChart.tsx`;
  - `GLOSSARY.md`: **caché de velas**, **historia** y **cobertura**.
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
