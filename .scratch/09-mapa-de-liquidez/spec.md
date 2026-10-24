# 09 — Mapa de liquidez y burbujas

Fecha: 2026-10-24 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md), que gana **libro**, **muestra**, **mapa de liquidez**, **operación**, **grupo**, **lado**, **fuera de bolsa**, **burbuja** y **watchlist de liquidez** (definidos abajo, en Notas). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar. Referencia: Bookmap (heatmap del libro y burbujas de volumen), sobre acciones y ETFs de EE. UU. (SPY, QQQ y acciones de Nasdaq y NYSE), no sobre futuros.

## Problema

El dashboard enseña dónde los dealers frenan o aceleran el precio (el GEX), pero no dónde hay órdenes esperando ni dónde está entrando dinero grande. Para eso hoy hay que tener BookTrader o Time & Sales abiertos en TWS al lado del gráfico: una tabla de números que cambia cada décima de segundo, sin historia, que no se puede leer contra las velas ni contra los niveles de gamma. Un muro de órdenes que lleva media hora en 765, o un barrido de 50.000 acciones que acaba de entrar a mercado, no se ven en ninguna parte del gráfico. Y lo que no se ve en el momento se pierde: IB no da el historial del libro.

## Solución

Dos capas nuevas en el gráfico de velas, solo para acciones y ETFs de EE. UU. (no índices) y solo en horario regular:

- **Mapa de liquidez:** detrás de las velas, un mapa de calor del libro de órdenes. Cada columna es un momento de la sesión y cada fila un precio; cuanto más tamaño espera en ese precio, más brillante. Un muro se ve como una franja horizontal que nace cuando entran las órdenes y se corta cuando se cancelan o se las comen. El libro es la suma de las bolsas contratadas en IB (SMART depth); para empezar, NASDAQ TotalView y NYSE ArcaBook.
- **Burbujas:** sobre las velas, un círculo en cada operación grande, en su segundo y su precio, con el área proporcional al volumen. Verde si fue una compra agresiva (al ask o por encima), roja si fue una venta agresiva (al bid o por debajo), gris si fue entre medias, y hueca y gris si se hizo fuera de bolsa. "Grande" es relativo al ticker: el 1 % de los grupos de más volumen de la sesión.

SPY y QQQ (la **watchlist de liquidez**) se graban de la apertura al cierre aunque el dashboard esté cerrado, así que al abrirlo a media mañana ya se ve su mapa desde las 09:30. Cualquier otro ticker se graba mientras está cargado. Lo grabado se ve en las sesiones y perfiles pasados, como las velas. Un botón **liquidez** en la barra superior enciende y apaga las dos capas, y ⌥L y ⌥B cada una por separado.

## Historias de usuario

### Mapa de liquidez

1. Como trader, quiero ver detrás de las velas un mapa de calor del libro de órdenes, para saber dónde hay liquidez esperando que pueda frenar o atraer el precio.
2. Como trader, quiero que un precio con mucho tamaño en espera se vea más brillante que uno con poco, para encontrar los muros de un vistazo.
3. Como trader, quiero que un muro que se mantiene se vea como una franja horizontal que se alarga en el tiempo, para distinguirlo de órdenes que aparecen y desaparecen.
4. Como trader, quiero ver dónde empieza y dónde acaba la franja de un muro, para saber cuándo entraron esas órdenes y cuándo se cancelaron o se las comió el precio.
5. Como trader, quiero que el libro sume todas las bolsas que tengo contratadas, para ver un solo libro y no uno por bolsa.
6. Como trader, quiero que el mapa se actualice en vivo cada pocos segundos, para ver los muros que aparecen o se retiran cerca del precio.
7. Como trader, quiero que el mapa quede detrás de las velas, del volumen, de las burbujas y de los niveles, para seguir leyendo el gráfico de siempre.
8. Como trader, quiero que el mapa ocupe solo la zona de las velas y no la franja de las barras de GEX, para que las barras se sigan leyendo igual.
9. Como trader, quiero que el mapa siga el zoom y el desplazamiento del gráfico en tiempo y en precio, para que cada franja esté siempre a la altura de su precio.
10. Como trader, quiero que el mapa no cambie la escala de precios, para que la sigan marcando los strikes como hasta ahora.
11. Como trader, quiero que la intensidad del color se ajuste a lo que tengo en pantalla, para que los muros destaquen igual en SPY que en una acción con un libro mucho más fino.
12. Como trader, quiero que los precios con poco tamaño no se pinten, para que el gráfico no se llene de ruido y las zonas de gamma se sigan viendo.
13. Como trader, quiero que, si hago zoom en la escala de precios, el mapa enseñe cada precio por separado, para ver exactamente en qué céntimo está un muro.

