# 04 — Lanzador de tickers

Fecha: 2026-10-24 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**lanzador**, **ticker reciente**). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza con cada ticket (§8.1: el ticker deja de ser texto libre en la barra superior). Referencia visual: la captura de la sesión de diseño (lanzador de otra plataforma: buscador arriba, RECENT y RESULTS, pie con atajos).

## Problema

Hoy el ticker se cambia en un campo de texto de la barra superior: hay que saber el símbolo exacto, borrar el anterior, escribirlo y pulsar Enter. No hay forma de buscar por nombre ("apple"), de saber si un símbolo existe y tiene opciones antes de cargarlo, ni de volver rápido a los tickers que ya se miraron. Para saltar entre SPY, QQQ y un par de acciones durante la sesión, eso son muchas teclas y muchos errores ("ticker desconocido").

## Solución

Un **lanzador**: con ⌘K (Ctrl+K fuera de Mac), desde cualquier parte de la página, se abre una ventana flotante centrada con un campo de búsqueda. Vacío, muestra los **tickers recientes**, cada uno con su icono, símbolo, nombre y una etiqueta (`índice` o el mercado principal). Al escribir, filtra los recientes y busca en IB los tickers que coinciden por símbolo o por nombre, solo los que el dashboard sabe perfilar (acciones y ETFs de EE. UU. con opciones, y SPX, NDX y RUT). Con ↑/↓ se elige, con Enter se carga y la ventana se cierra, volviendo a la vista en vivo como hoy. Esc o un clic fuera la cierran sin cambiar nada. El campo de texto de la barra superior se sustituye por un botón con el ticker actual y la pista `⌘K`, que abre el lanzador.

## Historias de usuario

