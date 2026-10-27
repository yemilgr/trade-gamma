# 06 — Watchlist de liquidez

Status: resolved
Blocked by: 05

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md), y **watchlist de liquidez** (spec, Notas). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Backend: liquidez" (cuándo hay flujo) y "Configuración".

## Qué construir

SPY y QQQ se graban de la apertura al cierre aunque no haya ningún dashboard abierto, así que al abrirlo a media mañana se ven sus burbujas desde las 09:30.

- **`LIQ_WATCHLIST`** en `backend/.env` (y en `.env.example`), por defecto `SPY,QQQ`. Si está vacía, solo se toma la liquidez del ticker cargado. Un índice en la lista se ignora con un WARNING.
- **Ciclo de vida, siguiendo el `market` del scheduler** (horario regular de SPY, con festivos y medias sesiones):
  - Al abrir el mercado, cada ticker de la watchlist abre su flujo de liquidez, sin clientes, y lo graba.
  - Si el backend arranca con el mercado abierto, los abre en ese momento.
  - Al cerrar el mercado se cancelan todos los flujos, también los de los tickers cargados.
- **Compartido:**
  - Un ticker de la watchlist con clientes usa su mismo flujo: no abre una segunda suscripción ni una segunda línea de Level 1 (la línea compartida del ticket 01 la mantiene abierta el flujo).
  - Cuando se va el último cliente, el flujo sigue.
  - Para un ticker fuera de la watchlist todo sigue como en 02: se cancela con su último cliente.
- **Ticker activo:** que el flujo de la watchlist use la línea no hace activo al ticker. El ciclo del GEX solo lo cuenta por estar en `GEX_WATCHLIST` o tener clientes.

## Criterios de aceptación

- [x] Pruebas por la API, con el reloj inyectado:
  - con el mercado abierto y ningún cliente, la watchlist pide sus operaciones y graba sus grupos;
  - fuera de horario no se pide nada;
  - al abrir el mercado se abren los flujos, y al cerrarlo se cancelan todos;
  - si el backend arranca con el mercado abierto, se abren enseguida;
  - un cliente de SPY (en la watchlist) no abre otra suscripción ni otra línea, y al irse no cancela nada;
  - un cliente de AAPL (fuera de ella) abre su flujo y lo cancela al irse;
  - con `LIQ_WATCHLIST` vacía no se abre ningún flujo sin clientes;
  - un índice en la lista se ignora.
- [x] Las pruebas del scheduler siguen pasando: el flujo de la watchlist no cambia `active()`.
- [x] Documentación actualizada:
  - `docs/SPEC.md` §5 (la variable) y §6 (comportamiento);
  - `.env.example`;
  - `CLAUDE.md`.
- [x] Pasa `uv run pytest`.

## Comments

Resolved. `LIQ_WATCHLIST` (`Config.liq_watchlist`) wired into `Subscriptions(liq_watchlist=...)`; tests in `backend/tests/test_liquidity_watchlist.py` and `test_config.py`; `docs/SPEC.md` §5 and §7.10, `.env.example` and `CLAUDE.md` updated; `uv run pytest` passes. Pending with TWS: seeing SPY and QQQ record from 09:30 with no dashboard open (only done against the fake `ib_async.IB`).
