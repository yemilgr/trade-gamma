# 09 — Grabar el libro

Status: resolved
Blocked by: 05, 07

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Grabación", "API" (`GET /api/liquidity`) y "Frontend" (datos).

## Qué construir

Que el mapa sobreviva a una recarga y se vea en las sesiones pasadas, como las burbujas en el 05.

- **Grabación:** cada muestra se graba en una tabla nueva del `Store`: una fila por muestra, con su ticker, su sesión (fecha ET), su hora (segundos Unix) y sus niveles (bids y asks) comprimidos.
  - Solo en horario regular.
  - Por `asyncio.to_thread`.
  - La tabla se crea en el primer uso.
- **`GET /api/liquidity`** llena `samples` con las muestras grabadas de la sesión, en orden.
- **Frontend:**
  - Las muestras de REST se juntan con las del WebSocket por `time`, sin duplicados, como los grupos.
  - El mapa se ve al recargar, en las sesiones pasadas y en un perfil pasado.
- **Medir** (hecho 7 de la spec), con un día real de SPY:
  - cuánto ocupa en la base de datos;
  - cuánto pesa y cuánto tarda `/api/liquidity`.

  Si pasa de unos 20 MB al día por ticker, o de unos 2 s de carga, se anota en Comments con una propuesta (menos filas, más segundos entre muestras, recortar por precio), sin cambiarlo.

## Criterios de aceptación

- [x] Pruebas del `Store`: grabar y leer las muestras de una sesión, con sus niveles intactos, sin mezclar tickers ni sesiones.
- [x] Pruebas por la API: las muestras enviadas por `/ws` se leen después por `GET /api/liquidity`, también con IB desconectado; sin grabaciones, `samples` vacío.
- [ ] Comprobado en el navegador:
  - recargar a media sesión mantiene el mapa;
  - una sesión pasada con grabación lo enseña.

  Si falta el Level II o el mercado está cerrado, se anota en Comments como pendiente.
- [x] La medida del hecho 7, en Comments.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §7.6 (la tabla y su tamaño) y §7.8 (`samples`);
  - `CLAUDE.md`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- Hecho. Backend: `Store.save_book_samples` / `book_samples` (tabla `book_sample`: ticker, sesión ET, hora Unix y niveles como JSON comprimido con zlib), `BookStream(record=…)` y `Subscriptions._record_sample` (misma cadena de escrituras en segundo plano que los grupos, `to_thread`), y `GET /api/liquidity` llena `samples`. Frontend: `fetchLiquidity` (grupos y muestras), `mergeSamples` (por `time`, con vitest) y `App` junta las muestras de REST con las de `/ws`, también en sesiones pasadas y perfiles pasados. Docs: SPEC §7.6, §7.8, §7.10 y CLAUDE.md. Pasan `uv run pytest` (305), `npm run typecheck`, `npm run lint` y `npm test`.
- Hecho 7, medida **sintética** (no es un día real): 11.700 muestras (2 s x 6,5 h), 50 niveles por lado, precios con paso de un céntimo y tamaños al azar. Base de datos: 5,2 MB. Leer la sesión del `Store`: 0,5 s (escribir todo de una vez: 0,5 s). JSON de `samples`: 19 MB; gzip: 2,4 MB. Por debajo de los umbrales (20 MB/día, 2 s), pero el JSON sin comprimir de 19 MB se parsea en el navegador, algo que no se midió. **Pendiente la medida con un día real de SPY** (base de datos, peso y tiempo de `/api/liquidity`); si pasa de los umbrales, proponer menos filas, más segundos entre muestras o recortar por precio.
- **Pendiente** (sin navegador, TWS ni Level II): comprobar que recargar a media sesión mantiene el mapa y que una sesión pasada con grabación lo enseña.
