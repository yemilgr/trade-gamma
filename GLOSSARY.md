# TradeGamma

El mapa de gamma exposure de un ticker con opciones, dibujado sobre su gráfico de velas, para leer dónde los dealers frenan o aceleran el precio.

## Lenguaje

### Tickers

**Ticker**:
Lo que muestra un gráfico: una acción o ETF, un índice o un futuro continuo. Solo las acciones, ETF e índices con opciones tienen GEX.
_Evitar_: instrumento, activo

**Futuro continuo**:
El futuro de un producto de CME Group en USD (MNQ, ES, CL…) que sigue siempre a su contrato frontal y pasa al siguiente vencimiento en el roll. Se escribe con `1!` tras la raíz (`MNQ1!`), para no confundirse con una acción del mismo símbolo (ES). Se ve sin GEX ni liquidez (ADR 0030), y solo se operan los futuros de índice. Su historia empalma las velas reales de cada vencimiento, sin ajustar (ADR 0031).
_Evitar_: futuro frontal, contrato (que es un vencimiento concreto)

**Futuro de índice (index future)**:
Un futuro sobre un índice de bolsa que se liquida en efectivo: el S&P 500 (ES, MES, NES), el Nasdaq-100 (NQ, MNQ, NNQ), el Russell 2000 (RTY, M2K, N2K) y el Dow (YM, MYM, NDOW), cada uno en tres tamaños: E-mini, micro (la décima parte) y nano (la décima parte del micro). Son los únicos futuros que se operan desde la app; los demás solo se ven, porque los de entrega física entran en su periodo de aviso antes del roll.
_Evitar_: índice (que es SPX, NDX o RUT, y no se opera)

**Roll**:
El paso de un futuro continuo de un vencimiento al siguiente, al empezar la sesión que está 5 sesiones antes del último día de negociación del vencimiento que sale; la misma regla vale para el pasado y para el presente. Los dibujos y las alertas se quedan en su precio, aunque el precio salte. Una tenencia no pasa de vencimiento con él: sigue en el suyo hasta que el usuario la cierra.
_Evitar_: rollover, vencimiento

### Exposición

**GEX**:
Gamma exposure en dólares por cada 1% de movimiento del subyacente (fórmula en `docs/SPEC.md` §7.5).

**Métrica**:
`VOL` (volumen del día) u `OI` (open interest del cierre anterior): la N de la fórmula del GEX.

**Barras**:
El GEX neto por strike del 1.er vencimiento.
_Evitar_: niveles (los niveles son los mayores y la zero gamma)

**Barras compuestas**:
Las barras con las dos métricas de su strike a la vez: un tramo de VOL pegado al borde y uno de OI en la punta, cada uno con su signo y en la escala de su métrica. Su largo no son dólares. Con ellas se dibujan los niveles mayores de las dos métricas y no la zero gamma.
_Evitar_: VOL+OI (no se suman)

**Nivel mayor (Major)**:
El strike con mayor GEX neto positivo (`VOL+`) y el de mayor negativo (`VOL−`) de un vencimiento.

**Zero gamma (ZG)**:
Precio interpolado donde el GEX neto por strike del 1.er vencimiento cambia de signo.
_Evitar_: gamma flip (que es otro cálculo, por barrido del spot)

### Cadena

**1.er / 2.º vencimiento**:
Las dos primeras fechas de vencimiento vigentes. En SPY suelen ser 0DTE y 1DTE (el viernes, 0DTE y 3DTE); en una acción con semanales, un martes, son el viernes de esa semana y el de la siguiente.

**DTE**:
Días naturales entre la sesión y un vencimiento: el viernes, el vencimiento del lunes es 3DTE.
_Evitar_: días de sesión, días hábiles

**Movimiento esperado (EM)**:
Lo que el mercado de opciones descuenta que se moverá el subyacente hasta un vencimiento, a 1σ, según la IV en el spot (interpolada entre los dos strikes que lo rodean); nunca menos que en una sesión entera. Cada vencimiento tiene el suyo.
_Evitar_: rango esperado, straddle

**Ventana de strikes**:
Los strikes de un vencimiento que entran en la foto: los que están a menos de un múltiplo fijo (`GEX_EM_MULTIPLE`) de su movimiento esperado del spot (el de la foto anterior), sin pasar nunca de ±`GEX_STRIKE_WINDOW_PCT`, que es también la ventana de un vencimiento sin movimiento esperado; y siempre los 2 strikes más cercanos a cada lado del spot.
_Evitar_: banda

### Tiempo y datos

**Sesión**:
Día de mercado, en fecha ET. La de un futuro continuo es su sesión electrónica, de las 18:00 ET a las 17:00 ET del día siguiente, con la fecha del día en que termina; su horario regular es de 9:30 a 16:00 ET, como el de una acción, en cualquier producto.

**Ciclo**:
Una pasada de refresco por todos los tickers.

**Lote**:
Grupo de contratos pedidos a IB a la vez.

**Foto (snapshot)**:
Los datos crudos de los contratos de la ventana de strikes de un ticker en un ciclo.

**Perfil**:
Una foto elegida para mostrarla; "último" es la más reciente.

**Replay**:
La reproducción de una sesión sobre lo grabado de ella: cada gráfico enseña solo lo que se sabía a la hora del reloj del replay, uno para todos. No es en vivo: nada ordena ni alerta desde él.
_Evitar_: playback, simulación (no hay órdenes simuladas)

**Ticker activo**:
El que tiene al menos una UI suscrita.

**Modo de datos**:
`live`, o `frozen`: los últimos valores al cierre que da IB, "cierre" en la UI.

**Caché de velas**:
Las velas del subyacente que llegaron de IB, guardadas en SQLite por ticker e intervalo. A diferencia de una foto, se pueden volver a pedir a IB: la caché sirve para verlas sin IB y para no pedirlas dos veces.
_Evitar_: grabación de velas

