# 17 — Disposición de gráficos

Fecha: 2026-10-31 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**gráfico**, **disposición**, **gráfico activo**, **capas**, y los de siempre). Sin ADR nueva: guardar la disposición en `localStorage` aplica el criterio de la [ADR 0002](../../docs/adr/0002-drawings-in-the-backend.md) (preferencias de vista en el navegador, trabajo del usuario en el backend). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar (§8). Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)).

## Problema

La app enseña un solo gráfico: un ticker a un intervalo. Un trader que hace scalping mira a la vez SPY a 1m y a 5m, QQQ, y quizá SPX con su GEX, y hoy tiene que saltar de uno a otro con el lanzador o abrir varias pestañas, cada una con su socket, sin nada en común. TradingView resuelve esto con una **disposición**: la ventana dividida en varios gráficos, cada uno con lo suyo, y uno activo sobre el que actúan la barra superior y los atajos.

## Solución

Un desplegable **layout** en la barra superior elige la disposición: de 1 a 6 gráficos, en las variantes del catálogo (lado a lado, apilados, uno grande y los demás pequeños, cuadrícula). Cada **gráfico** tiene su ticker, su intervalo, su vista (en vivo, una sesión pasada o un perfil pasado) y sus **capas**. Siempre hay un **gráfico activo**, con el borde resaltado, y la barra superior, la de dibujo y los atajos actúan sobre él. Los divisores se arrastran, la cruz del cursor se ve en todos los gráficos, ⌥Enter maximiza el activo, y ⌥1–⌥4 o Tab cambian de activo. La disposición se recuerda en el navegador. El backend acepta en un solo `/ws` todas las suscripciones de la página.

## Historias de usuario

1. Como trader, quiero dividir la vista en 2, 3 o 4 gráficos, eligiendo la disposición de un catálogo como el de TradingView, para ver varios tickers o intervalos a la vez.
2. Como trader, quiero que cada gráfico tenga su ticker y su intervalo, para tener SPY a 1m al lado de SPY a 5m o de QQQ.
3. Como trader, quiero que cada gráfico tenga sus capas (GEX, liquidez, indicadores, métrica), para tener burbujas y mapa en el de 1m y solo el GEX y la SMA 200 en el de 15m.
4. Como trader, quiero que un gráfico pueda estar en una sesión o un perfil pasados mientras los demás siguen en vivo, para comparar.
5. Como trader, quiero un gráfico activo, resaltado, sobre el que actúan la barra superior, la de dibujo y los atajos (⌘K, una letra, un dígito, ⌥R, ⌥L, ⌥B, ⌥H, ⌥T), para no tener una barra por gráfico.
6. Como trader, quiero activar un gráfico con un clic, con ⌥1–⌥4 o con Tab y Shift+Tab, para moverme entre ellos sin ratón.
7. Como trader, quiero arrastrar los divisores entre gráficos para darle más sitio a uno, y que un doble clic los reparta a partes iguales.
8. Como trader, quiero que la cruz del cursor de un gráfico se vea en los demás, en el mismo instante, para leer qué pasaba en cada uno en ese momento.
9. Como trader, quiero maximizar el gráfico activo con ⌥Enter, y volver a la disposición con lo mismo, para mirar uno de cerca un momento.
10. Como trader, quiero que la disposición, con sus gráficos, tamaños y capas, siga igual al recargar o al abrir la app, para no montarla cada día.
11. Como trader, quiero que al pasar de 4 a 2 gráficos y volver a 4, los dos que se fueron vuelvan como estaban, para probar disposiciones sin perder nada.
12. Como trader, quiero que un gráfico nuevo nazca como copia del activo, para solo cambiarle el intervalo o el ticker.
13. Como trader, quiero que un dibujo hecho en SPY a 1m se vea al momento en SPY a 5m, porque es del ticker.
14. Como trader, quiero los avisos de cada gráfico (cargando, velas guardadas, cierre, descartados, sin datos, sin burbujas, sin libro) y la hora de su perfil en su propio gráfico, para saber de cuál son.
15. Como trader, quiero que la primera vez que abra esta versión mi gráfico de siempre siga ahí, con su ticker, intervalo y capas.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Varios gráficos en una sola ventana | Varias ventanas del navegador o de la app | Un socket, un estado, un sitio donde guardar; otra pestaña ya da varias ventanas |
| De 1 a 4 gráficos | Hasta 16, como TradingView | En un portátil, y con los límites de IB, más de 4 no sirve (ampliado a 6, spec de 5 y 6 gráficos: 5 y 6 layouts, ⌥1–⌥6, `MAX_SUBSCRIPTIONS` 6) |
| Gráfico activo y una sola barra superior | Una barra por gráfico | Menos ruido, y los atajos ya existentes valen tal cual |
| Capas por gráfico; uno nuevo copia las del activo | Capas globales | Cada intervalo pide capas distintas (burbujas a 1m, SMA 200 a 15m) |
| Una sola disposición, sin nombre | Disposiciones con nombre ("SCALP") | Primero la base; las disposiciones con nombre son otra spec |
| En `localStorage`, migrando las claves de hoy | En el backend, como los dibujos | Es una preferencia de vista (ADR 0002); se replantea con las disposiciones con nombre |
| Un `/ws` cuyo `subscribe` declara la lista entera | Un `/ws` por gráfico | Idempotente al reconectar, un solo `status`, y dos gráficos del mismo ticker comparten las líneas |
| Sin prioridad ante los límites de IB | El activo primero | El estado `limit` y sus avisos ya existen y degradan bien |
| Solo la cruz sincronizada, siempre | Sincronizar símbolo, intervalo, tiempo | Con gráficos de tickers e intervalos propios, sincronizarlos va contra tenerlos |
| Los que sobran al encoger se recuerdan | Se pierden | Probar disposiciones no debe costar gráficos montados |
| Los datos de un ticker, una vez por ticker | Una petición por gráfico | Dos gráficos de SPY no piden dos veces la liquidez ni los dibujos |
| Tab cambia de activo solo con el foco en un gráfico | Siempre | Tab es la navegación del foco: la barra superior y la de dibujo deben seguir alcanzables |

