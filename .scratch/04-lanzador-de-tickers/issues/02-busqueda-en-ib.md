# 02 — Búsqueda en IB

Status: ready-for-agent
Blocked by: 01

Spec: [spec.md](../spec.md), historias 25–33 y 48, y "Decisiones de implementación" (Backend: búsqueda, API, y en el frontend `rows`, recientes guardados y lanzador: búsqueda). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

Al escribir en el **lanzador**, aparecen los tickers de IB que coinciden por símbolo o por nombre, pero solo los que el dashboard sabe perfilar.

- **Backend.** Un módulo de búsqueda, `search(query) -> list[Match]`, sobre `reqMatchingSymbolsAsync`. `Match` es `{symbol, name, kind, exchange}`.
  - Solo pasan los contratos `STK` en USD con `OPT` en `derivativeSecTypes`, sin repetir el símbolo. El nombre es `Contract.description`, y el mercado, `primaryExchange`.
  - Delante, en el orden de `INDICES`, van los índices cuyo símbolo empieza por lo escrito (sin distinguir mayúsculas), con su nombre fijo y `kind` `"index"`.
  - Lo escrito se recorta. Si queda vacío, la respuesta es `[]` sin preguntar a IB.
  - Hay una sola petición a IB a la vez: las demás esperan su turno.
  - IB desconectado, o sin respuesta (ib_async devuelve `None`), es un `ConnectionError`.
- **API.** `GET /api/search?q=` devuelve `200 [{"symbol", "name", "kind", "exchange"}, …]`, o `503 {"error"}` con un `ConnectionError`.
- **Lanzador.**
  - Pregunta a `/api/search` 250 ms después de la última tecla y descarta una respuesta si lo escrito ya cambió.
  - Añade la sección RESULTADOS (n) bajo RECIENTES, sin los símbolos que ya están en RECIENTES. Mientras IB responde muestra "buscando…". Si la búsqueda falla, avisa en la sección (IB desconectado, o el motivo) y los recientes y "cargar «XYZ»" siguen ahí.
  - La selección vuelve a `initialSelection` con cada respuesta.
- **Recientes con nombre.** El reciente guarda el nombre, el tipo y el mercado de la fila elegida. Un ticker cargado con "cargar «XYZ»" conserva el nombre que ya tuviera.

## Criterios de aceptación

- [ ] `FakeIB` tiene `reqMatchingSymbolsAsync`, con resultados configurables por prueba. Pruebas por la API (`TestClient`):
  - solo pasan los `STK` en USD con `OPT`: quedan fuera un `STK` sin opciones, uno en otra moneda, un `IND` y un `FUT`;
  - el nombre es la `description` y el mercado el `primaryExchange`;
  - un símbolo repetido sale una vez;
  - `SP` trae SPX delante de los resultados de IB, y `r` trae RUT;
  - `q` vacío o solo espacios devuelve `[]` sin preguntar a IB;
  - IB desconectado da 503 `{"error"}`, y una búsqueda sin respuesta (`None`) también;
  - con dos búsquedas a la vez, IB nunca tiene más de una en curso.
- [ ] Pruebas de `rows` con búsqueda:
  - RESULTADOS sin repetir los recientes;
  - "buscando…";
  - un fallo, sin perder los recientes;
  - la sección no aparece con `done` y ningún resultado.
- [ ] Comprobado con IB:
  - `apple` encuentra AAPL con su nombre;
  - `spx` encuentra el índice;
  - elegir un resultado lo deja en recientes con nombre y mercado;
  - escribir deprisa no deja resultados de una consulta vieja;
  - con IB caído se ve el aviso y los recientes siguen ahí.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: la API (el endpoint nuevo) y el apartado del lanzador;
  - `CLAUDE.md`: el módulo de búsqueda, y el endpoint en `api.py`.
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