### Burbujas

14. Como trader, quiero ver una burbuja sobre las velas en cada operación grande, para saber dónde y cuándo entró dinero fuerte.
15. Como trader, quiero que el área de una burbuja sea proporcional a su volumen, para comparar el tamaño de dos operaciones a ojo.
16. Como trader, quiero que las operaciones del mismo segundo y del mismo lado se junten en una sola burbuja, para que un barrido que IB parte en decenas de trozos se vea como la orden grande que fue.
17. Como trader, quiero que la burbuja esté en el precio medio ponderado de sus operaciones, para saber a qué precio se hizo de media.
18. Como trader, quiero que la burbuja esté en su segundo dentro de la vela y no al principio de la vela, para ver el orden de lo que pasó dentro de una vela de 5 o 15 minutos.
19. Como trader, quiero que una compra agresiva (al ask o por encima) sea verde, para ver quién empujó hacia arriba.
20. Como trader, quiero que una venta agresiva (al bid o por debajo) sea roja, para ver quién empujó hacia abajo.
21. Como trader, quiero que una operación entre el bid y el ask sea gris, para no atribuirle un lado que no tiene.
22. Como trader, quiero que las operaciones fuera de bolsa (dark pools, internalizadores) salgan como burbujas huecas y grises, agrupadas aparte, para ver los bloques grandes sin fingir un lado que no se puede saber.
23. Como trader, quiero que "grande" sea relativo a cada ticker (el 1 % de los grupos de más volumen de la sesión), para que SPY y una acción pequeña muestren un número parecido de burbujas sin ajustar nada.
24. Como trader, quiero que el umbral se recalcule con cada grupo nuevo, para que "grande" se refiera siempre a toda la sesión hasta ese momento.
25. Como trader, quiero que no haya burbujas hasta que la sesión tenga 200 grupos, para que las primeras operaciones del día no salgan todas como grandes.
26. Como trader, quiero que las subastas de apertura y de cierre no salgan como burbujas, para que no aplasten la escala del resto (y porque una subasta no tiene agresor).
27. Como trader, quiero que al pasar el ratón por una burbuja salga su hora (ET, con segundos), su lado, su volumen en acciones, su precio medio, su importe en dólares y cuántas operaciones junta, para leerla sin ir a Time & Sales.
28. Como trader, quiero que las burbujas no se dibujen en la franja de las barras de GEX, para que el tooltip de una barra y el de una burbuja nunca se pisen.

### Controles

29. Como trader, quiero un botón **liquidez** en la barra superior que encienda y apague las dos capas a la vez, para limpiar el gráfico con un clic.
30. Como trader, quiero que ⌥L (Alt+L fuera de Mac) encienda y apague solo el mapa, para ver las burbujas sin el mapa.
31. Como trader, quiero que ⌥B (Alt+B) encienda y apague solo las burbujas, para ver el mapa sin las burbujas.
32. Como trader en Mac, quiero que ⌥L y ⌥B funcionen aunque esas teclas escriban `¬` y `∫`, para usar los mismos atajos que en el resto de sistemas.
33. Como trader, quiero que los dos atajos salgan en la ayuda (⌘/), para recordarlos.
34. Como trader, quiero que las dos capas estén encendidas la primera vez y que el dashboard recuerde cómo las dejé al recargar, para no tener que apagarlas cada vez.
35. Como trader, quiero que el botón **liquidez** se vea activo si alguna de las dos capas está encendida, para saber si estoy viendo algo de liquidez.

### Qué tickers y cuándo

36. Como trader, quiero que SPY y QQQ se graben de la apertura al cierre aunque no tenga el dashboard abierto, para ver su mapa y sus burbujas desde las 09:30 cuando lo abro a media mañana.
37. Como trader, quiero que un ticker que no está en la watchlist de liquidez tenga mapa y burbujas desde que lo cargo y mientras lo tengo abierto, para mirar cualquier acción sin configurar nada.
38. Como trader, quiero poder cambiar la watchlist de liquidez o vaciarla en la configuración, para dejarle a BookTrader los huecos de profundidad de IB si los necesito.
39. Como trader, quiero que al dejar un ticker que no está en la watchlist se cancelen su libro y sus operaciones, para liberar los huecos que IB me da.
40. Como trader, quiero que dos ventanas con el mismo ticker compartan las peticiones a IB, para no gastar dos huecos en lo mismo.
41. Como trader, quiero que un índice (SPX, NDX, RUT) no pida libro ni operaciones y no muestre ningún error, porque un índice no se negocia.
42. Como trader, quiero que fuera del horario regular no se pida nada a IB, como con el GEX.
43. Como trader, quiero que cambiar el intervalo de las velas no vuelva a pedir la liquidez, para que el cambio sea instantáneo.