1. Como trader, quiero abrir el lanzador con ⌘K desde cualquier parte de la página, para cambiar de ticker sin buscar el campo con el ratón.
2. Como trader en Windows o Linux, quiero que Ctrl+K haga lo mismo, para no depender de un Mac.
3. Como trader, quiero que ⌘K abra el lanzador aunque el foco esté en otro control (el selector de sesión, de perfil, de velas), para no tener que hacer clic fuera antes.
4. Como trader, quiero que ⌘K no abra la barra de búsqueda del navegador, para que el atajo sea solo del dashboard.
5. Como trader, quiero que ⌘K con el lanzador abierto lo cierre, para usar el mismo atajo en los dos sentidos.
6. Como trader, quiero que Esc cierre el lanzador sin cambiar de ticker, para arrepentirme sin consecuencias.
7. Como trader, quiero que un clic fuera de la ventana la cierre sin cambiar de ticker, para descartarla con el ratón.
8. Como trader, quiero ver en la barra superior un botón con el ticker cargado y la pista `⌘K`, para saber qué ticker miro y cómo cambiarlo.
9. Como trader, quiero que un clic en ese botón abra el lanzador, para cambiar de ticker sin teclado.
10. Como trader, quiero que el campo de búsqueda tenga el foco al abrir, para escribir directamente.
11. Como trader, quiero que el campo empiece vacío cada vez, para no tener que borrar la búsqueda anterior.
12. Como trader, quiero ver, con el campo vacío, mis tickers recientes, el último primero, para volver a uno con dos teclas.
13. Como trader, quiero que con el campo vacío esté seleccionado el primer reciente (el ticker cargado), para que ⌘K, Enter vuelva a la vista en vivo del ticker que miro.
14. Como trader, quiero que cada fila muestre el icono del ticker, para reconocerlo de un vistazo.
15. Como trader, quiero que cada fila muestre el símbolo y el nombre (p. ej. `AAPL` · Apple Inc), para no confundir símbolos parecidos.
16. Como trader, quiero que una fila muestre `índice` en SPX, NDX y RUT y el mercado principal (`NASDAQ`, `ARCA`, `NYSE`…) en el resto, para distinguir un índice de un ETF o de una acción.
17. Como trader, quiero que los índices tengan un icono propio (`500`, `100`, `2000`), para reconocerlos aunque no tengan logo.
18. Como trader, quiero que un ticker sin logo tenga un monograma con sus letras y un color fijo, para que la lista no tenga huecos y cada ticker se vea siempre igual.
19. Como trader, quiero que solo cuenten como recientes los tickers que cargaron bien, para que un error al escribir no ensucie la lista.
20. Como trader, quiero que un ticker cargado otra vez suba al primer puesto sin repetirse, para que la lista refleje el orden real de uso.
21. Como trader, quiero como mucho 8 recientes, para que la lista quepa sin scroll.
22. Como trader, quiero que los recientes sigan al recargar la página o reiniciar el dashboard, para no perderlos cada vez.
23. Como trader, quiero que el dashboard funcione igual si el navegador no deja guardar los recientes (ventana privada), aunque la lista empiece vacía, para que eso nunca rompa la página.
24. Como trader, quiero escribir parte del símbolo (`AA`) y ver los recientes que coinciden, al instante, para no esperar a IB por lo que ya conozco.
25. Como trader, quiero escribir parte del nombre (`apple`) y encontrar el ticker, para no tener que saber el símbolo.
26. Como trader, quiero ver los resultados de IB en una sección RESULTADOS (n) bajo RECIENTES, para distinguir lo que ya usé de lo nuevo.
27. Como trader, quiero que un ticker que ya está en RECIENTES no se repita en RESULTADOS, para no ver dos veces la misma fila.
28. Como trader, quiero que en los resultados solo salgan acciones y ETFs de EE. UU. con opciones, y SPX, NDX y RUT, para no elegir algo que el dashboard no sabe perfilar.
29. Como trader, quiero que SPX, NDX y RUT salgan al escribir su símbolo aunque IB no los devuelva como acción, para encontrar los índices igual que el resto.
30. Como trader, quiero que la búsqueda no pregunte a IB en cada tecla sino cuando paro de escribir, para no saturar la conexión.
31. Como trader, quiero que la respuesta de una búsqueda vieja nunca sustituya a la de la última, para que lo que veo corresponda a lo que escribí.
32. Como trader, quiero ver "buscando…" mientras IB responde, para saber que la búsqueda está en marcha.
33. Como trader, quiero ver un aviso en RESULTADOS si IB está desconectado o la búsqueda falla, sin que desaparezcan los recientes, para seguir pudiendo cambiar a uno de ellos.
34. Como trader, quiero una fila "cargar «XYZ»" cuando lo escrito no es el símbolo de ninguna fila, para cargar un ticker aunque la búsqueda no lo encuentre o IB esté caído.
35. Como trader, quiero que, al escribir un símbolo exacto que está en la lista, quede seleccionada su fila, para que escribir `QQQ` y Enter cargue QQQ.
36. Como trader, quiero que, si no hay símbolo exacto, quede seleccionada la primera fila, para que Enter haga siempre algo razonable.
37. Como trader, quiero mover la selección con ↑/↓, saltando las cabeceras de sección, para recorrer las filas sin ratón.
38. Como trader, quiero que la selección no dé la vuelta al pasar de la última fila o de la primera, para no perderme en la lista.
39. Como trader, quiero que la fila seleccionada se vea resaltada (fondo y barra a la izquierda, como en la referencia) y entre en la vista al moverme, para saber siempre qué cargará Enter.
40. Como trader, quiero que pasar el ratón por una fila la seleccione y un clic la cargue, para usar el lanzador con el ratón.
41. Como trader, quiero que Enter cargue la fila seleccionada y cierre la ventana, para cambiar de ticker en un paso.
42. Como trader, quiero que cargar un ticker desde el lanzador vuelva a la vista en vivo (la última sesión y el último perfil), igual que hoy con Enter en el campo, para no quedarme en una sesión pasada de otro ticker.
43. Como trader, quiero que cargar el mismo ticker que ya miro recargue su perfil y vuelva a la vista en vivo, para tener un atajo de "volver al ahora".
44. Como trader, quiero que, si un ticker no carga (desconocido, sin permisos), el error salga en la barra superior como hoy y no entre en recientes, para entender qué pasó.
45. Como trader, quiero que el foco vuelva a donde estaba al cerrar el lanzador, para seguir con lo que hacía.
46. Como trader, quiero un pie con `↑↓ navegar · Enter cargar · Esc cerrar`, para recordar los atajos.
47. Como trader, quiero que el lanzador esté en español, como el resto del dashboard ("Buscar ticker…", RECIENTES, RESULTADOS), para que la interfaz sea coherente.
48. Como trader, quiero que el nombre de un reciente se conserve aunque lo vuelva a cargar escribiéndolo a mano, para no perder lo que la búsqueda ya me dio.
49. Como trader, quiero que el lanzador quepa en una pantalla estrecha (ancho de móvil o ventana a media pantalla), para usarlo junto a otra ventana.
50. Como usuario de lector de pantalla, quiero que el lanzador sea un diálogo con un combobox y una lista accesibles, para saber qué fila está seleccionada.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Buscar en IB (`reqMatchingSymbols`) desde el backend | Solo recientes y watchlist; una lista estática en el frontend | Da nombres reales y descubre tickers; una lista estática hay que mantenerla |
| Logo de un CDN público por símbolo, monograma si falla | Solo monograma; logos en el repo | Es lo que pide la referencia, sin mantener ficheros; el monograma cubre índices y tickers sin logo |
| Filas sin datos de mercado (precio, % del día, IV) | Precio y % como en la referencia | Una línea de IB por fila, y un `reqTickers` sobre el ticker cargado le quitaría el request id a su `SpotStream` |
| Etiqueta `índice` o mercado principal | `ETF` / `acción` / `índice` | `reqMatchingSymbols` da `STK` para los dos; distinguirlos pide un `reqContractDetails` por resultado (`stockType`). Un ETF se reconoce casi siempre por `ARCA` |
| Recientes en el almacenamiento del navegador, 8, solo los que cargaron bien | En el backend (SQLite) | Dashboard local de un solo usuario; no hace falta compartirlos entre navegadores |
| El botón con el ticker sustituye al campo de texto | Mantener el campo y añadir el lanzador | Una sola forma de cambiar de ticker |
| Solo acciones y ETFs de EE. UU. con opciones, y los tres índices | Todo lo que devuelva IB, futuros incluidos | Es lo que el backend sabe resolver: un `VIX` índice se resolvería como `Stock('VIX')`, y no hay soporte de futuros |

