# 56. Alertas sobre niveles

Estado: implementado y aceptado por el usuario (2026-12-15, [ticket 07](issues/07-live-market-check.md)).

Un popup y un sonido cuando el precio cruza un nivel, cuando aparece un muro en el libro o cuando el RVOL llega a 2×, para no tener que mirar todos los gráficos a la vez. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Alerta**, **Cruce**, **Gráfico fuente**, **Nivel mayor**, **Zero gamma**, **Muro**, **Línea horizontal**, **Ticker cargado**). ADR: [0023](../../docs/adr/0023-alerts-are-watched-in-the-page.md); también 0001 y 0013. UI en inglés (ADR 0001).

## Alcance

- Se vigilan los tickers que algún gráfico de la disposición muestra en vivo, también los que un gráfico agrandado tapa. Un gráfico en una sesión o perfil pasados, un Gráfico de contrato o uno vacío no cuentan.
- Todo se evalúa en la página. Con la app cerrada no hay alertas. El backend solo cambia para guardar las preferencias (y, en la app de escritorio, para la notificación).
- Las alertas no cargan nada: sin GEX cargado o grabado no hay alertas de GEX, y sin liquidez no hay alertas de muros.
- No dependen de las capas: un nivel oculto, o con los overlays ocultos, también alerta.
- **Fuera**: alertas de precio puestas a mano (una Línea horizontal hace ese papel), líneas de tendencia, rectángulos, máximo/mínimo del premarket, niveles de ATR y movimiento esperado, umbrales configurables, elegir por ticker o por nivel, historial de alertas, órdenes automáticas.

## Menú Alerts

Un botón **Alerts** en la barra superior, uno para toda la app, con un interruptor por tipo. Todos apagados la primera vez.

| Interruptor | Niveles o condición |
| --- | --- |
| Zero gamma | ZG de la métrica del Gráfico fuente |
| GEX majors | `VOL+`/`VOL−` (u `OI+`/`OI−`) del 1.er vencimiento, según esa métrica |
| VWAP | el de las velas del Gráfico fuente |
| Opening range | ORH y ORL, con los minutos (5, 15, 30) del Gráfico fuente |
| Previous day high/low | PDH y PDL |
| Horizontal lines | cada Línea horizontal del ticker |
| New liquidity wall | un Muro nuevo |
| Liquidity wall gone | un Muro que se va (ver Muro que se va) |
| RVOL ≥ 2× | la vela en curso |

Y además **Sound** (encendido la primera vez) y **System notification** (apagada). Se guardan en la clave `alerts` del estado guardado; un cambio hecho en otro cliente llega como los demás.

Cada interruptor que necesita datos que el ticker puede no tener lo dice debajo (`Needs GEX loaded`, `Needs liquidity loaded`).

## Gráfico fuente

De cada ticker vigilado, el gráfico en vivo de menor intervalo (a igualdad, el de menor número en la disposición). De él salen la métrica, los minutos del rango, las opciones de muros y las velas. Así un ticker en tres gráficos alerta una vez, no tres.

Lo que el Gráfico fuente no puede dibujar tampoco alerta: en diario no hay zero gamma, niveles mayores, VWAP, rango de apertura, muros ni RVOL; un intervalo que no divide la ventana no tiene ORH/ORL; un índice no tiene VWAP ni RVOL.

## Cruce de un nivel

- Se compara el precio en vivo (el spot) con el nivel. Hay cruce cuando **el precio** pasa de un lado al otro: tocar el nivel sin pasarlo no cuenta.
- Un nivel que se mueve (VWAP) o cambia (un ciclo de GEX, una línea arrastrada) por encima de un precio quieto no alerta: se anota en qué lado queda y ya.
- **Rearme**: tras alertar, ese nivel de ese ticker no vuelve a hacerlo hasta que el precio se ha alejado al menos un 0,05 % de él y han pasado 60 s.
- Un nivel que aparece (ticker nuevo, interruptor encendido, GEX recién cargado, ORH/ORL al terminar la ventana) toma su lado sin alertar. Lo mismo todos tras reconectar con IB o con el backend y al despertar el equipo. Un rato sin precio no cuenta: el backend solo manda el spot cuando cambia, y en una acción tranquila se perderían cruces.
- Solo en la sesión regular (9:30–16:00 ET), o en premarket (ver abajo), y con datos `live`. Al abrir, los lados se toman del primer precio: el hueco de apertura no alerta, salvo que el ticker ya viniera alertando en premarket.
- Los cruces de un mismo ticker en un mismo precio recibido son **una** alerta, con todos los niveles.