### Catálogo (`layout.ts`, puro)

Cada disposición (`LayoutKind`) es un árbol de divisiones: una `Split` tiene una dirección (`row`, hijos lado a lado, o `column`, hijos apilados) y sus hijos, que son otras `Split` o un hueco de gráfico. Los huecos se numeran en orden de lectura (de izquierda a derecha y de arriba abajo; el grande primero) y ese número es el del gráfico (1–4).

| Gráficos | Disposiciones (id) |
| --- | --- |
| 1 | `1` |
| 2 | `2-cols` (lado a lado), `2-rows` (apilados) |
| 3 | `3-cols`, `3-rows`, `1-left-2-right`, `2-left-1-right`, `1-top-2-bottom`, `2-top-1-bottom` |
| 4 | `2x2`, `4-cols`, `4-rows`, `1-left-3-right`, `3-left-1-right`, `1-top-3-bottom`, `3-top-1-bottom` |

`2x2` son dos filas de dos (una `column` de dos `row`), así que cada fila mueve su divisor vertical por su cuenta, como en TradingView. El catálogo se compara con el de TradingView al implementarlo (hechos que hay que comprobar).

### Estado de la disposición (`layout.ts`)

- `ChartConfig`: lo que se guarda de un gráfico: `symbol`, `interval`, y sus capas, `metric` (`VOL` / `OI`, que hoy no se guarda), `gex` (`GexLayers`), `liquidity` (`LiquidityLayers`) e `indicators` (`IndicatorLayers`).
- `Layout`: `kind`, `charts` (de 1 a 6 `ChartConfig`, al menos tantos como huecos tenga `kind`; los que sobran son los recordados), `active` (el índice del activo, siempre un hueco visible) y `sizes` (por `LayoutKind` usado, las fracciones de cada `Split` en el orden del árbol; una disposición que no tiene entrada va a partes iguales).
- Funciones puras, cada una devuelve un `Layout` nuevo:
  - `setKind(layout, kind)`: cambia la disposición. Se quedan los primeros N gráficos; los demás se recuerdan en `charts`. Si hacen falta más, primero vuelven los recordados y luego nacen gráficos vacíos (sin ticker, con los ajustes del activo; antes eran copias del activo). Si el activo queda fuera, pasa a serlo el 1.º;
  - `setActive(layout, index)`, `nextActive(layout, step)` (Tab y Shift+Tab, dando la vuelta);
  - `updateChart(layout, index, change)`: el ticker, el intervalo o una capa de un gráfico;
  - `resize(layout, path, sizes, extent)`: los tamaños de una `Split` (por su camino en el árbol), recortados para que ningún gráfico baje de `MIN_CHART_WIDTH` (160 px) ni de `MIN_CHART_HEIGHT` (120 px) dado el tamaño en píxeles de la `Split`; `equalize(layout, path)` (doble clic);
  - `chartRects(kind, sizes, width, height)`: el rectángulo de cada hueco, para dibujarlos y para los mínimos.
