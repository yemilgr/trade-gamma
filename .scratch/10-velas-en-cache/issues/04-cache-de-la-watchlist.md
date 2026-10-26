# 04 — La watchlist mantiene su caché

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [10 — Velas en caché](../spec.md): "Planificador" y "Datos de IB" (límites). Relacionado: `docs/SPEC.md` §7.4 (planificador).

## Qué construir

Que SPY y QQQ (`GEX_WATCHLIST`) tengan su caché de velas al día en 1m, 5m y 15m aunque nunca se abran, para verlos sin IB.

- El `Scheduler` recibe la `CandleCache` compartida con la API.
- En cada ciclo, después de las fotos de todos los tickers, pone al día (`CandleCache.update`) cada ticker de la watchlist en cada intervalo cuya cobertura no llega al cierre de su última sesión.
  - En horario regular no hace nada.
  - Con la última sesión completa, no vuelve a pedir nada hasta la siguiente.
- Va de un (ticker, intervalo) en otro. Comparte con la API la petición en curso, así que nunca se pide lo mismo a la vez.
- Un fallo de IB con uno es un WARNING y sigue con el resto. `cycle()` no hace nada sin IB, e `interrupt()` cancela también la puesta al día en curso.

## Criterios de aceptación

- [x] Pruebas del planificador (con `Clock`, como en `test_scheduler.py`):
  - fuera de horario, sin clientes, un ciclo pone al día SPY y QQQ en los tres intervalos, y el siguiente ciclo no pide nada a IB;
  - en horario regular no se piden velas para la caché;
  - las fotos del ciclo se toman antes que la caché;
  - un fallo de IB con un ticker deja un WARNING y los demás se ponen al día;
  - `interrupt()` cancela la puesta al día en curso.
- [x] Comprobado con TWS: con el backend en marcha y el dashboard cerrado tras el cierre, QQQ se ve después sin IB en 1m, 5m y 15m.
- [x] Documentación actualizada: `docs/SPEC.md` §7.4 y `CLAUDE.md` (`scheduler.py`).
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-26 (ticket 04): Hecho.
  - **Backend:**
    - `Scheduler` recibe la `CandleCache` de la API. Al final de `cycle()`, después de las fotos, `_update_candles` recorre la watchlist en 1m, 5m y 15m. Fuera de horario, llama a `CandleCache.update` si la cobertura (`Store.cover`) no llega a `Contracts.last_close`. En horario regular no pide nada.
    - `Contracts.last_close(underlying, now)` es el fin de la última sesión cerrada según el `liquidHours`, así que en un día de media sesión es a las 13:00, y no a las 16:00. Sin ninguna cerrada hoy (antes de la apertura, fin de semana o festivo), son las 16:00 ET del último día entre semana. Si se usaran siempre las 16:00, tras una media sesión se pediría «1 D» en cada ciclo hasta las 16:00.
    - `CandleCache.update(symbol, interval)` pone la caché al día hasta ahora, sin devolver nada. Comparte con `candles()` la petición en curso.
    - `CandleCache.abort()`, que `interrupt()` llama junto a `Chain.abort()`, cancela las peticiones en curso. Quien las esperaba recibe un `ConnectionError`. Sin esto, una petición a la que IB nunca contesta (la petición compartida está protegida con `shield`) retenía para siempre el siguiente ciclo, y cualquier carga de ese (ticker, intervalo). Con ib_async real, una desconexión da error a las peticiones pendientes, pero un IB que no contesta no.
    - Una carga de `/api/candles` cortada por `abort()` sirve la caché con un WARNING, como cualquier `ConnectionError` del ticket 02. Si la caché no tiene velas, da 503.
    - Un fallo con un (ticker, intervalo) es un WARNING, y el resto sigue.
  - **Pruebas, escritas primero:** 6 en `test_scheduler.py` y 1 en `test_api.py`:
    - fuera de horario, un ciclo pide «20 D» de SPY y QQQ en los tres intervalos, y el siguiente no pide nada;
    - en horario regular no pide velas;
    - antes de la apertura no pide nada; tras el cierre de una media sesión (13:00), «2 D» una sola vez;
    - las fotos se toman antes que las velas;
    - si IB falla con SPY, se deja un WARNING y QQQ se guarda;
    - `interrupt()` con una petición de velas sin respuesta: el ciclo siguiente se completa;
    - por la API, una carga que espera a IB cuando se cae sirve la caché. Sin `abort()`, se queda colgada.

    La de horario regular pasó a la primera, porque la comprobación entró con la primera prueba. Pasan 242 del backend y 46 del frontend.
  - **Con TWS** (backend del worktree en el puerto 8020, clientId 44, base nueva, sin dashboard; el lunes 26 a las 07:47 ET, antes de la apertura):
    - El primer ciclo tomó las fotos `frozen` de SPY y QQQ, y después guardó los dos en 1m, 5m y 15m: 20 sesiones (del 28 sep al 23 oct), con 7.800, 1.560 y 520 velas.
    - Ese primer ciclo duró 142 s, y se dejó el WARNING de siempre.
    - El ciclo siguiente no tocó la cobertura: no pidió nada.
    - **Sin IB, en el navegador** (tras rebasar sobre el ticket 02): backend en el 8020 con `IB_HOST=127.0.0.2` y esa misma base, y Vite en el 5181.
      - QQQ se ve en 1m, 5m y 15m: 20 sesiones cada uno (7.800, 1.560 y 520 velas), con su volumen, el último perfil grabado y el aviso «velas guardadas · hasta 23 oct, 16:00».
      - Los únicos errores de la consola son los 503 de `/api/session`, que necesita IB.