**Intervalo**:
Lo que dura cada vela, en minutos u horas, de los tamaños de barra que da IB.
_Evitar_: temporalidad, timeframe

**Historia**:
Las sesiones de velas que trae cada carga, la última incluida (`CANDLE_HISTORY_SESSIONS`, 20).

**Tramo anterior**:
El bloque de sesiones previas a la primera vela cargada que se pide al desplazarse a la izquierda, y que se suma a la caché de velas.

**Cobertura**:
Hasta qué instante la caché de velas de un ticker e intervalo está completa, sin huecos, desde su primera vela.

**Premarket**:
Las horas de negociación anteriores a la apertura de las 9:30 ET (desde las 4:00 ET). Sus velas se muestran solo si el usuario lo activa, sobre una franja de fondo distinta. Mientras se muestra, cuenta para los indicadores de todo el día (VWAP, medias y RVOL; no para el ATR, que sale de las barras diarias); no para los de la sesión regular (rango de apertura, máximo y mínimo del día anterior, cierre anterior). Apagado, no cuenta para ninguno. No hay premarket en un intervalo que no divide la apertura, ni en el diario.
_Evitar_: horario extendido (incluye también el after-hours, que no se muestra)

**Overnight**:
Las horas de la sesión de un futuro continuo fuera de su horario regular. Sus velas se muestran siempre, sobre la franja de fondo del premarket, y cuentan para los indicadores de todo el día; el interruptor del premarket no les afecta.
_Evitar_: premarket (que es de las acciones, desde las 4:00 ET), sesión nocturna

### Vista

**Lanzador**:
La ventana flotante (⌘K) para buscar un ticker y cambiar a él.
_Evitar_: paleta, buscador

**Pestaña (del Lanzador)**:
Cada uno de los tipos de ticker que muestra el Lanzador: All, Stocks, Futures o Indices. Abre siempre en All.
_Evitar_: filtro, sección (que es Recent o Results)

**Ticker reciente**:
Uno que se cargó bien en este navegador; los más recientes primero, hasta 8. Un ticker que no se pudo cargar no lo es.

**Gráfico**:
Uno de los recuadros de la disposición: un ticker a un intervalo, en vivo o en una sesión o perfil pasados, con sus propias capas.
_Evitar_: ventana (que es la de strikes, el lanzador o la de la app), panel, pane

**Gráfico de contrato**:
Un gráfico que muestra las velas de un contrato de opción de una posición abierta en vez de las de un ticker. Se guarda con su gráfico en la disposición (no en los tickers recientes) y no lleva GEX, liquidez ni indicadores; sus dibujos son los suyos (ADR 0014).
_Evitar_: gráfico de opción, segundo gráfico

**Línea de orden**:
La línea horizontal de una orden viva con precio (el take profit y el stop loss de un Bracket, o cualquier límite o stop) dibujada en un Gráfico de contrato (las de opciones) o en el gráfico de su ticker (las de acciones, nunca en una sesión pasada). Se arrastra para cambiar su precio, salvo las órdenes que esta conexión no puede modificar, que salen con un candado. En el gráfico del ticker salen también las de una Entrada en espera: su entrada y, de una opción, su stop y su objetivo del subyacente, con el contrato en la etiqueta.
_Evitar_: marcador, handle

**Marca de ejecución (Fill Mark)**:
El triángulo que un gráfico dibuja donde se ejecutó una orden de la cuenta, en la vela que contiene la hora de la ejecución y al precio de la ejecución: ▲ verde si fue una compra, ▼ rojo si fue una venta, con la cantidad al lado. Hay una por orden (las ejecuciones que llegan juntas se suman) y se dibuja en el gráfico del contrato ejecutado: las de acciones y ETF en los gráficos de ese ticker, las de opciones solo en su Gráfico de contrato. Cuenta todas las órdenes de la cuenta, también las de TWS y las patas de un Bracket. Dura la sesión en la que se ejecutó y, si la posición de ese contrato sigue abierta, también las siguientes, hasta que se cierre (ADR 0012); los gráficos de sesiones pasadas no las muestran.
_Evitar_: marcador (que es la Línea de orden), operación (que es una ejecución de la cinta), entrada/salida (la forma depende de la compra o venta, no del papel)

**Disposición**:
Cómo se reparte la vista entre uno y seis gráficos, con el tamaño de cada uno. Un gráfico se cierra desde su menú del clic derecho, y la disposición pasa a la que queda sin su hueco; el último no se puede cerrar. Los gráficos que una disposición mayor añade nacen **vacíos** (sin ticker): el usuario se sitúa en uno y abre un ticker. Un clic en una fila de la Cuenta o de la watchlist la carga en el gráfico activo; con ⌘ enfoca el gráfico que ya lo muestra o, si ninguno, lo abre en uno vacío o agrandando la disposición (con seis ocupados, en el activo).
_Evitar_: layout (en la UI sí se llama así), multiventana, plantilla

**Gráfico activo**:
El gráfico de la disposición sobre el que actúan la barra superior, la de dibujo y los atajos; siempre hay uno.
_Evitar_: gráfico seleccionado (seleccionado se dice de un dibujo)

**Capas**:
Lo que un gráfico dibuja además de las velas, y cómo: la métrica y lo que se ve del GEX, de la liquidez y los indicadores.

**Sincronización**:
El ajuste de la disposición por el que un cambio hecho en el gráfico activo se aplica también a los demás gráficos. Tiene un interruptor por grupo: intervalo, indicadores, GEX (la métrica y sus capas) y liquidez. El ticker, la sesión o el perfil pasados y los dibujos nunca se sincronizan. Con un interruptor apagado, cada gráfico es independiente en ese grupo.
_Evitar_: enlazar, link, espejo

