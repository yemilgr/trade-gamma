# 71 · Futuros continuos en el Lanzador y en los gráficos

Status: ready-for-agent

El Lanzador encuentra también los futuros de CME Group y los separa en pestañas, como TradingView. Un futuro se abre como **Futuro continuo** (`MNQ1!`) y se ve en un gráfico con velas, indicadores, dibujos y alertas, sin GEX, liquidez ni trading.

- Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Ticker**, **Futuro continuo**, **Roll**, **Sesión**, **Overnight**, **Rango del overnight**, **Pestaña**, **Lanzador**, **Ticker reciente**, **Tramo anterior**, **Caché de velas**, **Premarket**, **Rango del premarket**, **Cruce**, **Muro**).
- ADR nuevos: [0030](../../docs/adr/0030-futures-are-continuous-tickers-with-a-1-suffix.md) (el ticker `ROOT1!` y lo que alcanza un futuro) y [0031](../../docs/adr/0031-futures-history-is-stitched-unadjusted.md) (la historia empalmada sin ajustar).
- Otros ADR: [0013](../../docs/adr/0013-kept-state-lives-in-the-backend.md) (estado guardado), [0018](../../docs/adr/0018-orders-ahead-of-the-request-queue.md) (`make_ib`) y [0023](../../docs/adr/0023-alerts-are-watched-in-the-page.md) (alertas en la página).
- Referencia visual: la caja de búsqueda de TradingView, con las pestañas debajo del campo y la etiqueta del tipo en cada fila.
- Todo el texto de la UI, en inglés (ADR 0001).

## Problem Statement

El usuario mira y opera el Nasdaq y el S&P también a través de sus futuros (MNQ, MES, NQ, ES), pero la app no los conoce:

- Teclear "MNQ" en el Lanzador no da nada. La búsqueda solo devuelve acciones y ETF de EE. UU. con opciones, y SPX, NDX y RUT.
- Cargar `ES` tal cual abre la acción de Eversource Energy, no el E-mini.
- Aunque abriera un futuro, el gráfico solo sabe de sesiones de 9:30 a 16:00 ET con premarket desde las 4:00. Un futuro cotiza unas 23 horas, de 18:00 a 17:00 ET, y vence cada trimestre.

Para ver el overnight de NQ, sus niveles o el VWAP de Globex, el usuario tiene que salir a TradingView o a TWS.

Además, el Lanzador mezcla todo en una sola lista y no hay forma de quedarse solo con un tipo de ticker.

## Solution

**El Lanzador tiene cuatro Pestañas** bajo el campo: **All**, **Stocks**, **Futures** e **Indices**.

- Abre siempre en All.
- Tab y Shift+Tab cambian de pestaña sin salir del campo.
- Cada pestaña filtra tanto Recent como Results.
- Cada fila lleva a la derecha de su nombre la etiqueta del tipo (`STOCK`, `FUTURES`, `INDEX`) y a la derecha la bolsa, como en la referencia.

| Pestaña | Qué lista |
| --- | --- |
| All | todo lo de las otras tres |
| Stocks | acciones y ETF de EE. UU. con opciones (como hoy) |
| Futures | futuros continuos de CME Group en USD (CME, CBOT, NYMEX, COMEX) |
| Indices | SPX, NDX y RUT |

**Un futuro se abre como Futuro continuo**, con la raíz seguida de `1!`: `MNQ1!`, `ES1!`, `CL1!`.

- Sigue siempre al contrato frontal, el vencimiento que IB da para su `CONTFUT`, y hace el Roll al siguiente al empezar una sesión.
- Su ticker es la clave en la caché de velas, los dibujos, la watchlist, los recientes, la disposición y las alertas, igual que el símbolo de una acción, así que `ES1!` y `ES` no se confunden.
- Teclear `MNQ1!` en cualquier pestaña lo carga. En Futures, teclear `MNQ` y pulsar Enter carga `MNQ1!`.

**Su gráfico muestra la sesión electrónica entera**, de 18:00 a 17:00 ET, con la fecha del día en que termina:

