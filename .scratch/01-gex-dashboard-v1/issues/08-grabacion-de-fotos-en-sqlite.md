# 08 — Grabación de fotos en SQLite

Status: resolved
Blocked by: 07

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.4, §7.6 y §7.8 (`/api/sessions` y `?snapshot=`). Vocabulario: SPEC §2.

## Qué construir

- **Grabación.** Cada foto que produce el ciclo se graba en SQLite con los datos crudos de cada contrato. Esto vale para los tickers de la watchlist (`GEX_WATCHLIST`) y para los activos.
- **Perfil desde lo grabado.** El perfil que se sirve se calcula a partir de lo grabado, así que un cambio de fórmula se aplica también a todo el historial.
- **Watchlist sin UI.** Los tickers de la watchlist entran en el ciclo aunque no haya ninguna UI abierta.
- **Sesiones.** `GET /api/sessions/{symbol}` lista las fechas que tienen grabaciones.

## Criterios de aceptación

- [x] El esquema es el de §7.6. Los contratos descartados se graban con gamma `NULL`.
- [x] Las escrituras no bloquean el bucle asyncio.
- [x] La watchlist entra en el ciclo durante el horario regular sin necesidad de una UI.
- [x] `GET /api/profile/{symbol}?snapshot=latest|<id>` sirve el perfil calculado desde lo grabado.
- [x] La base de datos va en `GEX_DB_PATH`, y su carpeta se crea si no existe.
- [x] Hay tests que cubren: grabar y leer una foto; que el perfil calculado desde lo grabado sea igual al calculado en vivo; y la lista de sesiones.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Hecho. `store.py` graba y lee fotos con el esquema de §7.6 (`sqlite3` en `asyncio.to_thread`, una conexión por llamada); el `Scheduler` graba cada foto de la watchlist y de los activos antes de enviar el `profile`, que ya lleva el `snapshot_id`. `GET /api/profile/{symbol}?snapshot=latest|<id>` y `GET /api/sessions/{symbol}` se sirven de lo grabado, sin IB.
  - Un ticker de la watchlist no se deja de esperar cuando se va su último cliente (a diferencia de uno solo activo): hay que grabarlo igual.
  - Sin `?snapshot=`, el perfil sigue siendo una foto nueva y no se graba: lo graba el ciclo.
  - Tests escritos primero, en `Store`, `Scheduler`, la API y `Config`.