**Tema**:
Un juego de colores y de estilo de velas, con nombre, que viste toda la app: el fondo, las velas y su volumen, la rejilla, lo que se dibuja encima y la interfaz alrededor. Hay uno para toda la app, no uno por gráfico.
_Evitar_: skin, estilo, apariencia, paleta (que es como no se llama el lanzador)

### Liquidez

**Operación**:
Una ejecución de la cinta (Time & Sales), tal como llega de IB con `reqTickByTickData(…, "Last")`.
_Evitar_: print, trade

**Grupo**:
Las operaciones de un mismo segundo, lado y tipo de mercado, sumadas: su precio medio ponderado por volumen, su volumen en acciones y su número de operaciones. Es lo que se envía y lo que se dibuja.

**Lado**:
Compra (al ask o por encima), venta (al bid o por debajo) o entre medias, según el bid/ask de Level 1 en el momento de la operación. Las operaciones fuera de bolsa no tienen.

**Fuera de bolsa**:
Una operación comunicada a un TRF (dark pools, internalizadores), no ejecutada en un libro visible.

**Burbuja**:
Un grupo que está en el 1 % de más volumen de la sesión (percentil 99 de los grupos), dibujado como un círculo detrás de las velas.

**Libro**:
El libro de órdenes SMART de un ticker en IB: la suma por precio de los libros de las bolsas contratadas, `LIQ_DEPTH_ROWS` filas por lado. Solo tiene la liquidez visible de esas bolsas. _Evitar_: order book, DOM.

**Muestra**:
El estado del libro en un momento (precio y tamaño de cada nivel de bids y asks), tomado cada `LIQ_SAMPLE_SECONDS`.

**Mapa de liquidez**:
Las muestras detrás de las velas, más brillantes cuanto más tamaño espera: como muros (por defecto), solo los muros; como puntos, el mapa de calor de todas, una columna por muestra y una fila por precio. _Evitar_: heatmap (en la UI).

**Muro**:
Un precio con mucho tamaño en espera que se mantiene: en las muestras, al menos el 60 % (o lo elegido) del percentil 98 de los tamaños de la sesión, durante al menos un minuto (o lo elegido), con huecos de hasta 20 s. En el mapa de liquidez en modo muros, una barra horizontal desde que aparece hasta que se va.
_Evitar_: pared, nivel (que es un precio del libro, o un nivel del GEX)

**Muro vivo**:
Un muro que sigue en el libro en la última muestra (o se fue hace como mucho 20 s); lleva su tamaño a la derecha.

### Indicadores

**Indicador**:
Una línea calculada de las velas del intervalo mostrado y dibujada sobre ellas; cambia con el intervalo.
_Evitar_: estudio, overlay

**Media móvil (SMA N)**:
La media simple del cierre de las últimas N velas, aunque sean de sesiones anteriores: SMA 20, SMA 50, SMA 200.
_Evitar_: MA, EMA (que es otra, exponencial)

**VWAP**:
El precio medio ponderado por volumen desde la apertura de la sesión; vuelve a empezar en cada sesión. Un índice no tiene, porque sus velas no traen volumen.
_Evitar_: precio medio

**Rango del premarket (PMH / PML)**:
El máximo y el mínimo de las velas del premarket de la sesión. Se dibujan como dos niveles a lo largo de la sesión, solo mientras el premarket se muestra, y se mueven hasta la apertura de las 9:30 ET; las alertas los vigilan desde entonces.
_Evitar_: rango de apertura (que es del horario regular)

**Rango del overnight (ONH / ONL)**:
El máximo y el mínimo del overnight de un futuro continuo, desde las 18:00 ET hasta su apertura regular. Es su Rango del premarket: se dibuja y se vigila igual.
_Evitar_: rango del premarket (que es de las acciones)

**Rango de apertura (Opening Range, OR)**:
El máximo y el mínimo de los primeros N minutos de la sesión (5, 15 o 30), contados desde la apertura de las 9:30 ET. Se dibujan como dos niveles que empiezan cuando la ventana termina, y solo si las velas del intervalo mostrado la cubren exacta. El premarket no cuenta: el rango es solo del horario regular, con el premarket mostrado o no.
_Evitar_: ORB (que es la ruptura del rango, no el rango), rango inicial

**Cierre anterior (Previous Close, PC)**:
El precio de cierre de la sesión regular anterior a la última que muestra el gráfico (para los niveles de ATR, el cierre oficial de la barra diaria); el ancla de los niveles de ATR.
_Evitar_: cierre de ayer (con un fin de semana o festivo de por medio no es ayer)

**ATR**:
El rango verdadero medio de 14 sesiones, calculado al cierre anterior con el suavizado de Wilder sobre las barras diarias de IB (horario regular, alrededor de un año), como el `ta.atr(14)` de TradingView. El rango verdadero de una sesión incluye el hueco con el cierre de la sesión previa. Es un solo número para todo el día: la sesión en curso no entra, ni el pre-market. Necesita 15 barras diarias; con menos no hay ATR.
_Evitar_: rango diario, volatilidad (que es la implícita de las opciones)

**ATR de velas (Candle ATR)**:
El rango verdadero medio de las últimas 14 velas cerradas de un intervalo intradía, con el suavizado de Wilder. Cambia con cada vela que cierra. Es la medida con la que un Trail gestionado calcula su distancia; no es el ATR, que sale de las barras diarias y es un solo número para todo el día.
_Evitar_: ATR intradía, ATR a secas

**Niveles de ATR**:
Líneas a un porcentaje del ATR sobre y bajo el Cierre anterior (25 %, 50 %, 75 % y 100 %, cada par activable), dibujadas solo sobre la última sesión. Miden cuánto del rango diario típico lleva recorrido el precio; el de 100 % es "±1 ATR". No son el Movimiento esperado, que sale de las opciones y cuelga del precio del momento, no del Cierre anterior.
_Evitar_: bandas de ATR, canal

### Internos del mercado