- El **horario regular** son las horas líquidas que IB da para su producto: 9:30 a 16:00 ET en los de índices, otras en CL o GC.
- El **Overnight** (todo lo que queda fuera del horario regular) se muestra siempre, sobre la franja de fondo del premarket. El interruptor del premarket no le afecta.
- **VWAP, medias y RVOL** cuentan desde las 18:00.
- **Rango de apertura, máximo y mínimo del día anterior, Cierre anterior y ATR** salen del horario regular, como en una acción.
- El **Rango del overnight (ONH/ONL)** ocupa el lugar del Rango del premarket.
- Los precios se escriben en decimales, con tantos dígitos como pida el tick mínimo del producto (ES 0.25; ZN 1/64, en decimales).

**La historia empalma los contratos reales, sin ajustar** (ADR 0031):

- Cada sesión se pide al vencimiento que era frontal ese día.
- El Roll se ve como un salto, y el gráfico avisa una vez: `Rolled to MNQ Jun27`.
- Los dibujos y los niveles de alerta se quedan en su precio.
- El Tramo anterior funciona como en una acción, hasta el límite de IB (2 años después de vencer).

**Lo que alcanza a un futuro** (ADR 0030):

- Sí: la watchlist con su cotización, las alertas de Cruce y de RVOL, y un clic en una tenencia de futuros de CME en la Cuenta, que abre su continuo.
- No: GEX, liquidez (sin Muros), compañero, grabación ni replay, la extensión de TradingView, trading, Marcas de ejecución ni Líneas de orden. Esos botones y menús no se ofrecen en un futuro.
- El estado del mercado de la barra superior sigue siendo el de la bolsa de EE. UU. El gráfico del futuro dice por su cuenta cuándo está cerrado (de 17:00 a 18:00 y el fin de semana).

## User Stories

### Lanzador

1. As a trader, I want the launcher to find futures when I type their root (MNQ, ES, CL), so that I can open them without leaving the app.
2. As a trader, I want **All / Stocks / Futures / Indices** tabs under the search field, so that I can narrow the list to one kind of ticker.
3. As a trader, I want the launcher to open on **All** every time, so that I never miss a match because of a tab I left on earlier.
4. As a trader, I want Tab and Shift+Tab to move between tabs while I keep typing, so that I never reach for the mouse.
5. As a trader, I want a tab to filter both Recent and Results, so that what I see is all of one kind.
6. As a trader, I want each row to carry its kind (`STOCK`, `FUTURES`, `INDEX`) beside its name, so that ES the stock and ES1! the future can't be confused.
7. As a trader, I want each row to show its exchange (NASDAQ, CME, CBOT…), so that I know where it trades.
8. As a trader, I want a future's row to show its product name ("Micro E-mini Nasdaq-100 Index Futures"), so that I recognise it.
9. As a trader, I want a future's row to show its ticker as `MNQ1!`, so that I learn the name the app keeps it by.
10. As a trader, I want only CME Group futures in USD listed, so that the ICE or Eurex products sharing a root don't clutter the list.
11. As a trader, I want the indices (SPX, NDX, RUT) under All and Indices only, so that the Stocks tab is only stocks and ETFs.
12. As a trader, I want the Stocks tab to keep listing only stocks and ETFs with options, as today.
13. As a trader, I want to type `MNQ1!` in any tab and load it with Enter, so that a ticker I know opens directly.
14. As a trader on the Futures tab, I want Enter on a typed root (`MNQ`) to load `MNQ1!`, so that I needn't type the suffix.
15. As a trader on All or Stocks, I want Enter on a typed symbol with no match to load it as a stock, as today.
16. As a trader, I want a tab with no match to say so, so that an empty list isn't mistaken for a search still running.
17. As a trader, I want the arrow keys to move through the rows of the tab shown only, so that the selection never lands on a hidden row.
18. As a trader, I want the selection to go to the first row whenever I change tab, so that Enter loads what I see first.
19. As a trader, I want a future I loaded to become a recent ticker like any other, so that it's one keystroke away next time.

### El gráfico de un futuro