### Historial

44. Como trader, quiero ver el mapa y las burbujas de una sesión pasada, para estudiar cómo reaccionó el precio a los muros y a las operaciones grandes.
45. Como trader, quiero que en un perfil pasado se vea la liquidez de toda la sesión, igual que las velas, para leer la foto de GEX contra lo que pasó antes y después.
46. Como trader, quiero que al recargar la página vuelva a ver la liquidez de la sesión desde lo grabado, para no perder lo que ya se vio.
47. Como trader, quiero que lo que llega por REST al cargar y lo que llega en vivo después se junten sin huecos ni duplicados, para que el mapa sea continuo.
48. Como trader, quiero que lo grabado ocupe pocos MB al día por ticker, para poder dejarlo grabando todos los días.

### Problemas

49. Como trader, quiero ver el aviso "sin libro: falta Level II" si la cuenta no tiene suscripción de profundidad, sin que dejen de funcionar las burbujas, para saber qué contratar.
50. Como trader, quiero ver el aviso "sin libro: límite de IB" si IB ya no admite más símbolos de profundidad (por ejemplo, con un BookTrader abierto), para saber por qué falta el mapa.
51. Como trader, quiero que el mapa vuelva solo en cuanto IB deje un hueco libre, sin recargar, para no tener que estar pendiente.
52. Como trader, quiero ver el aviso "sin burbujas: límite de IB" si IB no admite más suscripciones tick a tick, y "sin burbujas: falta Level 1" si la cuenta no tiene esos datos, para saber por qué faltan.
53. Como trader, quiero que, si IB se cae, el mapa y las burbujas se detengan y sigan solos cuando vuelva, dejando un hueco donde no hubo datos, para no tener que recargar la página.
54. Como trader, quiero que, si reinicio el backend a media sesión, la watchlist de liquidez se vuelva a grabar enseguida, para perder solo el tiempo que estuvo parado.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Mapa y burbujas en una funcionalidad, burbujas primero | Dos funcionalidades; el mapa primero | Las burbujas solo piden el Level 1 que ya hay; el mapa espera a contratar Level II |
| Libro SMART (`isSmartDepth`), sumando las bolsas contratadas | Un libro por bolsa | Una petición por ticker para todas las bolsas; por bolsa, cada una gasta uno de los 3 símbolos de profundidad |
| Watchlist de liquidez (SPY, QQQ) grabada toda la sesión, más el ticker cargado | Solo el cargado; solo la watchlist | Mapa desde la apertura en lo que más se mira, sin cerrar la puerta al resto; con 100 líneas caben 3 símbolos de profundidad y 3 tick a tick |
| Mapa de calor detrás de las velas, como Bookmap | Solo los muros, como bandas; solo el libro actual | Es lo que se pidió; un muro se lee como franja y su historia queda a la vista |
| Grabar muestras del libro y grupos de operaciones | Solo en vivo | IB no da el historial del libro: lo que no se graba se pierde |
| Una muestra del libro cada 2 s | Cada cambio; cada 5 s | Cada cambio son cientos por segundo; un muro dura segundos o minutos; a 2 s el borde derecho apenas va con retraso y son unos pocos MB al día |
| Se graban grupos, no operaciones | Operaciones crudas, como los contratos de las opciones | SPY hace cientos de miles de operaciones al día. El precio: un cambio en la regla de agrupación no se aplica a lo ya grabado |
| Grupo = mismo segundo, mismo lado y mismo tipo de mercado (bolsa o fuera) | Una burbuja por operación | IB parte una orden grande en muchas operaciones y les pone la hora al segundo |
| Lado por el bid/ask de Level 1 (NBBO) en el momento de la operación | `BidAsk` tick a tick; el mejor precio del libro SMART | `BidAsk` gastaría otra suscripción tick a tick por ticker (6 > 5); el libro SMART no tiene todas las bolsas, así que su mejor precio no es el NBBO |
| `Last` y no `AllLast` | `AllLast` | `AllLast` añade combos, operaciones a precio medio y derivadas, que no son órdenes que crucen el libro |
| Umbral relativo (1 % de la sesión), calculado en el frontend | Fijo en acciones o en dólares; calculado en el backend | Igual para SPY que para una acción pequeña; es una regla de dibujo, y cambiarla no toca lo grabado |
| Fuera de bolsa: burbujas huecas y grises | Excluirlas | Ahí están muchos de los bloques grandes, aunque no tengan lado |
| Subastas fuera | Incluirlas | No tienen agresor, y su tamaño aplastaría la escala de todas las burbujas |
| Un botón **liquidez** para las dos capas, y ⌥L / ⌥B para cada una | Dos botones; solo atajos | La barra superior va llena, pero con ratón hace falta al menos un interruptor |
| Solo horario regular, solo acciones y ETFs | Pre/post market; índices | Como el resto del dashboard; un índice no tiene libro |