- Lo que no se guarda: la vista de cada gráfico (todos abren en vivo, como hoy al recargar), el gráfico maximizado, la herramienta de dibujo y la selección.
- **Guardado**: `loadLayout()` / `saveLayout(layout)`, en `localStorage` con la clave `trade-gamma.layout` y un `version: 1`. Lo que no se puede leer o no es válido se descarta campo a campo, como hoy (`loadGexLayers`…): un gráfico con un intervalo que no existe toma 5m, una capa ilegible la de por defecto, un `active` fuera de rango el 1.º.
- **Migración**: sin `trade-gamma.layout`, la disposición es `1` con un gráfico hecho de lo de hoy: el primer ticker reciente (o SPY), `loadInterval()`, `loadGexLayers()`, `loadLayers()`, `loadIndicatorLayers()`, y `VOL`. Las claves viejas no se borran (volver a una versión anterior las sigue leyendo) ni se vuelven a escribir.

### Backend

- **`/ws`**: el mensaje `subscribe` pasa a ser `{"type": "subscribe", "subscriptions": [{"symbol", "interval"}…]}`: la lista entera de lo que quiere la página, sin repetir, de 0 a 4 (más de 4 o una entrada inválida: se ignora la entrada, con un WARNING). Sustituye al de una sola suscripción, sin compatibilidad: el frontend y el backend van juntos.
- **`Subscriptions.subscribe(client, subscriptions)`**: lo que el cliente quiere pasa a ser ese conjunto, diferenciado con el que tenía:
  - se une a los streams de lo nuevo antes de dejar los de lo que sobra, como hoy (un ticker que se queda no cierra su spot);
  - el cliente está una sola vez en el `SpotStream`, el `TradesStream` y el `BookStream` de cada ticker, aunque tenga ese ticker a dos intervalos, y una vez en el `CandleStream` de cada (ticker, intervalo);
  - un ticker que IB no reconoce (`UnknownTicker`) se queda fuera, con un WARNING, y el resto se suscribe;
  - con IB caído se recuerda el conjunto entero (`_pending`), y `resubscribe()` lo suscribe al volver, como hoy;
  - `unsubscribe(client)` lo deja sin nada; `active()` y `on_inactive` siguen siendo por ticker.
- **`Subscriptions.send(symbol, message)`** (los `profile` del ciclo) llega una sola vez a cada cliente que tiene ese ticker, aunque lo tenga a varios intervalos.
- Nada más cambia: el ciclo del GEX ya recorre cada ticker activo, y los límites de IB acaban, como hoy, en los avisos de `limit`.

### Frontend

- **Socket** (`ws.ts`): `useBackendSocket(subscriptions, onLive)` recibe la lista de (ticker, intervalo) de los gráficos visibles, sin repetir, y manda el `subscribe` cada vez que cambia el conjunto (no el orden) y al abrir. Los mensajes siguen llegando por `onLive`, y quien los recibe los reparte: `spot`, `profile`, `trades`, `book` y `liquidity` por `symbol`; `candle` por `symbol` e `interval`.
- **Datos por ticker**: lo que es del ticker se guarda una vez y lo comparten sus gráficos:
  - el perfil en vivo (el último `profile` o el de `/api/profile`), el spot, las operaciones y muestras de liquidez de la sesión (`/api/liquidity` y los mensajes `trades` y `book`), su estado de liquidez y los dibujos (`drawingsOf`, como hoy);
  - las velas, por (ticker, intervalo, sesión);
  - lo que es de cada gráfico: la vista (sesión, perfil pasado), la carga en curso y su error, y las capas;
  - un ticker que deja de estar en todos los gráficos suelta sus datos.