20. As a trader, I want a future's chart to show the whole Globex session (18:00 to 17:00 ET), so that I see the overnight move.
21. As a trader, I want a session dated by the day it ends, so that Sunday evening's candles belong to Monday's session.
22. As a trader, I want the overnight candles on the same background band the premarket uses, so that I tell them from the regular hours at a glance.
23. As a trader, I want the overnight shown whatever the premarket setting says, so that turning premarket off for stocks doesn't hide most of a future's day.
24. As a trader, I want a future's regular hours to be those IB lists for its product, so that CL or GC get their own day and ES and NQ get 9:30 to 16:00.
25. As a trader, I want the VWAP of a future to restart at 18:00, so that it matches the Globex VWAP I use elsewhere.
26. As a trader, I want the moving averages and RVOL of a future to count the overnight candles, so that they describe the whole day.
27. As a trader, I want the opening range of a future counted from its regular open, so that it means the same as on a stock.
28. As a trader, I want the previous day's high and low, the previous close and the ATR taken from the regular hours, so that the day's reference levels are the ones traders quote.
29. As a trader, I want the overnight high and low (ONH/ONL) drawn where the premarket range would be, so that I see the levels the night left.
30. As a trader, I want alerts on the ONH/ONL crossings once the regular session opens, as the PMH/PML have today.
31. As a trader, I want a future's prices written to its tick (ES 4 places at most, ZN in decimals), so that the axis, the legend and the levels are readable.
32. As a trader, I want every interval of a stock available on a future, including the daily, so that I can read it at any scale.
33. As a trader, I want the chart to say the future is closed between 17:00 and 18:00 ET and over the weekend, so that a still candle isn't mistaken for a frozen feed.
34. As a trader, I want the live candle of a future to come from its front contract, so that it moves with the market.
35. As a trader, I want IB's own message shown on the chart if my account has no CME data, so that I know why it's empty.

### Roll e historia

36. As a trader, I want the history of a future made of the prices that really traded, so that a level I read on an old candle is a real price.
37. As a trader, I want a whole session to belong to one contract month, so that no session is split between two prices.
38. As a trader, I want the roll to happen when IB moves its continuous future to the next month, so that the app and TWS agree on the front contract.
39. As a trader, I want the chart to tell me once that it rolled (`Rolled to MNQ Jun27`), so that the jump in price isn't a surprise.
40. As a trader, I want my drawings and alert levels to stay at their prices after a roll, so that nothing I placed moves behind my back.
41. As a trader, I want to scroll left into earlier sessions of a future as I do on a stock, so that I can read last quarter's levels.
42. As a trader, I want candles already cached never rewritten by a roll, so that the history I saw stays the history I see.
43. As a trader, I want the earlier stretch to stop where IB has no more data, and to be told so, as on a stock.

### Watchlist, alertas, cuenta y lo que queda fuera

44. As a trader, I want to add `MNQ1!` to the watchlist with its live quote, so that I follow it beside my stocks.
45. As a trader, I want a click on a watchlist future to load its chart, as a stock's does.
46. As a trader, I want crossing alerts on my drawings and levels on a future's chart, so that I'm told when price reaches them.
47. As a trader, I want RVOL alerts on a future, so that I'm told of unusual volume.
48. As a trader, I want no wall alerts on a future, since it has no liquidity map.
49. As a trader with a CME futures holding, I want a click on its row in the account drawer to open its continuous future in the active chart, so that I see what I hold.
50. As a trader, I want the GEX, liquidity, companion and trading controls absent on a future's chart, so that nothing offers what a future can't do.
51. As a trader, I want the top bar's market status to stay that of the US stock market, so that it keeps meaning what it means today.
52. As a trader, I want my layout, recents and drawings of a future to come back after a restart, as a stock's do.
53. As a trader, I want a stock I already have (ES) and the future of the same root (ES1!) kept apart everywhere: drawings, cache, watchlist, alerts.

## Implementation Decisions

### Identidad