### Backend: búsqueda (módulo nuevo)

- Un módulo de búsqueda sobre la conexión de IB, con una operación `search(query) -> list[Match]`. `Match` es `{symbol, name, kind, exchange}`: `kind` es `"stock"` (acción o ETF) o `"index"`; `exchange`, el `primaryExchange` del contrato (el de `INDICES` en un índice).
- Pide `reqMatchingSymbolsAsync(query)` y se queda con los `ContractDescription` cuyo contrato es `secType` `STK`, `currency` `USD` y tiene `OPT` en `derivativeSecTypes`; sin repetir símbolo (se queda con el primero). El nombre es `Contract.description`.
- Delante, en el orden de `INDICES`, los índices cuyo símbolo empieza por lo escrito (sin distinguir mayúsculas), con su nombre fijo (S&P 500, Nasdaq 100, Russell 2000). Un índice que IB devuelva como `IND` ya queda fuera por el filtro, así que no se repite.
- Lo escrito se recorta; vacío, devuelve `[]` sin preguntar a IB.
- Una sola petición a IB a la vez (IB no admite otra hasta que responde la anterior): las que llegan mientras hay una en curso esperan su turno.
- IB desconectado: `ConnectionError`. ib_async devuelve `None` si IB no responde en 4 s: también es un `ConnectionError` ("IB no respondió a la búsqueda").
- La búsqueda no pasa por `Contracts.underlying` (no cualifica cada resultado): el filtro basta, y cargar el ticker ya da el 404 si hiciera falta.