**Internos del mercado (market internals)**:
Medidas de todo un mercado (NYSE o NASDAQ), no de un ticker: cuántas acciones suben o bajan y con cuánto volumen. Son iguales en cualquier gráfico y solo existen en la sesión regular. Vienen de índices de IB (`TICK-NYSE`, `AD-NASD`…) que necesitan el NYSE Global Index Feed y el NASDAQ Global Index Data Service.
_Evitar_: amplitud (que es solo una de ellas, el ADD)

**TICK**:
Las acciones del mercado cuyo último cambio de precio fue al alza menos las que fue a la baja, en cada instante. Es una foto, no un acumulado: salta mucho de un segundo a otro.
_Evitar_: tick (que es un cambio de precio de un ticker)

**TRIN (índice Arms)**:
`(avanzan / bajan) / (volumen al alza / volumen a la baja)`. Por debajo de 1 el volumen acompaña a las que suben; por encima, a las que bajan. No dice de qué lado está el mercado: en un día en que caen casi todas puede ser alcista. Por eso no entra en el MIS, que solo lo enseña.

**ADD**:
Las acciones del mercado que en ese momento suben respecto al cierre anterior menos las que bajan. El MIS usa su ratio, `(avanzan − bajan) / (avanzan + bajan)`, no el neto.
_Evitar_: A/D line (que es su suma de un día a otro)

**VOLD**:
El volumen de las acciones que avanzan menos el de las que bajan, desde la apertura. El MIS usa su ratio, `(al alza − a la baja) / (al alza + a la baja)`, no el neto.

**Market Internals Score (MIS)**:
Un número de −100 a +100 que combina TICK, ADD y VOLD de un mercado (o de los dos, a medias), cada uno llevado a −1…+1 con un tope. Por encima de cero la compra es general; por debajo, la venta; cerca de cero, el mercado va mixto. Sin ADD ni VOLD no hay MIS. Es del mercado y no de un gráfico: se ve una sola vez, en el panel de mercado (spec 68).
_Evitar_: indicador (que se calcula de las velas del ticker), breadth

**Panel de mercado**:
El panel único de la página, bajo los gráficos, con lo que es del mercado y no de un ticker: hoy el MIS de la sesión, entera a la vista y con un punto por minuto. Se enciende desde la barra superior y se pliega a su lectura.
_Evitar_: panel inferior, subpanel

### Alertas

**Alerta**:
El aviso (popup, sonido y, si se piden, voz y notificación del sistema) de que en un ticker de los gráficos pasó algo: un Cruce, un Muro nuevo, un Muro que se va o un RVOL de 2× o más. No es una orden ni la provoca, y no se guarda (ADR 0023).
_Evitar_: aviso (que es cualquier popup), alarma, notificación (que es la del sistema)

**Cruce**:
El precio en vivo pasa de un lado de un nivel al otro: un Nivel mayor, la Zero gamma, el VWAP, el máximo o mínimo del Rango de apertura o del día anterior, o una Línea horizontal. Un nivel que se mueve por encima de un precio quieto no es un Cruce.
_Evitar_: toque, ruptura (que da a entender que se mantiene al otro lado)

**Gráfico fuente**:
De los gráficos que muestran un ticker en vivo, el de menor intervalo: de sus velas y sus capas salen las Alertas de ese ticker.
_Evitar_: gráfico activo (que es otro)

### Compañero

**Compañero (Companion)**:
El agente de IA que, encendido, mira los tickers de los gráficos y las tenencias y hace Recomendaciones según el Playbook. Solo aconseja: no envía, cambia ni cancela órdenes (ADR 0024).
_Evitar_: bot, robot, señales, copiloto

**Recomendación**:
La tarjeta del Compañero: una acción (esperar, Apertura larga o corta, parcial, Cierre, mover el stop), sus precios, qué la invalida, la regla del Playbook y la confianza. Nunca lleva cantidad.
_Evitar_: señal, Alerta (que es un hecho del mercado, sin criterio), orden

**Playbook**:
El documento del usuario con sus reglas de trading, cada una con su identificador, que el Compañero sigue y cita.
_Evitar_: estrategia, prompt, skill

**Resumen de mercado (briefing)**:
Lo que se manda al Compañero en cada llamada: precio, velas, niveles, volumen, muros y tenencias de un ticker, diciendo lo que falta o está viejo.
_Evitar_: foto (que es la de la cadena de opciones), contexto

**Estado de la tarjeta**:
Si una Recomendación sigue en pie. Se calcula en la página, no se guarda. Una tarjeta está **activa** hasta lo primero que le pase. Una de entrada queda **tomada** (una ejecución en su dirección), **invalidada** (se cumplió su invalidación), **caducada** (el precio se alejó de la entrada, o pasó la hora de N1) o **sustituida** (hay otra más nueva del ticker). Una de gestión queda **seguida** (la ejecución o el stop que pedía), **sustituida** (hay otra más nueva de la Tenencia) o **ya no aplica** (la Tenencia se cerró de otra forma). Un esperar y las respuestas en palabras no tienen estado.
_Evitar_: cumplida, cancelada, vencida

**Diario del compañero**:
El registro de las llamadas al Compañero (con Recomendación o sin ella), de sus Recomendaciones, de lo que hizo el precio después y de la Medida de la gestión. No es el Diario de operaciones.
_Evitar_: diario de operaciones, historial

**Medida de la gestión**:
Lo que un Cierre, un parcial o un mover el stop ahorró o costó frente a seguir con el stop y el take profit que tenía la Tenencia, a los 60 minutos o hasta la hora de S4: en R (la distancia del precio al stop), o en ATR si no había stop. Con un stop o un take profit en el precio medio no se mide.
_Evitar_: rendimiento, P&L

**Setup**:
Una entrada del Playbook (E1–E4) con sus condiciones medibles: qué tiene que hacer el precio con un nivel y con la vela de confirmación.
_Evitar_: señal, patrón, oportunidad

