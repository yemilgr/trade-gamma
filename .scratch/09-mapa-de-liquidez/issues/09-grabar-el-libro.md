# 09 — Grabar el libro

Status: ready-for-agent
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

- [ ] Pruebas del `Store`: grabar y leer las muestras de una sesión, con sus niveles intactos, sin mezclar tickers ni sesiones.
- [ ] Pruebas por la API: las muestras enviadas por `/ws` se leen después por `GET /api/liquidity`, también con IB desconectado; sin grabaciones, `samples` vacío.
- [ ] Comprobado en el navegador:
  - recargar a media sesión mantiene el mapa;
  - una sesión pasada con grabación lo enseña.

  Si falta el Level II o el mercado está cerrado, se anota en Comments como pendiente.
- [ ] La medida del hecho 7, en Comments.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: §7.6 (la tabla y su tamaño) y §7.8 (`samples`);
  - `CLAUDE.md`.
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