### Datos de IB

- **Libro:** `reqMktDepth` sobre el contrato del subyacente en `SMART`, con `isSmartDepth=True` y `LIQ_DEPTH_ROWS` filas por lado. IB envía el libro sin muestrear (a diferencia del Level 1) y sin odd lots. Con el error 317 ("Market depth data has been RESET") el libro se vacía y se vuelve a llenar con lo que llegue después.
- **Operaciones:** `reqTickByTickData(contrato, "Last")`. Cada operación trae hora (al segundo), precio, tamaño, bolsa y condiciones especiales. Las de tamaño 0 (marcas de "halted" y "unhalted") se ignoran, y las subastas de apertura y de cierre se descartan si IB las marca en sus condiciones (§ Hechos por comprobar).
- **Bid/ask:** el de la línea de Level 1 del ticker (el NBBO), la misma que da el spot. Es una sola línea por ticker, compartida entre el spot y la liquidez: se abre con el primero que la necesita y se cancela con el último. ib_async guarda un solo `Ticker` por contrato, y no admite dos líneas de mercado sobre él (la segunda le quitaría el request id a la primera). Que la liquidez use la línea no cambia qué es un **ticker activo** (uno con un cliente), así que no altera el ciclo del GEX.
- **Límites:** con las 100 líneas de datos por defecto, IB admite 3 símbolos de profundidad y 5 suscripciones tick a tick a la vez. Ese cupo se comparte con TWS y trade-kit. IB no admite dos peticiones tick a tick del mismo instrumento en menos de 15 s: si un ticker se deja y se vuelve a pedir antes, la petición espera lo que falte.

### Backend: liquidez (módulo nuevo)

- **Un flujo por ticker:** su libro, sus operaciones y su bid/ask. Es compartido entre todos los clientes del ticker y con la grabación, y se abre una sola vez aunque el ticker esté en la watchlist y además tenga clientes.
- **Cuándo hay flujo:** solo con el mercado abierto (el `market` del scheduler, por el horario regular de SPY, que ya cuenta festivos y medias sesiones), y solo para acciones y ETFs, nunca para un índice de `INDICES`.
  - Un ticker de `LIQ_WATCHLIST` lo tiene de la apertura al cierre, haya clientes o no. Si el backend arranca con el mercado abierto, empieza en ese momento.
  - Cualquier otro ticker lo tiene mientras tiene al menos un cliente. Al irse el último, se cancelan su libro, sus operaciones y, si el spot ya no la usa, su línea.
  - Al cerrar el mercado se cancela todo.
- **Muestras:** cada `LIQ_SAMPLE_SECONDS`, el estado del libro en ese momento, con sus bids y sus asks (precio y tamaño por nivel). Cada muestra se graba y se envía a los clientes del ticker. Sin libro (rechazado, o todavía vacío), no hay muestra.
- **Grupos:** cada operación se clasifica y se suma al grupo de su segundo, su lado y su tipo de mercado.
  - **Tipo de mercado:** fuera de bolsa si su bolsa es la que IB usa para las operaciones comunicadas a un TRF (§ Hechos por comprobar); si no, de bolsa. Si IB no las distingue, todas cuentan como de bolsa.
  - **Lado** (solo de bolsa): `buy` si el precio es ≥ el ask, `sell` si es ≤ el bid, `mid` si está entre medias o todavía no hay bid/ask. Una operación fuera de bolsa no tiene lado (`null`).
  - **Contenido de un grupo:** su segundo, su lado, su tipo de mercado, el precio medio ponderado por volumen, el volumen en acciones y el número de operaciones.
  - **Cierre de un grupo:** cuando llega una operación de un segundo posterior, o como mucho un segundo después de que acabe el suyo, aunque no lleguen más. Los grupos cerrados se graban y se envían juntos.