- **`ChartView`** (nuevo): un gráfico, lo que hoy es el centro de `App`: su `GexChart`, su leyenda y su estado de vista y de carga, sobre los datos compartidos. `App` queda con la disposición, la barra superior (que lee y cambia el activo), la barra de dibujo, los diálogos, el socket y los datos por ticker.
- **Leyenda de cada gráfico** (arriba a la izquierda, dentro del gráfico; la `Legend` de hoy se amplía): su ticker y su intervalo (`SPY · 5m`), la hora de su perfil (`GEX · Oct 24, 15:44:12 ET`, que deja la barra superior) y sus avisos: "loading XYZ…", "saved candles · through…", "close", "discarded: N", "no VOL/OI data", los de liquidez y "drawings not loaded" (del ticker). Lleva también el botón de maximizar y restaurar. En la barra superior se quedan el estado (`StatusBadge`) y "drawings not saved", que es del backend.
- **Gráfico activo**: un borde de 1 px en `--selected` (los demás, `--border`). Con un solo gráfico no hay borde. Un `pointerdown` en un gráfico lo activa (antes de que llegue a Lightweight Charts, que recibe el clic igualmente) y le da el foco. El contenedor de cada gráfico tiene `tabIndex={0}` y un `aria-label` (`Chart 2: QQQ 5m`).
  - La barra superior muestra y cambia lo del activo: ticker, intervalo, sesión, perfil, **gex** (con la métrica), **liquidity** e **indicators**. Su estado de indicadores (`IndicatorStatuses`) es el del activo.
  - La barra de dibujo actúa sobre el activo. Al cambiar de activo, la herramienta vuelve al cursor, un dibujo a medias se descarta y no queda nada seleccionado.
  - Los atajos de hoy actúan sobre el activo: ⌘K y una letra (lanzador), un dígito (intervalo), ⌥R, ⌥L, ⌥B, ⌥H, ⌥T, Escape, Supr.
- **Selector** (`components/LayoutMenu.tsx`, sobre `Menu.tsx`): el desplegable **layout**, a la izquierda del ticker en la barra superior. Su botón, el icono de la disposición actual. Su panel, cuatro filas (1–4, con el número a la izquierda) con los iconos de su catálogo, la actual marcada (`aria-pressed`), cada uno con su nombre de `title` (`2 charts side by side`, `1 left, 2 right`…). Elegir una la aplica y cierra el panel. Los iconos se dibujan en SVG a partir del propio árbol del catálogo, 18 × 14 px.
- **Cuadrícula** (`components/LayoutGrid.tsx`): dibuja el árbol con flex, un `ChartView` por hueco. Los gráficos de una disposición que se cambia por otra con el mismo gráfico en el mismo hueco no se vuelven a crear (la `key` es el índice del gráfico), así que no recargan.
- **Divisores**: entre los hijos de cada `Split`, de 4 px de grueso (el puntero, `col-resize` / `row-resize`), con una línea de 1 px `--border` en medio y `--selected` al pasar. Arrastrar cambia los tamaños en vivo (`resize`, con los mínimos), y se guardan al soltar. Doble clic, `equalize`. Lightweight Charts se ajusta solo con `autoSize`; `GexChart` ya reajusta las velas tras un cambio de tamaño.
- **Cruz sincronizada**: el `subscribeCrosshairMove` de cada gráfico publica el instante y el ticker bajo el puntero (o nada al salir). Los demás gráficos ponen su cruz con `setCrosshairPosition(price, time, series)`, en el mismo instante (el `time` de la vela de su intervalo que lo contiene, `timeX` de `liquidity.ts`), y la horizontal solo si son del mismo ticker; si no, en un precio fuera de la pantalla (hechos que hay que comprobar). Al salir, `clearCrosshairPosition()`. Una cruz puesta así no enseña tooltips.
- **Maximizar**: el gráfico maximizado ocupa toda la cuadrícula; los demás se quedan montados pero ocultos (`display: none`), así que siguen recibiendo datos y no recargan al restaurar. Cambiar de disposición restaura.
- **Teclado** (`shortcut.ts`, en `SHORTCUTS` y en la ayuda ⌘/), nada con un diálogo abierto:
  - `MAXIMIZE_CHART` (⌥Enter / Alt+Enter): maximiza o restaura el activo;
  - `ACTIVATE_CHART` (⌥1–⌥4 / Alt+1–Alt+4, por `event.code`, `Digit1`…, porque ⌥1 escribe `¡`): activa ese gráfico, si es visible (maximizado, activa y maximiza el pedido);
  - `NEXT_CHART` (Tab, Shift+Tab el anterior): solo con el foco en el contenedor de un gráfico y más de un gráfico visible; si no, Tab hace lo suyo. `preventDefault` y foco al gráfico activado.
  - Los dígitos solos siguen abriendo el diálogo de intervalo, ahora del activo.

## Plan de entrega

Issues en `issues/`, en este orden. Cada uno deja la app funcionando.

