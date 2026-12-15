# 55. El Bracket de una tenencia, en el gráfico

Estado: implementado y aceptado en PAPER (2026-12-15).

El stop loss y el take profit de una tenencia abierta se previsualizan y ajustan en el gráfico y se envían con **Transmit**, como en TradingView. Sustituye al modal de la spec 45. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Bracket**, **Bracket pendiente**, **Tenencia**, **Línea de orden**, **Orden de protección**). ADR: [0022](../../docs/adr/0022-bracket-previewed-on-the-chart.md); también 0007, 0010, 0013, 0019 y 0020. UI en inglés (ADR 0001).

## Alcance

- Solo tenencias ya abiertas: largas y cortas de acciones, y opciones largas.
- `BracketDialog` se elimina, con sus sliders y campos de precio y %.
- **Fuera**: previsualizar una Apertura, teclear el precio de una pata, elegir la cantidad, y los atajos Alt+S, Alt+P y Alt+Shift+S, que no cambian.

## Iniciar

- El botón **Bracket** de la fila de la tenencia y **Create Bracket** de su menú: si el instrumento no está a la vista, lo abren en el gráfico activo (Gráfico de contrato para una opción; última sesión del ticker para acciones) y crean el Bracket pendiente con las patas que faltan.
- La respuesta de `GET /api/bracket` que llega tarde no hace nada si entretanto se pidió otro, se pulsó Escape, se trabajó sobre el Bracket pendiente o cambió el gráfico activo o su instrumento.
- La línea de entrada tiene los botones **TP** y **SL**, solo para las patas que faltan. Un clic añade la pata a la última distancia usada; un arrastre la deja donde se suelta. Con un Bracket pendiente ya abierto, añaden la pata a ese.
- Un trailing stop cuenta como stop.
- Con las dos patas ya puestas, el botón y la entrada del menú están deshabilitados con el motivo (arrastrar sus líneas).
- Si el backend dice que la tenencia no es elegible (`eligible: false`), no hay previsualización y se avisa del motivo.

## Bracket pendiente

- Una línea punteada por pata, distinta de las líneas de órdenes vivas, con precio, % desde el precio medio (con el signo del precio) y resultado en dólares para la cantidad que cubriría. Arrastrable, con ✕ para quitarla. Sin patas, desaparece.
- El precio se ajusta al tick de la opción o de la acción.
- Empieza en las últimas distancias usadas (`bracket` en el estado guardado; 5/10 % en acciones y 30/50 % en opciones la primera vez). Si el mercado ya pasó esa distancia, a un tick del mercado por su lado.
- Una pata en el lado equivocado del mercado (arrastrada allí, o sobrepasada por el mercado mientras está pendiente) se pone roja y bloquea **Transmit**, con el motivo. No se mueve sola.
- Hay uno solo en toda la app. Sobrevive a un cambio de intervalo. Se descarta sin enviar si su gráfico cambia de instrumento o de sesión (o no llega a mostrar el suyo: la carga falla o se carga otro antes), si cambia la cantidad de la tenencia (o se cierra), o si se inicia otro.
- Si una pata pasa a existir como orden viva mientras está pendiente (un atajo de protección, TWS), sale del Bracket pendiente.
- Escape lo descarta; con una Barra de orden armada, el primer Escape desarma la barra.

## Transmit

- Una barra junto a la línea de entrada con **Transmit** y **✕**. PAPER envía con un clic; LIVE pide un segundo clic. Enter no transmite.
- El segundo clic de LIVE tiene que ser deliberado: un doble clic, o un clic en el medio segundo siguiente al primero, no envía. La confirmación caduca a los 5 segundos, y se anula si una pata se pone roja o se pierde IB.
- Mientras envía, no se puede arrastrar, descartar ni repetir.
- Dos patas nuevas cubren la tenencia entera. Si la tenencia ya tiene una, la nueva toma la cantidad pendiente de la existente, que se cancela y se reenvía (ADR 0020), y la barra lo avisa antes (p. ej. `Resends the stop · 3 of 5`).
- Un rechazo del backend o de IB se avisa y el Bracket pendiente se queda para reintentar. Si el take profit falla tras aceptarse el stop, el stop se queda, el aviso lo dice y queda pendiente solo el take profit.
- Al transmitir (al enviar, aunque luego se rechace algo) se recuerdan las distancias, por separado para acciones y opciones.

## Backend

Sin cambios.

- `GET /api/bracket/{con_id}`: elegibilidad, precio medio, mercado, tick y patas existentes.
- Con dos patas pendientes: `POST /api/bracket/{con_id}`.
- Con una: `POST /api/protect/{con_id}` (`stop` o `take_profit`), que resuelve el emparejamiento con la existente (ADR 0020). `GET` del mismo da `size` y `resends` para el aviso de la barra. El envío de Bracket no sirve aquí: con una orden suelta exige las dos patas.

## Frontend

- Un modelo puro, con tests, del Bracket pendiente: patas, precios iniciales, arrastre, rechazo por lado, cuándo se descarta y qué petición sale. Reutiliza de `bracket.ts` las distancias recordadas, `legRefusal` y `legResult`; lo del slider se borra.
- El dibujo y el ratón, junto a las líneas de orden (`chart/orderLinesPrimitive.ts`, `GexChart`).
- `docs/ARCHITECTURE.md` y `CLAUDE.md` (los tests de `npm test`) se actualizan con el código.

## Comprobado en PAPER

El usuario lo dio por correcto (2026-12-15), sin detalle de cada prueba:

- Dos patas desde la previsualización, en una opción y en acciones: nacen en un grupo OCA.
- Añadir el take profit a un stop parcial desde el botón **TP**: IB acepta el par.
- Arrastrar las líneas pendientes no envía nada a TWS.