## Premarket

- Un interruptor **Pre-market** en el menú **Alerts**, apagado la primera vez.
- Antes de las 9:30, un ticker alerta solo si el interruptor está encendido y su Gráfico fuente muestra el premarket de hoy (su última vela es de premarket). Si no, al abrir se toma la línea base como siempre.
- Vale para todos los tipos que tengan datos a esa hora. El rango de apertura no existe todavía; PDH/PDL son los de la sesión anterior; el VWAP incluye el premarket, como el dibujado.
- El after-hours no alerta.

## Muro nuevo

- Los muros, calculados como los dibuja el Gráfico fuente (sus opciones de tamaño y duración), de las muestras grabadas más las de en vivo.
- Alerta cuando un precio tiene un Muro vivo y no lo tenía. Los que ya estaban al empezar a vigilar no alertan, tampoco los que estaban al volver las muestras tras un hueco de más de 20 s.
- El mismo precio no vuelve a alertar en 5 minutos.
- Solo alerta un muro a 1 % o menos del precio (el punto medio entre el mejor bid y el mejor ask de la última muestra). Uno que apareció más lejos no alerta como nuevo porque el precio se acerque.

## Muro que se va

Añadido el 2026-12-11.

- Alerta cuando un precio tenía un Muro vivo y ya no lo tiene, también uno que ya estaba al empezar a vigilar. Sale unos 20 s después de irse.
- No distingue si se ejecutó o se retiró.
- Un precio al que el libro ya no llega por su lado no es un muro ido: no se sabe qué hay.
- La misma línea base que el Muro nuevo, y el mismo precio no repite en 5 minutos.
- Solo alerta si, al darse por ido, está a 1 % o menos del precio.

## RVOL

- Alerta cuando el RVOL de la vela en curso llega a 2×.
- No vuelve a hacerlo hasta que una vela cerrada queda por debajo de 2×.
- La vela en curso al empezar a vigilar no alerta si ya estaba por encima.

## Aviso

- **Popup**: el sistema de toasts, con su sitio y su duración, y un tipo propio (`alert`) distinto de error e info. Textos, con la hora: `SPY crossed above ZG VOL 598.42 · 10:42:07 ET`, `SPY crossed below VWAP 597.10, PDL 597.08 · 11:03:51 ET`, `SPY new bid wall 600.00 · 12k · 11:20:00 ET` (`ask` si está en los asks), `SPY RVOL 2.4× (5m) · 11:25:12 ET`.
- Una alerta nunca saca de pantalla un rechazo de IB: al pasar de 5 popups se van antes las alertas y los info. La alerta que no cabe se descarta: no vuelve a salir cuando hay sitio.
- **Sonido**: un tono corto generado con Web Audio (sin ficheros), uno solo aunque lleguen varias alertas en el mismo segundo. El navegador no deja sonar hasta que se ha hecho un clic en la página; mientras tanto el menú lo dice.
- **Notificación del sistema**: además del popup, solo cuando la ventana no está visible o no tiene el foco. En el navegador, la API `Notification` (se pide permiso al encender el interruptor). En la app de escritorio, una notificación nativa de macOS.

## Frontend

- Un modelo puro con tests (`alerts.ts`): lados, cruce, rearme, línea base, muro nuevo, RVOL, textos y preferencias.
- Quien evalúa no recalcula todos los indicadores en cada tick (los internos del mercado se quitaron por eso): los niveles de velas se recalculan como mucho una vez por segundo y solo los de los interruptores encendidos; con todo apagado no se calcula nada.
- `docs/ARCHITECTURE.md` y `CLAUDE.md` (los tests de `npm test`) se actualizan con el código.

## Comprobado

El usuario lo dio por correcto (2026-12-15), sin detalle de cada prueba:

- Con mercado abierto: que el 0,05 % y los 60 s no hacen ruido ni se comen cruces en SPY y en una acción menos líquida.
- En la app de escritorio: que suena y notifica con la ventana minimizada o detrás (macOS puede frenar una ventana oculta), y que macOS acepta notificaciones de un `.app` sin firma de desarrollador.