**Detector**:
El código que busca un Setup en las velas y los niveles de un ticker, lleva su estado (armado, confirmado, invalidado) y calcula sus precios: entrada, stop y objetivo. No llama al modelo (ADR 0029).
_Evitar_: escáner, Alerta (que es un hecho del mercado sin regla del Playbook)

**Banco de pruebas**:
Los Detectores, y si se pide una muestra al Compañero, pasados por las sesiones grabadas para medir el Playbook. Sus resultados no van al Diario del compañero.
_Evitar_: backtest, Replay (que es el de la página, para mirar)

### Dibujos

**Dibujo**:
Lo que el usuario pone a mano sobre el gráfico de un ticker, anclado a instantes y precios: se ve en todos sus intervalos y sesiones.
_Evitar_: marcador, anotación, overlay

**Herramienta de dibujo**:
Cada botón de la barra lateral que crea un tipo de dibujo; el cursor es la que no dibuja.

**Línea horizontal**:
Un dibujo de un solo precio, a todo el ancho del gráfico.
_Evitar_: barra horizontal (barras son las del GEX, y un muro se dibuja como una), nivel

**Línea de tendencia**:
Un dibujo de un segmento entre dos puntos (instante y precio), sin prolongar.
_Evitar_: trendline, recta

**Posición (larga o corta)**:
Un plan de operación dibujado, no una orden: una entrada, un stop y un objetivo (precios) entre un inicio y un fin (instantes). En la larga el objetivo está por encima de la entrada; en la corta, por debajo.
_Evitar_: operación (que es una ejecución de la cinta), trade

**R:R**:
Lo que hay de la entrada al objetivo entre lo que hay de la entrada al stop.
_Evitar_: ratio, riesgo/beneficio

### Cuenta

**Cuenta**:
El cajón de la parte baja de la app, abierto o cerrado, que muestra la cuenta de brokeraje: su número, su modo (paper o live), su saldo y P&L del día, sus tenencias y sus órdenes activas. Muestra y, desde sus tenencias, permite el Cierre y el Cierre de la mitad (ver Trading). Es uno para toda la app, no uno por gráfico.
_Evitar_: panel (que se evita para el gráfico), portafolio

**Tenencia**:
Lo que el broker dice que hay abierto en la cuenta: un valor (acción, opción o un vencimiento de un futuro) con su cantidad, su coste y su valor de mercado. No es un dibujo: no se confunde con la posición.
_Evitar_: posición (que es el plan dibujado)

**Flash de P&L (P&L flash)**:
El destello breve, verde en ganancia y rojo en pérdida, de la fila de una tenencia y de sus gráficos cuando su P&L no realizado alcanza un **escalón**: un % elegido en los Ajustes para las opciones, las acciones o los futuros. Solo al alejarse de cero, y un escalón no se repite hasta que el P&L vuelve al anterior. No es una alerta: no suena ni abre un popup.
_Evitar_: alerta, aviso

**Tab de tenencias (position tab)**:
Un grupo propio en el que el usuario reparte sus tenencias para organizarlas. **General** siempre está (se renombra, no se cierra) y recibe toda tenencia sin asignar y las de un tab que se cierra. Solo organiza lo que se ve: no cambia las órdenes ni los atajos.
_Evitar_: carpeta, grupo, portafolio, watchlist

**Orden activa**:
Una orden viva en el broker, puesta desde cualquier aplicación (trade-kit, TWS…), que aún no se ha ejecutado del todo ni se ha cancelado.
_Evitar_: operación (que es una ejecución de la cinta), trade

### Watchlist

**Watchlist**:
La lista única del usuario de tickers que sigue, mostrada en la barra lateral derecha, abierta o cerrada, con su último precio y su cambio del día. Es una para toda la app, no una por gráfico, y se guarda en el backend con su orden.
_Evitar_: lista de seguimiento, favoritos, tickers grabados (que son otra cosa)

**Tickers grabados (recorded tickers)**:
Los tickers que el backend graba siempre, haya o no un cliente mirándolos (`gex_watchlist` para el GEX, `liq_watchlist` para la liquidez). Se eligen solo en Settings (no hay variable de entorno) y, hasta entonces, no hay ninguno. No tienen relación con la Watchlist del usuario, aunque los ajustes lleven "watchlist" en el nombre.
_Evitar_: watchlist (que es la lista del usuario)

**Ticker cargado (loaded ticker)**:
Un ticker cuyo GEX, o cuya liquidez, el usuario activó con el botón del gráfico (**Load GEX**, **Load liquidity**); son dos interruptores independientes por ticker. Solo un ticker cargado, o grabado, pide a IB la cadena de opciones o los trades y el libro: abrir un ticker ya no lo hace. Vale para el ticker en todos los gráficos y se mantiene hasta que el usuario lo apaga o el backend se reinicia. Un ticker grabado aparece siempre como cargado y no se puede apagar desde el botón. Mostrar los niveles y las burbujas es aparte: con el ticker sin cargar se ve lo ya grabado.
_Evitar_: ticker activo (que es el que muestra el gráfico activo), suscrito

### Ajustes

**Ajustes (Settings)**:
La ventana, abierta con ⌘,, y el conjunto de valores del sistema que el usuario puede cambiar desde ella: la conexión con IB, lo que se graba, el libro de liquidez, la historia de velas y el nivel del log. Forman parte del Estado guardado: viven en el backend y las comparten todos los clientes.
_Evitar_: preferencias (que son las del tema, el layout y las capas, con sus propios menús), configuración

**Valor del entorno (environment value)**:
El valor de un ajuste que viene de `.env` o de las variables de entorno del sistema, o su valor por defecto si no hay ninguno. Es el que rige mientras el usuario no fije una anulación.
_Evitar_: valor por defecto (el del entorno puede no ser el de fábrica)