- Un ticker que termina en `1!` es un Futuro continuo en todas partes: backend, frontend y estado guardado. La raíz es lo que va antes del sufijo.
- No cambia la forma de ninguna clave guardada y no hay migración (ADR 0030).
- Las rutas que llevan el símbolo en el path (`/api/candles/{symbol}`, `/api/drawings/{symbol}`, etc.) aceptan `MNQ1!`. El `!` es válido en un segmento de path.
- El backend resuelve un continuo así:
  - Cualifica el `ContFuture` de la raíz en la bolsa de su producto.
  - Toma el `FUT` frontal que IB le asigna (conId, mes, multiplicador, tick mínimo, `liquidHours`, `tradingHours`, zona horaria).
  - Todo `reqMktData` y toda vela en vivo van contra ese `FUT`, a través de `Level1Lines` como el resto. Un `CONTFUT` no sirve para tiempo real.
  - Lo construye un único resolvedor junto al de las acciones e índices.
- Una raíz que IB no conoce como futuro de CME Group en USD es un ticker desconocido: el mismo 404 que una acción que no existe.

### Búsqueda

- La búsqueda devuelve cada resultado con su **tipo**: `stock`, `index` o `future`.
  - Un futuro sale con su ticker (`MNQ1!`), el nombre del producto y la bolsa.
  - Las acciones y los índices, como hoy.
- **Fuente de los futuros**: la búsqueda de símbolos de IB documenta que solo devuelve acciones, con los futuros como tipo derivado. La primera tarea comprueba contra IB en vivo qué devuelve para "MNQ" y "ES". Según eso, los futuros salen:
  - de las entradas cuyo `derivativeSecTypes` incluye `FUT`, completadas con los detalles del contrato (`longName`, bolsa, moneda);
  - o, si no salen así, de una consulta de detalles de `FUT` por la raíz tecleada.

  En los dos casos solo pasan los de CME, CBOT, NYMEX y COMEX en USD, uno por raíz y bolsa.
- La búsqueda sigue respetando que IB no acepta otra búsqueda hasta haber contestado la anterior. Una consulta de detalles añadida pasa por `answers.answered`.
- Las pestañas las filtra el frontend sobre lo que devuelve la búsqueda, porque también filtran Recent. El backend no recibe la pestaña.

### Modelo del Lanzador

- El modelo de filas del Lanzador recibe la pestaña. Sigue siendo puro.
- El tipo de un ticker pasa a ser `stock | index | future`.
- Lo tecleado se carga así:
  - en All, Stocks e Indices, como hoy: un índice por su nombre o, si no, una acción;
  - en Futures, como `ROOT1!`;
  - con sufijo `1!`, en cualquier pestaña, como futuro.
- La pestaña no se guarda: el Lanzador abre siempre en All. No entra en el estado guardado.
- Los tickers recientes guardan el tipo. Un reciente guardado antes de esta spec sin tipo de futuro se lee como hoy.
- El icono de un futuro es un monograma de su raíz, como los de los índices.

### Sesiones y velas

- La sesión de un futuro va de 18:00 ET a 17:00 ET del día siguiente y tiene la fecha del día en que termina. Los días y horas en que abre y cierra salen de los `tradingHours` de IB, con sus festivos y cierres anticipados.
- El horario regular de un futuro son los `liquidHours` de IB.
- **Cada vela de un futuro lleva su sesión y, si cae fuera del horario regular, la marca de Overnight.**
  - El frontend agrupa por la sesión de la vela cuando la trae. Si no la trae, la deduce de la fecha ET, como hoy.
  - Es el único cambio de contrato entre backend y frontend que pide esta spec: hoy el frontend deduce la sesión de la fecha ET, y eso parte en dos la sesión de un futuro.
  - Las velas de las acciones no cambian.
- La franja de fondo, los indicadores y las alertas tratan una vela marcada de Overnight como hoy tratan una de premarket, con estas diferencias:
  - se muestra siempre, porque el ajuste del premarket no aplica a un futuro;
  - la franja puede cruzar la medianoche;
  - hay dos tramos por sesión: el de antes de la apertura regular y el de después del cierre.