- **Errores de IB:**
  - Un libro rechazado por falta de suscripción deja el flujo sin muestras (`book: "no-subscription"`); las operaciones siguen. No se vuelve a pedir hasta la próxima vez que se abra el flujo.
  - Un libro rechazado por el límite de símbolos queda en `book: "limit"` y se vuelve a pedir cada minuto hasta que entre.
  - Lo mismo con las operaciones: `trades: "no-subscription"` y `trades: "limit"`, este reintentado cada minuto.
  - Los códigos de error exactos están en § Hechos por comprobar.
- **IB caído:** el flujo deja de muestrear y cierra los grupos que tenía. Al volver IB, se piden otra vez el libro y las operaciones (la reconexión de ib_async los olvida), como el `reopen` de las demás suscripciones, respetando los 15 s. No se cancela nada que tuviera la conexión que se cayó.
- Todo pasa por el bucle de asyncio del backend. Para las pruebas, el reloj y las esperas se inyectan, como en el scheduler.

### Grabación (`store`)

- Dos tablas nuevas, por ticker y sesión (fecha ET):
  - **muestras del libro:** una fila por muestra, con su hora (Unix, segundos) y sus niveles comprimidos (bids y asks);
  - **grupos:** una fila por grupo, con su segundo, lado, tipo de mercado, precio medio, volumen y número de operaciones.
- Solo se graba en horario regular, lo mismo que se envía.
- Estimación, a confirmar: unas 11.700 muestras al día por ticker (2 s × 6,5 h), del orden de 5–10 MB comprimidas, y hasta unos 70.000 grupos (como mucho 4 por segundo).
- Las escrituras van por `asyncio.to_thread`, como las de las fotos.

### API

- `GET /api/liquidity/{symbol}?date=YYYY-MM-DD` devuelve lo grabado de esa sesión (la de hoy si no hay `date`), sin pedir nada a IB:

  ```json
  {
    "symbol": "SPY",
    "session_date": "2026-10-22",
    "samples": [
      { "time": 1792698902, "bids": [[763.52, 1200], [763.51, 3400]], "asks": [[763.53, 800], [763.54, 2100]] }
    ],
    "groups": [
      { "time": 1792698903, "side": "buy", "venue": "exchange", "price": 763.531, "volume": 12400, "prints": 37 },
      { "time": 1792698903, "side": null, "venue": "off", "price": 763.525, "volume": 250000, "prints": 1 }
    ]
  }
  ```

  - Sin grabaciones (o en un índice), listas vacías, no un 404.
  - La respuesta va comprimida (gzip): un día entero de SPY son varios MB de JSON.
  - `time` va en segundos Unix, como el de las velas.
- WebSocket, a los clientes del ticker suscrito (el `subscribe` de siempre):
  - `{"type": "book", "symbol": "SPY", "sample": {…}}`, con cada muestra.
  - `{"type": "trades", "symbol": "SPY", "groups": [{…}]}`, con los grupos que se acaban de cerrar.
  - `{"type": "liquidity", "symbol": "SPY", "book": "…", "trades": "…"}`, cada uno `"ok"`, `"off"` (no se toma: fuera de horario, o un índice), `"no-subscription"` o `"limit"`. Se envía al suscribirse (como mensaje de puesta al día) y cada vez que cambia.

### Configuración (`backend/.env`)

| Variable | Default | Descripción |
| --- | --- | --- |
| `LIQ_WATCHLIST` | `SPY,QQQ` | Tickers cuyo libro y operaciones se graban toda la sesión regular, haya clientes o no. Vacía, solo se toma la liquidez del ticker cargado |
| `LIQ_DEPTH_ROWS` | `50` | Filas del libro por lado que se piden a IB (a confirmar: § Hechos por comprobar) |
| `LIQ_SAMPLE_SECONDS` | `2` | Cada cuánto se toma una muestra del libro |

### Frontend

