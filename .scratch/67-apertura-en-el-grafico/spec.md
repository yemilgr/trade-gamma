# 67. La Apertura de acciones, en el gráfico

Estado: implementado; falta la comprobación en PAPER (ticket 04).

Open Long / Open Short de acciones se pueden ajustar y enviar desde el gráfico, como en TradingView, en vez de desde el modal. Un ajuste de Trading elige cuál se abre. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Apertura larga / corta**, **Bracket**, **Bracket pendiente**). ADR: 0006 y 0022, que descartó previsualizar una Apertura; la implementación añade un ADR 0027 que lo enmienda. UI en inglés (ADR 0001).

## Ajuste

- Sección Trading, acciones: **Open shares from**, con `Dialog` (por defecto) o `Chart`. Clave `order_ticket` / `ORDER_TICKET`, como los demás ajustes de elección.
- Afecta a las Aperturas de acciones que hoy abren el modal (Ctrl+L, Ctrl+S y sus entradas de menú o botones).
- **No cambian**: calls y puts (siempre modal) ni Ctrl+Shift+L / S (ADR 0011: envían sin confirmar).

## Apertura pendiente

- Se crea en el gráfico activo, en la última sesión del ticker (cargándola si muestra un contrato o una sesión pasada). Nada se envía a IB.
- Línea de entrada que sigue al precio en vivo (ask en largo, bid en corto; no se arrastra), líneas de stop loss y take profit arrastrables, y zonas roja y verde entre ellas y la entrada.
- Las patas nacen donde las pondría el modal (ajustes). Una pata que los ajustes no dan se añade con un botón **SL** / **TP** en la línea de entrada, a la distancia recordada del Bracket, y esa se puede quitar con ✕. Si el Risk dimensiona y no hay stop en los ajustes, el stop nace añadido.
- Con `ORDER_TP_R`, el take profit sigue al stop hasta que se arrastra; desde entonces queda fijo.
- La etiqueta de cada pata: precio, % desde la entrada y dólares para la cantidad; la del take profit, además, el múltiplo R.
- La barra junto a la entrada: PAPER / LIVE, cantidad, coste, Risk, `capped by …`, **Transmit** y ✕. Los avisos del modal (bid / ask, fuera de horario, Daily Loss Limit y demás rechazos) se ven en ella.
- La cantidad se recalcula durante el arrastre y con cada precio (`withLivePrice` de `openOrder.ts`, que ya lo hace); al soltar, el preview del backend la confirma. **Transmit** espera a ese preview.
- Una pata en el lado equivocado de la entrada se pone roja y bloquea **Transmit** con el motivo.
- **Transmit**: PAPER un clic; LIVE dos, con las reglas de la spec 55. Enter no transmite.
- Un rechazo se avisa y la Apertura pendiente se queda.
- Se descarta sin enviar con Escape, ✕, si su gráfico cambia de instrumento o de sesión, o si se inicia otra Apertura o un Bracket pendiente. Hay una sola cosa pendiente a la vez. Sobrevive a un cambio de intervalo.

## Backend

- `OpenRequest` admite `take_profit_price` (solo acciones): positivo, al tick y en el lado de la ganancia; manda sobre `ORDER_TP_R` y `ORDER_TP_PERCENT`. El preview lo devuelve. `stop_price` ya existe.
- El ajuste `order_ticket`.
- Las reglas de riesgo y el envío no cambian.

## Fuera

- Arrastrar la entrada (orden límite en espera o stop de entrada): segunda fase.
- Teclear un precio en el gráfico: para eso, el modal. La cantidad sí se cambia (añadido el 2026-12-16): un clic en ella, junto a **Transmit**; Enter o salir del campo la aplica, Escape la deja como estaba y en blanco vuelve a la automática. Una cantidad tecleada no la recorta el Budget ni la mueve el Risk, como en el modal.
- Opciones.

## Pruebas

- pytest: `take_profit_price` en preview y envío, y sus rechazos; el ajuste.
- vitest: el modelo puro de la Apertura pendiente (patas iniciales, arrastre, lado equivocado, cantidad, petición, descarte).
- En PAPER: arrastrar, transmitir en largo y en corto, en horario regular y en pre-market.