### API

- `GET /api/search?q=<texto>` → `200 [{"symbol", "name", "kind", "exchange"}, …]`, en el orden de arriba. Sin `q` o vacío, `[]`.
- Un `ConnectionError` es un `503 {"error"}`, como el resto de la API.

### Frontend

- **API**: `fetchSearch(query)` y el tipo del resultado (`SearchMatch`).
- **Modelo del lanzador** (módulo puro, sin React ni DOM; el único seam de pruebas del frontend):
  - `Recent` = `{symbol, name | null, kind, exchange | null}`.
  - `remember(recents, entry) -> recents`: la entrada al frente, sin duplicados por símbolo, como mucho 8. Si la entrada no trae nombre (o mercado) y el reciente anterior del mismo símbolo sí, lo conserva.
  - `rows(query, recents, search) -> Row[]`: `search` es el estado de la búsqueda (`idle`, `pending`, `failed` con su motivo, o `done` con sus resultados). Con la consulta vacía, la sección RECIENTES con todos. Con texto: RECIENTES filtrados (el símbolo empieza por lo escrito o el nombre lo contiene, sin distinguir mayúsculas), RESULTADOS (n) sin los símbolos ya en RECIENTES (o "buscando…" / el aviso de fallo), y al final "cargar «XYZ»" (lo escrito en mayúsculas) si no es el símbolo de ninguna fila. Una sección vacía no se muestra, salvo RESULTADOS mientras busca o con fallo.
  - `initialSelection(query, rows)`: la fila cuyo símbolo es exactamente lo escrito, o si no la primera seleccionable.
  - `move(rows, selected, ±1)`: la siguiente o anterior fila seleccionable, saltando cabeceras, sin dar la vuelta.
- **Recientes guardados**: en `localStorage` bajo una clave del proyecto; cada lectura y escritura en `try/catch`, y una lectura que falla o no se entiende es una lista vacía. Se añade un reciente cuando las velas de un ticker cargan bien (el `loaded` de `App` pasa a un símbolo). Su nombre, tipo y mercado son los de la fila elegida en el lanzador; si se cargó con "cargar «XYZ»", `name` `null` y `kind` `"stock"` (o `"index"` si es uno de los tres), y `remember` conserva el nombre que ya tuviera. El ticker inicial (SPY) también entra al cargar.
- **Icono** (componente): los índices, un monograma fijo (`500` para SPX, `100` para NDX, `2000` para RUT). El resto, el logo de `https://financialmodelingprep.com/image-stock/<SYMBOL>.png`, sin clave; si falla la carga (`onError`), un monograma con las letras del símbolo sobre un color fijo derivado del símbolo (un hash sobre una paleta corta, legible en el fondo oscuro).
- **Lanzador** (componente): diálogo modal centrado arriba, sobre un fondo atenuado; ancho `min(560px, 100vw − 32px)`, lista con altura máxima y scroll propio. Campo "Buscar ticker…" con la pista `Esc` a la derecha; secciones RECIENTES y RESULTADOS (n) con cabecera; fila con icono, símbolo, nombre y etiqueta; fila seleccionada con fondo y barra a la izquierda, metida en la vista al moverse (`scrollIntoView({block: 'nearest'})`); pie con los atajos. Colores y tipografía del tema oscuro existente.
  - Búsqueda: 250 ms después de la última tecla; cada respuesta se descarta si lo escrito ya cambió.
  - Teclado: ↑/↓ con `move`, Enter carga la seleccionada, Esc cierra. Ratón: hover selecciona, clic carga, clic en el fondo cierra. La selección vuelve a `initialSelection` con cada cambio del texto y con cada respuesta de la búsqueda.
  - Al abrir: campo vacío y con el foco. Al cerrar: el foco vuelve al elemento que lo tenía.
  - Accesibilidad: `role="dialog"` con `aria-modal`; el campo es un `combobox` con `aria-controls` a la `listbox` y `aria-activedescendant` a la fila seleccionada (`option`, `aria-selected`).