1. [Backend: `subscribe` con la lista de suscripciones](issues/01-subscribe-con-lista.md), con el frontend mandando una lista de uno.
2. [`layout.ts`: el modelo de la disposición](issues/02-modelo-de-la-disposicion.md), puro, con vitest, aún sin usar.
3. [Un gráfico fuera de `App`](issues/03-un-grafico-fuera-de-app.md): `ChartView`, los datos por ticker y los avisos en la leyenda, con la disposición `1` guardada y migrada. Sin cambios visibles más que la leyenda.
4. [El selector, la cuadrícula y el gráfico activo](issues/04-selector-cuadricula-y-activo.md), con capas por gráfico.
5. [Divisores arrastrables](issues/05-divisores.md).
6. [Cruz sincronizada](issues/06-cruz-sincronizada.md).
7. [Maximizar, ⌥1–⌥4 y Tab](issues/07-maximizar-y-teclado.md).

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: la salida de las funciones puras y lo que el backend manda por `/ws`. Nada de espiar el DOM ni el canvas.
- **`layout.test.ts`** (vitest):
  - el catálogo: cada disposición tiene tantos huecos como dice, numerados en orden de lectura;
  - `setKind`: encoger recuerda los que sobran, crecer los devuelve antes de copiar el activo, el activo fuera pasa al 1.º;
  - `nextActive`: adelante y atrás, dando la vuelta;
  - `resize` / `equalize`: las fracciones suman 1, y ningún hueco baja de los mínimos; cada disposición guarda sus tamaños;
  - `chartRects`: los rectángulos cubren el área sin solaparse;
  - `loadLayout`: la migración desde las claves de hoy, un valor inválido campo a campo, `localStorage` que lanza.
- **`ws.test.ts`**: el `subscribe` lleva la lista sin repetir, no se manda otra vez si solo cambia el orden, y se manda al abrir.
- **`shortcut.test.ts`**: ⌥Enter, ⌥1–⌥4 por `event.code` y Tab / Shift+Tab.
- **Backend** (`pytest`, `test_subscriptions.py` y `test_api.py` contra el IB falso):
  - una lista de dos tickers abre dos spots; quitar uno cierra el suyo y no el otro;
  - el mismo ticker a dos intervalos: un spot, dos streams de velas, y un `profile` llega una sola vez;
  - cambiar solo un intervalo no cierra el spot;
  - un ticker desconocido en la lista no impide los demás;
  - con IB caído se recuerda la lista y se suscribe entera al volver;
  - una lista vacía lo deja sin nada, y los tickers sin cliente avisan a `on_inactive`.
- El resto (la cuadrícula, los divisores, la cruz, el foco, maximizar) se comprueba a mano en la app.

## Fuera de alcance

- Disposiciones con nombre: guardarlas, cambiar entre ellas, la de "SCALP" de la imagen.
- Más de 4 gráficos.
- Sincronizar símbolo, intervalo, tiempo o rango de fechas entre gráficos; un interruptor para la cruz.
- Grupos de enlace por color (los "link" de TradingView).
- Priorizar el gráfico activo ante los límites de IB de tick-by-tick y de profundidad.
- Varias ventanas de la app de escritorio.
- Arrastrar un gráfico a otro hueco.

## Hechos que hay que comprobar al implementar

- El catálogo de TradingView (la imagen de la conversación: 1, 2, 6 y 7 variantes de 1 a 4 gráficos): ajustar las ids y el orden de los iconos al suyo.
- Que `setCrosshairPosition` de Lightweight Charts acepta un precio fuera de la pantalla para no dibujar la línea horizontal, o si hace falta ocultarla con `crosshair.horzLine.visible` mientras la cruz viene de otro gráfico; y que no dispara a su vez `subscribeCrosshairMove` en bucle.
- Que el `pointerdown` que activa un gráfico no le quita a Lightweight Charts ni a los dibujos (fase de captura de `GexChart`) el clic que empieza un arrastre.
- Con 4 gráficos de 4 acciones distintas en horario: qué rechaza IB (10190, 309) y que cada gráfico enseña su aviso; cuánto se alarga el ciclo del GEX.
- El rendimiento con 4 gráficos con mapa de liquidez en puntos a 1m: si el repintado de los primitives se nota.
- Que ⌥Enter y ⌥1–⌥4 llegan en la ventana de la app (WKWebView) y no los coge macOS.

## Notas

- Al terminar: actualizar `docs/SPEC.md` (§8: la barra superior, la disposición, los atajos) y el `CLAUDE.md` (`api.py` y `subscriptions.py` por el `subscribe`, `ws.ts`, `App.tsx`, los nuevos `layout.ts`, `ChartView.tsx`, `LayoutGrid.tsx`, `LayoutMenu.tsx`, `Legend.tsx`, `shortcut.ts` y la lista de `npm test`).
