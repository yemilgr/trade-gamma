# 02 — Búsqueda en IB

Status: resolved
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

- [x] `FakeIB` tiene `reqMatchingSymbolsAsync`, con resultados configurables por prueba. Pruebas por la API (`TestClient`):
  - solo pasan los `STK` en USD con `OPT`: quedan fuera un `STK` sin opciones, uno en otra moneda, un `IND` y un `FUT`;
  - el nombre es la `description` y el mercado el `primaryExchange`;
  - un símbolo repetido sale una vez;
  - `SP` trae SPX delante de los resultados de IB, y `r` trae RUT;
  - `q` vacío o solo espacios devuelve `[]` sin preguntar a IB;
  - IB desconectado da 503 `{"error"}`, y una búsqueda sin respuesta (`None`) también;
  - con dos búsquedas a la vez, IB nunca tiene más de una en curso.
- [x] Pruebas de `rows` con búsqueda:
  - RESULTADOS sin repetir los recientes;
  - "buscando…";
  - un fallo, sin perder los recientes;
  - la sección no aparece con `done` y ningún resultado.
- [x] Comprobado con IB:
  - `apple` encuentra AAPL con su nombre;
  - `spx` encuentra el índice;
  - elegir un resultado lo deja en recientes con nombre y mercado;
  - escribir deprisa no deja resultados de una consulta vieja;
  - con IB caído se ve el aviso y los recientes siguen ahí.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: la API (el endpoint nuevo) y el apartado del lanzador;
  - `CLAUDE.md`: el módulo de búsqueda, y el endpoint en `api.py`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-24 (ticket 02): Hecho.
  - **Backend:**
    - `search.py` tiene `Search.find(query)`, que devuelve una lista de `Match`.
    - `GET /api/search?q=` está en `api.py`. Un `q` vacío devuelve `[]` también con IB caído.
    - Los nombres de los índices son un campo nuevo, `name`, en el `INDICES` de `contracts.py`.
    - Las tres rutas que necesitan IB comparten ahora `require_ib()`.
    - 8 pruebas por la API. `FakeIB` gana `reqMatchingSymbolsAsync`, con `matching_symbols` (`None` cuando IB no responde), `symbol_searches`, `search_seconds` y `most_searches_in_flight`.
    - La prueba de concurrencia lanza dos peticiones desde dos hilos (`ThreadPoolExecutor`).
  - **Frontend:**
    - `rows(query, recents, search)` recibe el `SearchState`: `idle`, `pending`, `failed` o `done`.
    - RESULTADOS (n) excluye los recientes que se muestran. Si no hay resultados, muestra el aviso "buscando…" o el del fallo.
    - `move` e `initialSelection` se saltan los avisos.
    - `TickerLauncher` pregunta 250 ms después de la última tecla y solo muestra la respuesta de lo escrito ahora.
    - Un 503 dice "sin búsqueda: IB desconectado o sin respuesta".
    - Un nombre o un mercado que IB deja en blanco cuentan como ninguno.
    - 24 pruebas de vitest.
  - **Además del ticket:** un reciente sin nombre toma el de IB cuando la búsqueda lo encuentra. Si no, SPY y QQQ, que se cargaron escribiéndolos, nunca tendrían nombre, porque su resultado se descarta por estar ya en RECIENTES.
  - **Revisión de código:** arreglados:
    - el `q` vacío con IB caído daba 503;
    - el aviso de fallo salía en inglés;
    - el nombre en blanco se guardaba como `""`;
    - una prueba estaba en el `describe` que no tocaba;
    - nombres: `Search.find` y `SearchState`;
    - `reasonOf` compartido entre `App` y el lanzador;
    - `CLAUDE.md` y `docs/SPEC.md` al día.
  - **Sin cambiar:** "buscando…" sale también durante los 250 ms de espera, antes de pedir nada.
  - **Comprobado con IB** (TWS, mercado cerrado), con los servidores reiniciados con `./app.sh restart --no-open`:
    - `apple` da AAPL ("APPLE INC", NASDAQ), APLE y AAPX;
    - `spx` da SPX (índice, "S&P 500") el primero y luego SPXC, SPXL…;
    - `qqq` muestra QQQ en RECIENTES con su nombre de IB y 12 resultados más;
    - Enter guarda QQQ en recientes como "INVESCO QQQ TRUST SERIES 1", NASDAQ;
    - con la respuesta de `n` retrasada 1,5 s y `nv` escrito antes, solo se ven los resultados de `nv`;
    - con un 503 simulado (`fetch` parcheado en el navegador) se ve el aviso, y los recientes y "cargar «NVD»" siguen ahí.
  - **Sin comprobar:** con IB caído de verdad (no desconecté TWS).
  - **Pasan** `uv run pytest` (213), `npm test` (24), `npm run typecheck` y `npm run lint`.