- El rango de apertura de un futuro empieza en su primera vela no marcada, no a las 9:30 fijas.
- El VWAP se reinicia en la primera vela de la sesión, que en un futuro es la de las 18:00.
- El ONH/ONL es el máximo y el mínimo de las velas Overnight anteriores a la apertura regular de la sesión. Se dibuja y se vigila como el PMH/PML.
- El ATR, el máximo y mínimo del día anterior y el Cierre anterior salen de las barras diarias del horario regular del contrato frontal de cada día.

### Historia y roll (ADR 0031)

- Las velas de un continuo se piden sesión a sesión al `FUT` que era frontal esa sesión, con `includeExpired` para los vencidos, y se guardan en la caché de velas bajo `ROOT1!`.
- **Calendario de frontales**: para cada sesión, el mes frontal.
  - Hacia delante, el frontal es el que IB da al cualificar el `CONTFUT`.
  - Hacia atrás, el backend deduce los rolls pasados del calendario de vencimientos del producto: la lista de `FUT` con `includeExpired`, más la regla de que el roll ocurre al empezar una sesión. Un roll pasado se sitúa en la sesión en que el frontal de IB habría cambiado: la de la fecha de roll de CME del producto si IB no da otra, a confirmar contra los `CONTFUT` de TWS en la primera tarea.
  - El calendario se guarda con la caché para no volver a calcularlo.
- **Nunca se pide historia al `CONTFUT`**: IB no acepta un `endDateTime` en él (error 10339) y sus barras pueden venir ajustadas.
- El Tramo anterior funciona como en las acciones, contra el `FUT` de cada sesión. El fin de la historia es el límite de IB para vencidos.
- Cuando el frontal cambia durante una sesión abierta del gráfico, la sesión nueva empieza con el contrato nuevo.
  - El gráfico muestra una vez el aviso `Rolled to <ROOT> <Mon><YY>`.
  - Las velas ya guardadas no cambian.
  - Los dibujos y alertas no se mueven.

### Lo que alcanza a un futuro (ADR 0030)

- **Watchlist**: un futuro se añade como cualquier ticker. Su cotización viene del `FUT` frontal.
- **Alertas**: Cruces de niveles y dibujos, y RVOL. Un futuro no tiene Muros, porque no se puede cargar su liquidez.
- **Ticker cargado**: un futuro no se puede cargar para GEX ni para liquidez. El backend contesta 409 a esa petición, como hoy contesta a la liquidez de un índice. El gráfico no ofrece esos botones.
- **Compañero, grabación y replay, extensión de TradingView, trading, Marcas de ejecución y Líneas de orden**: no se ofrecen en un futuro. Los endpoints de órdenes rechazan un `ROOT1!`.
- **Cuenta**: la tenencia de un `FUT` de CME Group en USD lleva su continuo (`ROOT1!`) como el ticker que abre su fila. Hoy no lleva ninguno.
- **Estado del mercado**: el de la barra superior no cambia. El cierre de un futuro (17:00 a 18:00 ET, fin de semana, festivos) lo dice su gráfico, a partir de las sesiones de IB.

### Formato

- El número de decimales de un futuro sale de su tick mínimo (el menor número de decimales que lo representa exacto, con un tope de 6). El eje, la leyenda, los niveles y la watchlist lo usan. No hay notación de 32avos.

## Testing Decisions

- **Qué es una buena prueba aquí**:
  - Se prueba lo que ve quien llama: lo que devuelve un endpoint contra el IB falso, o lo que devuelve un modelo puro del frontend. No se prueba cómo se llega a ello.
  - Ninguna prueba toca un componente React ni un primitive del gráfico.
  - Las suites existentes pasan sin cambios: una acción sigue igual en todo.
