# 08 — Grabación de fotos en SQLite

Status: ready-for-agent
Blocked by: 07

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.4, §7.6 y §7.8 (`/api/sessions` y `?snapshot=`). Vocabulario: SPEC §2.

## Qué construir

- **Grabación.** Cada foto que produce el ciclo se graba en SQLite con los datos crudos de cada contrato. Esto vale para los tickers de la watchlist (`GEX_WATCHLIST`) y para los activos.
- **Perfil desde lo grabado.** El perfil que se sirve se calcula a partir de lo grabado, así que un cambio de fórmula se aplica también a todo el historial.
- **Watchlist sin UI.** Los tickers de la watchlist entran en el ciclo aunque no haya ninguna UI abierta.
- **Sesiones.** `GET /api/sessions/{symbol}` lista las fechas que tienen grabaciones.

## Criterios de aceptación

- [ ] El esquema es el de §7.6. Los contratos descartados se graban con gamma `NULL`.
- [ ] Las escrituras no bloquean el bucle asyncio.
- [ ] La watchlist entra en el ciclo durante el horario regular sin necesidad de una UI.
- [ ] `GET /api/profile/{symbol}?snapshot=latest|<id>` sirve el perfil calculado desde lo grabado.
- [ ] La base de datos va en `GEX_DB_PATH`, y su carpeta se crea si no existe.
- [ ] Hay tests que cubren: grabar y leer una foto; que el perfil calculado desde lo grabado sea igual al calculado en vivo; y la lista de sesiones.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