- **Datos:** la liquidez se pide por REST al cargar un ticker o una sesión, no al cambiar de intervalo. En la vista en vivo, lo que llega por WebSocket se junta con lo de REST por `time`, sin duplicados: lo que llegue mientras REST responde se guarda y se junta después. Una sesión pasada solo usa REST. La liquidez sigue a las velas: en un perfil pasado de la sesión de hoy se ve la de toda la sesión y sigue llegando en vivo, como las velas.
- **Modelo de liquidez** (módulo puro, sin React ni DOM, probado con vitest como el del lanzador):
  - `bubbleThreshold(groups)`: el volumen a partir del cual un grupo es burbuja, el percentil 99 del volumen de todos los grupos de la sesión (de bolsa y fuera de bolsa juntos). Con menos de 200 grupos, `null` (ninguna burbuja).
  - `bubbleRadius(volume, maxVolume)`: área proporcional al volumen, con el grupo más grande de la sesión en 24 px de radio y nunca menos de 3 px.
  - `heatmap(samples, view)`: las celdas del mapa para lo que hay en pantalla. `view` da la x de un instante, la y de un precio y el rectángulo de las velas (sin la franja de GEX).
    - Las filas son de 2 px de alto; las columnas, del ancho de una muestra, nunca de menos de 2 px.
    - Valor de una celda: la suma del tamaño de los niveles (bids y asks) cuyo precio cae en su fila, promediada entre las muestras de su columna.
    - Intensidad: el valor dividido por el percentil 98 de las celdas no vacías en pantalla, con tope en 1. Por debajo de 0,1 la celda no se pinta.
  - `heatColor(intensity)`: la rampa de color, de azul oscuro transparente a cian, amarillo y blanco opaco.
  - `timeX(time, …)`: la x de un instante, interpolada dentro de su vela (el inicio de la vela más la fracción transcurrida del intervalo por el espacio entre velas). Un instante sin vela todavía cae en la vela en curso.
- **Mapa** (primitiva nueva de Lightweight Charts): dibuja `heatmap` con `heatColor`, recortado al rectángulo de las velas. Va por encima de las zonas de gamma y por debajo del volumen, las velas, las burbujas y las líneas de precio. No aporta `autoscaleInfo`.
- **Burbujas** (primitiva nueva): un círculo por grupo con volumen ≥ `bubbleThreshold`, en (`timeX`, precio medio), con `bubbleRadius`, semitransparente, sobre las velas y recortado al rectángulo de las velas. Colores con tokens del tema: `buy` verde, `sell` rojo, `mid` gris, fuera de bolsa solo contorno gris. Las grandes se dibujan antes, para que una pequeña no quede tapada. `bubbleAt(x, y)` hace el hit-test sobre lo último dibujado, como `barAt` de las barras de GEX.
- **Tooltip de una burbuja** (`GexChart` lo pide en cada movimiento del cursor, como el de las barras):
  - `10:42:17 ET · compra` (o `venta`, `entre bid y ask`, `fuera de bolsa`);
  - `12.400 acciones a 763,53`;
  - `9,47 M$ · 37 operaciones`.
- **Controles:**
  - Botón **liquidez** en la barra superior, junto a **líneas**. Activo si alguna capa está encendida. Un clic apaga las dos si alguna está encendida, y si no, enciende las dos.
  - Atajos nuevos en `SHORTCUTS`, por `event.code` como ⌥R: `LIQUIDITY_MAP` (⌥L / Alt+L, el mapa) y `BUBBLES` (⌥B / Alt+B, las burbujas). No hacen nada con un diálogo abierto, y salen en la ayuda.
  - El estado de las dos capas se guarda en `localStorage`, con `try/catch` como los recientes. Por defecto, las dos encendidas.
- **Avisos** (junto a "cierre" y "descartados"), solo en la vista en vivo:
  - `book: "no-subscription"` → "sin libro: falta Level II";
  - `book: "limit"` → "sin libro: límite de IB";
  - `trades: "no-subscription"` → "sin burbujas: falta Level 1";
  - `trades: "limit"` → "sin burbujas: límite de IB".
  - `"off"` no da aviso.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: lo que sale por `/ws` y por REST en el backend, y la salida de las funciones puras en el frontend. Nada de espiar llamadas internas.