- **Backend: la API HTTP contra el IB falso** (`tests/conftest.py`).
  - El IB falso aprende:
    - a cualificar un `ContFuture` al `FUT` frontal;
    - a dar detalles de `FUT` con `liquidHours`, `tradingHours`, tick mínimo y multiplicador;
    - a servir barras históricas de `FUT` vencidos con `includeExpired`;
    - a devolver futuros en la búsqueda.
  - Antecedentes: `test_api.py` (búsqueda y velas), `test_api_candles_earlier.py` (Tramo anterior), `test_api_premarket.py` (velas marcadas), `test_watchlist_quotes.py` (cotizaciones) y `test_loaded.py` (409 de lo que no se puede cargar).
  - Casos:
    - `/api/search?q=MNQ` da `MNQ1!` de tipo `future`, con nombre y bolsa.
    - `q=ES` da la acción y el futuro.
    - Un futuro de ICE o en EUR no sale.
    - `/api/candles/MNQ1!` da sesiones de 18:00 a 17:00 ET con su fecha y las velas Overnight marcadas, según `liquidHours`.
    - Dos sesiones a ambos lados de un roll vienen de dos `FUT` distintos, sin ajustar.
    - Con `before`, el Tramo anterior pide al vencido.
    - Ninguna petición histórica va al `CONTFUT` ni lleva un `endDateTime` en él.
    - La cotización y la vela en vivo van al `FUT` frontal por `Level1Lines`.
    - Cargar GEX o liquidez de `MNQ1!` da 409.
    - La tenencia de un `FUT` de CME lleva `MNQ1!`.
    - Una raíz desconocida da 404.
- **Frontend: los modelos puros con vitest.**
  - Antecedentes: `launcher.test.ts`, `premarket.test.ts`, `time.test.ts`, `indicators.test.ts`, `alerts.test.ts` y `watchlist.test.ts`.
  - Casos:
    - Las filas del Lanzador por pestaña, con Recent filtrado.
    - Lo tecleado en Futures da `ROOT1!`.
    - Los índices solo salen en All e Indices.
    - La selección inicial al cambiar de pestaña.
    - La sesión de un instante de un futuro: las 20:00 ET del lunes son de la sesión del martes.
    - Las franjas Overnight, que cruzan la medianoche, con dos tramos por sesión.
    - El VWAP de un futuro desde las 18:00.
    - El rango de apertura desde la primera vela regular.
    - ONH/ONL, y sus Cruces una vez abierta la sesión regular.
    - Ninguna alerta de Muro en un futuro.
    - Los decimales a partir del tick mínimo.
- **A mano, contra TWS** (no automatizable):
  - qué devuelve de verdad la búsqueda de símbolos de IB para MNQ y ES;
  - que los `liquidHours` de ES son 9:30–16:00 ET;
  - que el empalme cuadra con el `CONTFUT` de TWS alrededor del último roll de MNQ;
  - qué se ve sin la suscripción de CME.

## Out of Scope

- **Operar futuros**: abrir, cerrar, stops, Bracket, límites de riesgo con multiplicador. Las Marcas de ejecución y las Líneas de orden de futuros van con eso. Es otra spec.
- **El GEX de las opciones sobre futuros (FOP)**. Es otra spec.
- La liquidez de un futuro (libro de CME, Muros).
- Un vencimiento concreto como ticker (`MNQ Jun27`) y el desplegable de meses de TradingView.
- Ajustar la historia en los rolls.
- Futuros fuera de CME Group o en otra moneda.
- Acciones sin opciones e índices que la app no perfila (VIX, DJX) en el Lanzador.
- Las pestañas Funds, Forex, Crypto, Bonds, Economy y Options de TradingView.
- Grabar un futuro, su replay, el compañero y la extensión de TradingView.
- Recordar la última pestaña del Lanzador.

## Further Notes

- Sin la suscripción de datos de CME, IB contesta con error o con datos retrasados. El gráfico muestra lo que diga IB y no se intenta otra fuente.
- IB no documenta cuándo hace el roll de su `CONTFUT`. Si el calendario de frontales deducido no coincide con el de TWS en la comprobación a mano, gana el de TWS y se corrige la regla. Las velas ya guardadas de sesiones pasadas no se tocan.
- `docs/ARCHITECTURE.md` debe recoger el resolvedor de continuos, el calendario de frontales y la marca de sesión y Overnight en las velas cuando se implementen.
