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
- **API:** `/api/candles` usa `CandleCache`. Por ahora sigue con `require_ib()`: el servicio sin IB es el ticket 02. Un ticker desconocido sigue siendo 404 y una `date` mal escrita, 422.
- **Config:** `CANDLE_HISTORY_SESSIONS` (20) en `Config` y en `.env.example`.
- **`GexChart`:** `keepCandlesLeft` y `resetView` (⌥R) ajustan solo las velas de la última sesión de los datos (la fecha ET de la última vela). La historia queda a la izquierda. Una vela nueva que abre otra sesión mueve el ajuste a esa sesión. El cálculo va en una función pura (en `time.ts` o junto al gráfico), con su test en vitest.

## Criterios de aceptación

- [x] `FakeIB.reqHistoricalDataAsync` devuelve solo las velas del rango pedido (`durationStr` hasta `endDateTime` o hasta ahora).
- [x] Pruebas por la API (`TestClient`) y del `Store`:
  - una carga en frío pide la historia entera y devuelve 20 sesiones, no más aunque IB tenga más;
  - una segunda carga pide solo el hueco y devuelve lo de antes más lo nuevo, sin velas repetidas;
  - dos cargas a la vez del mismo (ticker, intervalo) hacen una sola petición a IB;
  - `?date=` de una sesión pasada que ya está en la caché no pide nada a IB y trae las 20 sesiones que acaban en ella;
  - un ticker desconocido sigue siendo 404;
  - `Store.candles` devuelve las últimas N fechas de sesión hasta `until`, ordenadas por `time`, con `volume` `null` donde no hay.
- [x] Test en vitest de las velas de la última sesión: varias sesiones, una sola, una vela que abre sesión, y una sesión que cruza la medianoche UTC pero no la de ET.
- [x] Hechos 1 a 3 de la spec, comprobados contra TWS, con el resultado en Comments y en `docs/SPEC.md` §11. Si «N D» cuenta sesiones, la carga en caliente se ajusta para pedir solo sesiones.
- [x] Comprobado en el navegador: SPY 5m se abre con la última sesión del mismo tamaño que antes; al arrastrar a la izquierda aparecen las sesiones anteriores con su volumen; ⌥R vuelve; 1m y 15m igual; una sesión pasada se ve con las anteriores; cambiar a un ticker ya cargado es casi instantáneo.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §5 (`CANDLE_HISTORY_SESSIONS`), §7.6 (las tablas), §7.7 (la caché y la historia: ya no «las velas no se graban»), §7.8 (`/api/candles`) y §8.2 (el ajuste a la última sesión);
  - `CLAUDE.md`: las entradas de `store.py`, `candles.py`, `api.py` y `GexChart.tsx`;
  - `GLOSSARY.md`: **caché de velas**, **historia** y **cobertura**.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-26 (ticket 01): Hecho.
  - **Hechos de la spec, comprobados contra TWS** (SPY, TWS paper, `readonly`, clientId 42; también en `docs/SPEC.md` §11.9–11.11). Al primer intento, TWS rechazó todas las peticiones históricas («Error 162 … Trading TWS session is connected from a different IP address»); unos minutos después las sirvió.
    1. **«N D» cuenta sesiones**, no días naturales. `2 D` hasta el lunes 1 dic 2025 trae el viernes 28 nov y el 1 dic, saltándose el fin de semana y Acción de Gracias. `5 D` trae cinco sesiones, del 24 nov al 1 dic. `1 D` un sábado trae la del viernes, y un lunes antes de la apertura, también.
    2. **Sin límite:** `20 D` en 1 min trae 7.800 velas de 20 sesiones en 1,9 s, sin error 162. `1 M` (22 sesiones) tardó 14 s. No hace falta partir la carga en frío.
    3. **Las mismas velas:** en 5 y 15 min, las de una petición de `20 D` coinciden con las de peticiones de `1 D` (234 y 78 velas comparadas en tres sesiones, precios y volumen), la de las 09:30 incluida.
  - **Por el hecho 1,** la carga en frío pide exactamente `20 D`. La carga en caliente pide tantas sesiones como días entre semana hay desde la sesión en que acaba la cobertura (esa incluida): los festivos no se saben de antemano, así que pide alguna de más, sin riesgo.
  - **Backend:**
    - `Store` tiene las tablas `candle` y `candle_cover` de la spec, y `save_candles`, `candles` y `cover`. `cover` devuelve un `Cover`: la primera sesión de la caché (sacada de `candle`, no guardada) y `through`.
    - `CandleCache` en `candles.py`, y `session_candles` desaparece. Además de lo que pide el ticket:
      - Una historia que acaba antes de la primera vela de la caché se pide hasta esa vela, para que la caché no tenga huecos.
      - Una carga en vivo con la cobertura de hace menos de 15 s no pide nada. Sin esto, la segunda de dos cargas a la vez volvía a pedir el hueco nada más acabar la primera, con la misma petición: IB no admite dos peticiones idénticas en menos de 15 s.
      - Si IB responde sin velas (un error o un timeout, que ib_async devuelve igual), la cobertura no avanza.
    - `/api/candles` usa `CandleCache` y sigue con `require_ib()`. `CANDLE_HISTORY_SESSIONS` está en `Config` y en `.env.example`.
  - **Frontend:** `lastSessionLength` en `time.ts` (con `time.test.ts`). `keepCandlesLeft` y, por tanto, `resetView` ajustan solo esas velas.
  - **Pruebas, escritas primero:** 7 por la API (`FakeIB.reqHistoricalDataAsync` devuelve solo las sesiones del rango pedido), 6 del `Store`, 1 de `Config` y 5 en vitest. Pasan 228 del backend y 38 del frontend.
  - **En el navegador** (backend del worktree en el puerto 8010 con una copia de la base, y Vite en el 5180, sin tocar los del usuario):
    - SPY 5m se abre con la sesión del 23 oct del mismo tamaño que antes. Al arrastrar a la izquierda aparecen el 22 y el 21 con su volumen, y ⌥R vuelve.
    - 1m se ajusta igual (390 velas). En 15m, las 26 velas llegan al espaciado máximo (12 px), y la historia llena el hueco que antes quedaba vacío a su izquierda.
    - La sesión del 22 oct se ve con las anteriores.
    - Cargas: en frío, SPY 1m tarda 6,9 s, 5m 0,6 s y 15m 5,0 s, y QQQ 15m, 0,7 s. En caliente, de 8 a 50 ms; volver de QQQ a SPY, 28 ms.
    - Una vez, en la primera carga de la página, la vista salió sin ajustar (todas las velas a 1 px). No se repitió ni al recargar ni con un navegador nuevo, y ⌥R la arregló.
  - **Pendiente:** un ticker con menos de 20 sesiones en IB (recién salido a bolsa) nunca tiene la historia entera, así que cada carga lo vuelve a pedir en frío.