**Anulación (override)**:
El valor de un ajuste que el usuario fijó en Ajustes y que prevalece sobre el valor del entorno hasta que lo restablece. Un ajuste sin anulación hereda el valor del entorno.
_Evitar_: sobrescritura, configuración del usuario

**Estado guardado (kept state)**:
Todo lo que la interfaz recuerda del usuario entre sesiones: los Ajustes (sus anulaciones) y las preferencias de vista (tema, layout, capas, indicadores, intervalo, tickers recientes, avisos, el cajón de la cuenta, los tabs de tenencias y el panel de la watchlist). Es uno solo, el mismo para todos los clientes (el navegador y la app de escritorio), y vive en el backend. Cada elemento se guarda entero y gana la última escritura. Los dibujos y la lista de la Watchlist son datos aparte y no forman parte de él.
_Evitar_: configuración, localStorage, perfil

### Trading

**Apertura larga / corta (Open Long / Open Short)**:
Abrir algo que gana si el precio sube (larga) o baja (corta). En acciones y en futuros de índice, la larga compra y la corta vende lo que no se tiene; en opciones, la apertura es siempre una compra: un call es la larga y un put la corta, y nunca se venden opciones al descubierto. La de un futuro de índice va siempre al vencimiento frontal y necesita un stop. **Apertura** es cualquiera de las dos: añade riesgo y nunca reduce ni invierte una tenencia en sentido contrario.
_Evitar_: comprar, vender, posición (que es el plan dibujado), operación (que es una ejecución de la cinta), trade

**Entrada en espera (Waiting Entry)**:
Una Apertura enviada desde una posición dibujada que todavía no se ha ejecutado, porque espera a que el precio del subyacente toque la entrada del dibujo. Toma de él sus precios al enviarse y desde entonces es independiente: mover o borrar el dibujo no la cambia. Caduca al final de la sesión y se cancela antes si el precio toca el stop o el objetivo sin haber entrado, si se alcanza el Límite de pérdida diaria o si salta el Freno. Hay una como mucho por dibujo. Cerrar una tenencia del mismo contrato no la cancela.
_Evitar_: posición pendiente, orden del dibujo, Bracket pendiente (que aún no se ha enviado)

**Cierre (Close)**:
Aplanar una tenencia, sea larga o corta, cancelando antes su Bracket. Nunca añade riesgo y el Límite de pérdida diaria nunca lo bloquea.
_Evitar_: vender, salida

**Cierre de la mitad (Close Half)**:
Cerrar la mitad de una tenencia, redondeada hacia arriba, tras reducir sus Brackets al tamaño que queda. Con una sola acción o contrato equivale a un Cierre.
_Evitar_: cierre parcial, escalar

**Stop de break-even (Break-Even Stop)**:
Poner el stop de una tenencia entera en su precio medio, cuando el mercado ya está del lado del beneficio: sube el stop loss de su Bracket o, si no lo tiene, lo crea. Nunca añade riesgo y el Límite de pérdida diaria nunca lo bloquea.
_Evitar_: stop a cero, breakeven

**Trailing de break-even (Break-Even Trail)**:
Cambiar el stop de una tenencia entera por un Trail gestionado que arranca en su precio medio y sigue al precio a la distancia que había entre el mercado y ese precio al pedirlo. El take profit de su Bracket se mantiene, y cuando uno de los dos se ejecuta el otro se cancela. Nunca añade riesgo y el Límite de pérdida diaria nunca lo bloquea.
_Evitar_: trailing a cero

**Orden de protección**:
Un stop, un take profit o un Trail gestionado sobre una tenencia entera, puesto con un clic en el gráfico a un precio elegido a mano. Si la tenencia ya tiene una del mismo tipo, la mueve en vez de crear otra; un stop y un trailing se sustituyen entre sí. Nunca añade riesgo y el Límite de pérdida diaria nunca la bloquea.
_Evitar_: orden condicionada, orden de salida

**Trail gestionado (Managed Trail)**:
Un stop de una tenencia que la app mueve detrás del precio, siempre a favor y nunca en contra. El stop es una orden real que descansa en IB: si la app se cierra o pierde la conexión, se queda en su último nivel y sigue protegiendo, pero deja de seguir al precio. En una opción sigue a su prima o al precio de su subyacente (entonces mueve su Stop del subyacente). Solo se aleja del precio si el usuario lo arrastra. Puede esperar a un precio de activación: hasta que se alcanza, es un stop fijo. Es distinto del trailing stop, que mueve IB también con la app cerrada.
_Evitar_: trailing de la app, stop dinámico, trailing mental

**Barra de orden**:
La línea horizontal con el precio que sigue al cursor mientras está armado el atajo de una Orden de protección; roja donde la orden sería rechazada por quedar del lado equivocado del mercado. Un clic la coloca y la desarma.
_Evitar_: cursor de orden, línea fantasma

**Presupuesto (Budget)**:
El dinero que cada Apertura puede gastar o, en un futuro, inmovilizar como Margen: un porcentaje fijo del cash de la cuenta, uno para las acciones, otro para las opciones y otro para los futuros, recalculado en cada Apertura. No hay una bolsa para el día. Sin cash conocido no hay Presupuesto y se rechaza la Apertura que lo necesite.
_Evitar_: presupuesto diario, bolsa, asignación

**Margen (initial margin)**:
El dinero que IB retiene para abrir un contrato de futuros, según lo que pide en ese momento. No es un coste ni un límite de lo que se puede perder: de eso se ocupa el Riesgo.
_Evitar_: coste, valor nocional (precio por multiplicador)

**Cantidad automática (Auto Quantity)**:
La cantidad que sale cuando el usuario deja la cantidad en blanco: en una Apertura con un Riesgo fijado, la Cantidad por riesgo; si no, las acciones o contratos enteros que el Presupuesto paga al precio de entrada o, en un futuro, a su Margen por contrato.