- **Backend, por la API** (seam existente: `TestClient` sobre el `FakeIB` de `conftest.py`, con el reloj inyectado, como en `test_api.py`). Es el único seam del backend: la agrupación y el lado se prueban metiendo bid/ask y operaciones por el IB falso.
  - `FakeIB` gana:
    - **el libro:** `reqMktDepth` / `cancelMktDepth`, con niveles que cada prueba pone y cambia, un reset (317), y el rechazo por falta de suscripción y por límite;
    - **las operaciones:** `reqTickByTickData` / `cancelTickByTickData`, con operaciones que la prueba manda (hora, precio, tamaño, bolsa y condiciones), el rechazo por límite, y la hora de cada petición para la regla de los 15 s.
  - Casos:
    - las operaciones del mismo segundo, lado y tipo de mercado salen como un grupo, con su precio medio ponderado, su volumen y su número de operaciones; las de otro segundo o lado, en otro;
    - el lado: ≥ ask es `buy`, ≤ bid es `sell`, entre medias `mid`, sin bid/ask todavía `mid`; una operación fuera de bolsa va en su propio grupo, sin lado;
    - una subasta marcada y una operación de tamaño 0 no entran en ningún grupo;
    - un grupo se cierra como mucho un segundo después de su segundo, aunque no lleguen más operaciones;
    - una muestra cada `LIQ_SAMPLE_SECONDS` con los bids y asks del libro, y un reset vacía el libro;
    - la watchlist de liquidez se pide y se graba con el mercado abierto sin ningún cliente, y fuera de horario no se pide nada;
    - un ticker fuera de la watchlist se pide al suscribirse un cliente y se cancela (libro, operaciones y línea) al irse el último; uno de la watchlist sigue hasta el cierre;
    - dos clientes en el mismo ticker comparten las peticiones, y un ticker de la watchlist con clientes no abre una segunda línea de Level 1;
    - un índice no pide libro ni operaciones;
    - `GET /api/liquidity` devuelve las muestras y los grupos grabados de hoy o de `date`, sin IB, y listas vacías sin grabaciones;
    - un libro rechazado da `book: "no-subscription"` o `"limit"` y los grupos siguen llegando, y uno rechazado por límite entra en el reintento en cuanto IB lo admite; lo mismo con las operaciones;
    - al volver IB se piden otra vez el libro y las operaciones, sin cancelar nada de la conexión caída, y una petición tick a tick repetida antes de 15 s espera;
    - al cerrar el mercado se cancela todo.
  - Prior art: `test_api.py` (fixtures `serve`, `ports`, `ib`, `clock`), `test_subscriptions.py` (streams compartidos y cancelados con el último cliente), `test_scheduler.py` (la watchlist sin clientes, el mercado abierto y cerrado).
- **Frontend, por el modelo de liquidez** (el mismo tipo de seam que `launcher.ts` y `shortcut.ts`, con vitest). Casos:
  - `bubbleThreshold`: el percentil 99, `null` con menos de 200 grupos, y que sube al llegar grupos más grandes;
  - `bubbleRadius`: el máximo en 24 px, el mínimo en 3 px, y un volumen 4 veces mayor da un radio doble;
  - `heatmap`: la suma de los niveles de una fila, la media entre las muestras de una columna, la escala por el percentil 98 de lo visible, sin celdas por debajo de 0,1, y nada fuera del rectángulo de las velas;
  - `timeX`: un instante a mitad de vela cae a mitad del espacio entre velas, y uno sin vela cae en la vela en curso.
  - En `shortcut.test.ts`, ⌥L y ⌥B por `event.code`, en Mac y en el resto.
- El dibujo, el tooltip, el botón y los avisos se comprueban a mano contra TWS (BookTrader y Time & Sales del mismo ticker).

## Fuera de alcance

- El libro de índices, de futuros (ES, NQ) y de opciones.
- Pre-market y post-market.
- Detectar icebergs, spoofing, absorción o stops: pide ver cada orden por separado (MBO), y IB solo da niveles agregados.
- Un libro por bolsa, o saber en qué bolsa está un muro.
- El libro actual como perfil en el borde derecho, las líneas del mejor bid y ask, y un tooltip del mapa (tamaño bajo el cursor).
- Los muros como niveles con etiqueta, alertas, y cruzarlos con los niveles de GEX.
- Rellenar hacia atrás las operaciones de antes de empezar a grabar (`reqHistoricalTicks`).
- Un control en la UI para el umbral de las burbujas, o umbrales por ticker.
- Guardar las operaciones crudas y reagrupar sesiones ya grabadas.
- Delta de volumen acumulado, perfil de volumen y footprint.

## Notas

- **Vocabulario nuevo para `GLOSSARY.md`:**
  - **Libro:** el libro de órdenes SMART de un ticker, la suma por precio de los libros de las bolsas contratadas. _Evitar_: order book, DOM.
  - **Muestra:** el estado del libro en un momento, cada `LIQ_SAMPLE_SECONDS`.
  - **Mapa de liquidez:** el mapa de calor de las muestras detrás de las velas. _Evitar_: heatmap (en la UI).
  - **Muro:** un precio con mucho tamaño en espera que se mantiene; en el mapa, una franja brillante.
  - **Operación:** una ejecución de la cinta (Time & Sales). _Evitar_: print, trade.
  - **Grupo:** las operaciones de un mismo segundo, lado y tipo de mercado.
  - **Lado:** compra (al ask o por encima), venta (al bid o por debajo) o entre medias; las operaciones fuera de bolsa no tienen.
  - **Fuera de bolsa:** una operación comunicada a un TRF (dark pools, internalizadores), no ejecutada en un libro visible.
  - **Burbuja:** un grupo que está en el 1 % de más volumen de la sesión.
  - **Watchlist de liquidez:** los tickers cuya liquidez se graba toda la sesión (`LIQ_WATCHLIST`).
