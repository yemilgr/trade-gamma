# 05 — Grabar las burbujas

Status: resolved
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Grabación", "API" (`GET /api/liquidity`) y "Frontend" (datos). Relacionado: `docs/SPEC.md` §7.6 (persistencia) y §8.3 (modos de vista).

## Qué construir

Que las burbujas sobrevivan a una recarga y se vean en las sesiones pasadas.

- **Grabación:** los grupos que cierra el flujo de un ticker se graban en una tabla nueva del `Store` (ticker, sesión en fecha ET, segundo, lado, tipo de mercado, precio medio, volumen y número de operaciones).
  - Solo en horario regular, lo mismo que se envía.
  - Las escrituras van por `asyncio.to_thread`, como las de las fotos.
  - La tabla se crea en el primer uso.
- **`GET /api/liquidity/{symbol}?date=YYYY-MM-DD`:** lo grabado de esa sesión (la de hoy si no hay `date`), sin pedir nada a IB.
  - Respuesta: `{"symbol", "session_date", "samples": [], "groups": [...]}`. `samples` queda vacío hasta el ticket 09.
  - Sin grabaciones, o en un índice, listas vacías, no un 404.
  - Una `date` mal escrita es un 400, como en `/api/candles`.
  - La respuesta va comprimida (gzip).
- **Frontend:**
  - Al cargar un ticker o una sesión (no al cambiar de intervalo) se pide `/api/liquidity`.
  - En la vista en vivo, los grupos que llegan por WebSocket se juntan con los de REST por `time`, `side` y `venue`, sin duplicados. Los que llegan mientras REST responde se guardan y se juntan después.
  - Una sesión pasada solo usa REST.
  - Un perfil pasado de la sesión de hoy enseña los de toda la sesión y sigue recibiendo en vivo, como las velas.
  - El umbral del 1 % se calcula sobre todos los grupos de la sesión, así que al recargar se ven las mismas burbujas que antes.

## Criterios de aceptación

- [x] Pruebas del `Store`: grabar y leer los grupos de una sesión, y que no se mezclan los de otro ticker ni los de otra sesión.
- [x] Pruebas por la API:
  - los grupos que se envían por `/ws` con el mercado abierto se pueden leer después por `GET /api/liquidity`, también con IB desconectado;
  - `date` elige la sesión, y sin `date` es la de hoy;
  - sin grabaciones, listas vacías;
  - una `date` inválida es un 400.
- [ ] Comprobado en el navegador:
  - recargar a media sesión mantiene las burbujas;
  - una sesión pasada con grabación las enseña;
  - cambiar de intervalo no pide `/api/liquidity`.

  Si el mercado está cerrado, se anota en Comments como pendiente.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: la tabla en §7.6 y el endpoint en §7.8;
  - `CLAUDE.md`: las entradas de la API y de `store.py`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

Hecho. Backend: `Store.save_trade_groups` / `trade_groups` (tabla `trade_group`, §7.6), `Subscriptions(store=…)` graba cada grupo que cierra `TradesStream` (callback `record`, tarea en segundo plano encadenada para mantener el orden), `GET /api/liquidity/{symbol}?date=` y `GZipMiddleware` (mínimo 500 bytes) en `api.py`. Frontend: `fetchGroups`, `mergeGroups` (con vitest) y en `App` los grupos de REST (al cambiar ticker o sesión, y al volver IB/backend, no al cambiar de intervalo) juntos con los de `/ws`. Docs: SPEC §7.6, §7.8, §7.10 y CLAUDE.md. `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.

Nota: una `date` mal escrita da 400 como pide el ticket (`/api/candles` da 422, por la validación de FastAPI); aquí se valida a mano para el 400.

Pendiente (necesita TWS y el mercado abierto, no se ha hecho): comprobado en el navegador: recargar a media sesión mantiene las burbujas, una sesión pasada con grabación las enseña, y cambiar de intervalo no pide `/api/liquidity`.