**Riesgo (Risk)**:
Lo que una Apertura puede perder si se ejecuta su stop: un porcentaje fijo del net liquidation, uno para las acciones, otro para las opciones y otro para los futuros, recalculado en cada Apertura. En opciones es una estimación (Pérdida por contrato). Sin net liquidation conocido (o si es ≤ 0) no hay Riesgo y se rechaza la Apertura que dimensionaría. No cuenta el deslizamiento ni las comisiones. Es distinto del sentido general de «añadir riesgo» (lo que hace una Apertura y nunca un Cierre).
_Evitar_: R, riesgo por posición

**Cantidad por riesgo (Risk Quantity)**:
Las acciones enteras que el Riesgo paga a la distancia entre el precio de entrada y el stop, o los contratos enteros que paga a su Pérdida por contrato (en un futuro, a esa distancia por su multiplicador), limitados por lo que paga el Presupuesto (si lo hay) y por el poder de compra (si IB lo da; en un futuro, por los fondos disponibles, que son los que pagan su Margen). En acciones necesita un stop; sin él se rechaza la Apertura. En opciones, sin stop, cada contrato cuenta por su prima entera.

**Stop del subyacente (Underlying Stop)**:
El stop de una tenencia de opciones puesto a un precio del subyacente, no de la prima: cuando el subyacente lo cruza (hacia abajo en un call, hacia arriba en un put), la opción se vende a mercado. Se define en la Apertura o se pone después, sobre la tenencia ya abierta, en el gráfico del subyacente; entonces sustituye su stop y su take profit sobre la prima. Comparte orden con el **Objetivo del subyacente**. Es el único stop de la tenencia: uno puesto después sobre la prima (stop, trailing o break-even) lo sustituye, y no admite a su lado un take profit sobre la prima ni un Bracket.
_Evitar_: stop hipotético, stop mental, stop condicionado

**Objetivo del subyacente (Underlying Target)**:
El precio del subyacente al que una tenencia de opciones toma beneficio, al otro lado de su **Stop del subyacente** (hacia arriba en un call, hacia abajo en un put). Va en la misma orden que el stop, como una segunda condición unida con «o», así que la opción se vende una sola vez, a mercado, por el primero que se cruce; sin stop, la orden lleva solo la suya. Lo pone la Entrada en espera de una opción, con el objetivo del dibujo, o una Apertura pendiente de opciones, o se pone después sobre la tenencia ya abierta, en el gráfico del subyacente; entonces sustituye su take profit sobre la prima, y no se admite si la tenencia tiene un stop sobre la prima. Se mueve sin mover el stop; lo quita todo lo que sustituye al Stop del subyacente por un stop sobre la prima y, con la opción en cartera, la cruz de su línea, que quita solo el objetivo.
_Evitar_: take profit condicionado, objetivo de la prima

**Pérdida por contrato (Loss per Contract)**:
Lo que se estima que pierde un contrato comprado si el subyacente llega al Stop del subyacente: la delta del contrato por la distancia entre el precio del subyacente y el stop, por 100 acciones, y nunca más que la prima pagada. Es una estimación: no cuenta la gamma, el paso del tiempo, los cambios de volatilidad, el deslizamiento ni las comisiones.
_Evitar_: pérdida máxima (que es la prima entera)

**Bracket**:
El stop loss y el take profit de una tenencia, que quedan al otro lado de la entrada (el stop de una larga por debajo, el de una corta por encima). Nace con una Apertura o se pone después sobre una tenencia ya abierta, con las dos patas o con una sola; una tenencia no tiene nunca más de un stop ni más de un take profit.
_Evitar_: OCO, órdenes asociadas

**Fuera de horario (outside RTH)**:
El premarket (4:00 a 9:30 ET) y el after-hours (16:00 a 20:00 ET) de un día de mercado, en los que las acciones se negocian pero IB solo trabaja órdenes límite. Una orden de acciones enviada entonces toma la forma que trabaja en esas horas: la entrada y el Cierre son límites, y el stop un stop límite. Son las horas que lista IB, que pueden empezar la noche anterior. No incluye los días sin mercado, en los que la orden espera a la apertura.
_Evitar_: horario extendido

**Bracket pendiente**:
Las patas de un Bracket dibujadas en el gráfico y todavía sin enviar a IB: se arrastran para fijar su precio, se quitan una a una y se envían juntas con Transmit. Solo incluye las patas que la tenencia no tiene. Hay uno a la vez y no se guarda.
_Evitar_: borrador, orden no transmitida (que en TWS ya existe en IB), Posición (que es el plan dibujado)

**Apertura pendiente**:
Una Apertura de acciones, de un Futuro de índice o de opciones dibujada en el gráfico y todavía sin enviar a IB (ajuste **Open shares from**, **Open futures from** u **Open options from**, en `Chart`): la entrada sigue al precio en vivo, su stop loss y su take profit se arrastran, se añaden o se quitan (el stop de un futuro o de una opción no se quita), y se envía con Transmit. La de opciones se dibuja en el gráfico del subyacente, con su Stop y su Objetivo del subyacente, y solo existe con la Selección de contrato automática. No coexiste con un Bracket pendiente: hay una sola cosa pendiente a la vez, y no se guarda.
_Evitar_: borrador, orden no transmitida, Posición (que es el plan dibujado)

**Límite de pérdida diaria (Daily Loss Limit)**:
El porcentaje del net liquidation que se puede perder en el día. Alcanzado, se rechazan las Aperturas, largas y cortas; también se rechazan si no se puede comprobar. Sin él configurado no se abre nada.
_Evitar_: stop diario