- **Suscripciones de IB** (precios de no profesional, 24 oct 2026): NASDAQ TotalView-OpenView (L1, L2), USD 16,50/mes, y NYSE ArcaBook (L1, L2), USD 11/mes. Opcionales: Cboe BZX (L1, L2), USD 8, y NYSE OpenBook (L2), USD 25, para acciones que cotizan en NYSE. Las burbujas necesitan la cinta consolidada: Network B (SPY) y Network C (QQQ), o el US Equity and Options Add-On Streaming Bundle. Con solo los datos gratuitos de Cboe One + IEX, se verían únicamente sus operaciones.
- **Límites a saber:**
  - El libro solo tiene la liquidez visible de las bolsas contratadas, y cerca de la mitad del volumen se ejecuta fuera de bolsa.
  - Con 50 filas por lado, en SPY el mapa cubre unos ±0,50 $ alrededor del precio: con la escala ajustada a los strikes (±3 %) es una franja estrecha, y para ver los muros hay que hacer zoom en la escala de precios (⌥R la devuelve).
  - Bookmap, de hecho, no usa los datos de IB para acciones de EE. UU.: pide dxFeed o su propio feed.
- **Hechos por comprobar** (con TWS y las suscripciones activas):
  1. Cuántas filas da el libro SMART de SPY con TotalView y ArcaBook: probar 50, 100 y 200, y dejar `LIQ_DEPTH_ROWS` en el máximo que IB dé sin cortar.
  2. Los códigos de error de IB: libro sin suscripción, límite de símbolos de profundidad (309 en informes viejos), límite tick a tick y operaciones sin suscripción. Y si ib_async vacía el libro con el 317 o hay que vaciarlo a mano.
  3. Con qué `exchange` llegan en `Last` las operaciones fuera de bolsa (TRF), si es que llegan.
  4. Si las subastas de apertura y de cierre vienen marcadas en las condiciones especiales.
  5. Si el libro y las suscripciones tick a tick cuentan como líneas de datos (y si hay que bajar `GEX_BATCH_SIZE`).
  6. Cuánto se equivoca el lado con el bid/ask de Level 1, que IB muestrea: comparar un rato en SPY con `BidAsk` tick a tick.
  7. Cuánto ocupa de verdad un día grabado y cuánto tarda en cargarse `/api/liquidity` de una sesión entera.
- **Tickets** (en `issues/`, cada uno una entrega vertical; entre paréntesis, los que lo bloquean):
  1. [Línea de Level 1 compartida por ticker](issues/01-linea-de-level-1-compartida.md) (—): preparación, sin cambios visibles.
  2. [Burbujas en vivo del ticker cargado](issues/02-burbujas-en-vivo.md) (01).
  3. [Botón liquidez y ⌥B](issues/03-boton-liquidez-y-atajo-de-burbujas.md) (02).
  4. [Fallos de IB en las operaciones](issues/04-fallos-de-ib-en-las-operaciones.md) (02).
  5. [Grabar las burbujas](issues/05-grabar-las-burbujas.md) (02).
  6. [Watchlist de liquidez](issues/06-watchlist-de-liquidez.md) (05).
  7. [Mapa de liquidez en vivo](issues/07-mapa-de-liquidez-en-vivo.md) (02, 03): necesita Level II para verlo de verdad.
  8. [Fallos de IB en el libro](issues/08-fallos-de-ib-en-el-libro.md) (04, 07).
  9. [Grabar el libro](issues/09-grabar-el-libro.md) (05, 07).
- **Al terminar:** actualizar `docs/SPEC.md` (§5 configuración, §7 el módulo nuevo y sus tablas en §7.6, §7.8 la API, §8.1 el botón, §8.2 las dos capas, §8.6 los atajos, §10 lo que queda fuera), `GLOSSARY.md` con el vocabulario de arriba, y `CLAUDE.md` (el módulo, el endpoint, los mensajes, las primitivas y el modelo).