- **Atajo**: un `keydown` en `window`: `k` con `metaKey` en Mac, `ctrlKey` en el resto, con `preventDefault` (Ctrl+K abre la búsqueda del navegador en Chrome y Firefox). Abre o cierra el lanzador.
- **Barra superior**: el campo de texto se sustituye por un botón con el ticker pedido y la pista `⌘K` (o `Ctrl K`), que abre el lanzador. Cargar desde el lanzador llama al mismo `onSymbol` de hoy (ticker en mayúsculas; vuelve a la vista en vivo y pide el perfil otra vez, también con el mismo ticker).

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: la respuesta HTTP en el backend, la salida de las funciones puras en el frontend. Nada de espiar llamadas internas ni de probar la forma de los componentes.
- **Backend, por la API** (seam existente: `TestClient` sobre el `FakeIB` de `conftest.py`, como `test_api.py`). `FakeIB` gana `reqMatchingSymbolsAsync`, con resultados configurables por prueba. Casos:
  - solo pasan `STK` en USD con `OPT` (fuera un `STK` sin opciones, uno en otra moneda, un `IND`, un `FUT`);
  - el nombre es la `description`, y el mercado el `primaryExchange`;
  - un símbolo repetido sale una vez;
  - `SP` trae SPX delante de los resultados de IB, `r` trae RUT;
  - `q` vacío o solo espacios: `[]` sin preguntar a IB;
  - IB desconectado: 503 `{"error"}`; IB sin respuesta (`None`): 503;
  - dos búsquedas a la vez: IB nunca tiene más de una en curso.
- **Frontend, por el modelo del lanzador** (seam nuevo: el primer código probado del frontend). Se añade **vitest** como dependencia de desarrollo y un script `npm test`; solo prueba ese módulo puro. Casos: `remember` (al frente, sin duplicados, tope de 8, conserva el nombre); `rows` (consulta vacía, filtro por símbolo y por nombre, RESULTADOS sin repetir recientes, "buscando…", fallo sin perder recientes, "cargar «XYZ»" solo sin símbolo exacto); `initialSelection` (símbolo exacto, si no la primera); `move` (salta cabeceras, no da la vuelta).
- El resto (atajo, foco, icono, scroll) se comprueba a mano en la app.

## Fuera de alcance

- Precio, % del día, IVR, IVx o cualquier otro dato de mercado en las filas.
- Futuros (`/NQ`, `/ES`) y cualquier índice que no sea SPX, NDX o RUT.
- Distinguir ETF de acción en la etiqueta.
- Recientes compartidos entre navegadores o guardados en el backend; borrar un reciente a mano.
- Favoritos o estrellas, y mostrar la watchlist como sección.
- Cambiar desde el lanzador el intervalo, la sesión o la métrica (el lanzador solo cambia de ticker).
- Caché de búsquedas en el backend.

## Notas

- El CDN de logos, comprobado el 2026-10-24 (ticket 03): sirve PNG sin clave, da 404 para un símbolo sin logo y manda `access-control-allow-origin: *`. Si deja de servir o pide clave, basta cambiar la URL en el componente del icono; el monograma cubre el fallo mientras tanto. Pedir el logo revela al CDN qué tickers se miran; para un dashboard local se acepta.
- Al terminar: actualizar `docs/SPEC.md` §8.1 (la barra superior ya no tiene "ticker: texto libre", y el lanzador tiene su propio apartado), la lista de endpoints de la API, y el `CLAUDE.md` (el endpoint, el módulo de búsqueda, el lanzador y `npm test`).