**Freno (Trading Brake)**:
Las dos reglas opcionales que rechazan Aperturas por cómo va el día, además del Límite de pérdida diaria: la Pausa por racha y el Máximo de Aperturas. Basta con que salte una. Cuenta todo lo que hace la cuenta conectada en la fecha ET, venga de la app o de TWS. En live, aflojarlo no vale hasta el día siguiente; endurecerlo vale al instante. Nunca bloquea un Cierre.
_Evitar_: anti-tilt, bloqueo

**Pausa por racha (Losing Streak Pause)**:
La regla del Freno que rechaza Aperturas durante unos minutos tras varias Idas y vueltas perdedoras seguidas en el día, desde el cierre de la última. Un Scratch ni suma ni corta la racha; solo la corta una ganadora, así que tras la pausa otra pérdida empieza otra. Al empezar cancela las Entradas en espera.
_Evitar_: cooldown, castigo

**Máximo de Aperturas (Daily Open Limit)**:
La regla del Freno que rechaza más Aperturas cuando el día ya tiene las permitidas. Cuenta cada orden de entrada con algo ejecutado, también la que añade a una tenencia; una Entrada en espera reserva su hueco mientras espera.
_Evitar_: límite de operaciones (una operación es una ejecución de la cinta)

**Diario de operaciones (Trading Journal)**:
El historial de las Idas y vueltas de la cuenta, vengan de la app o de TWS, con sus cifras: cuántas se ganan, su R media y su P&L, también por hora de entrada y por Setup. Las de paper y las de live nunca se suman.
_Evitar_: Diario del compañero (que es el de sus Recomendaciones), historial de la cuenta

**Ida y vuelta (Round Trip)**:
Todo lo que pasa con un contrato desde que la cuenta deja de estar plana en él hasta que vuelve a estarlo: lo que se añade y los cierres parciales son de la misma. Una ejecución que invierte la tenencia cierra una y empieza otra. Cuenta entera en la fecha ET de su cierre, aunque parte se cerrara antes. Si se entró antes de que el Diario la conociera, su entrada es desconocida: cuenta el P&L que da IB, pero no tiene R ni hora. En la interfaz, «Trade».
_Evitar_: operación (que es una ejecución de la cinta), posición (que es el plan dibujado)

**R**:
Lo que se perdía, en dinero, si se ejecutaba el primer stop que tuvo una Ida y vuelta; con un Stop del subyacente, su Pérdida por contrato estimada. Mover el stop no la cambia y añadir a la tenencia la aumenta en lo añadido. Sin stop no hay R. El resultado de una Ida y vuelta se da en múltiplos de ella.
_Evitar_: Riesgo (que es el porcentaje que dimensiona una Apertura), R:R (que es del plan dibujado)

**Scratch**:
Una Ida y vuelta que ni gana ni pierde: su P&L neto queda a 0,1R o menos de cero o, sin R, es cero. No cuenta en el porcentaje de ganadoras.
_Evitar_: break-even (que es un stop en el precio medio)

**Curva de rendimiento (Performance)**:
El P&L neto realizado de las Idas y vueltas, acumulado por la fecha ET de su cierre, en dólares o en porcentaje del capital. En porcentaje encadena lo que rinde cada día sobre el capital con que empieza, así que un Movimiento de capital no cuenta como ganancia ni pérdida. No incluye lo que sigue abierto.
_Evitar_: curva de equity, curva de saldo (que incluirían lo abierto)

**Capital inicial (Starting capital)**:
El dinero de la cuenta al empezar el Diario de operaciones, escrito por el usuario. Cada cuenta tiene el suyo.
_Evitar_: saldo, liquidación neta (que son los que da IB), Presupuesto

**Movimiento de capital**:
Un depósito o una retirada de la cuenta, con su fecha, escrito por el usuario. Cuenta desde el inicio de ese día.
_Evitar_: transferencia, aportación

**Índice de referencia**:
Aquello con lo que se compara la Curva de rendimiento: el S&P 500, por el precio de SPY, o el Nasdaq-100, por el de QQQ, sin dividendos.
_Evitar_: benchmark, Nasdaq a secas (que puede ser el Composite)

**Rechazo de IB (IB rejection)**:
El aviso de que IB ha rechazado, después de aceptarla la app, una orden que la app envió (margen insuficiente, por ejemplo). Se muestra fijo en la barra superior hasta que el usuario lo descarta, y solo para órdenes de esta app, no de otras aplicaciones.
_Evitar_: error de orden, fallo

**Selección de contrato**:
Cómo se elige el contrato de una Apertura de opciones: **automática** (el mejor según volumen, delta, spread e IV, como hace trade-kit) o **manual** (el usuario lo elige de la cadena de los dos primeros vencimientos). El Presupuesto, el Límite de pérdida diaria y los filtros de contrato (volumen, spread y delta mínimos) rigen en las dos: un contrato elegido a mano que no los cumple se rechaza.

**IV Rank**:
Dónde está la volatilidad implícita actual del subyacente entre la más baja y la más alta de su último año, de 0 a 100 %. Es del subyacente, no de un contrato. No cuentan los días pasados en que IB da un único valor (apertura, máximo, mínimo y cierre iguales), porque los hay falsos.
_Evitar_: percentil de IV (que cuenta los días por debajo, y no se calcula)

**IV / HV**:
La volatilidad implícita actual del subyacente entre su volatilidad histórica (la realizada de 30 días que calcula IB): por encima de 1, las opciones descuentan más movimiento del que ha habido.
_Evitar_: prima de volatilidad, spread de volatilidad (spread es el del bid/ask)

**Filtro de IV**:
Los topes opcionales de IV Rank y de IV / HV por encima de los cuales no se compra una opción del subyacente, porque está cara. Con la Selección automática rechaza la Apertura; un contrato elegido a mano solo se avisa. Una medida sin datos no rechaza, se avisa de que falta. Sin topes configurados no existe.
_Evitar_: chequeo de IV, filtro de contrato (los de volumen, delta y spread miran cada contrato)
