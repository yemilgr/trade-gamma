# 11 — Intervalo por teclado

Fecha: 2026-10-29 · Status: implementado (tickets 01 a 06), cerrado por el usuario (2026-12-15)

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**intervalo**, **lanzador**, **caché de velas**, **historia**). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar (§7.7, §7.8, §8.1, §8.2, §8.6). Modelo: el cambio de intervalo de TradingView (un número abre un cuadro donde se escribe el intervalo).

## Problema

Las velas solo pueden ser de 1m, 5m o 15m, y se cambian con un `<select>` de la barra superior: hay que ir con el ratón, abrirlo y elegir. Para leer el GEX sobre otra escala (2m para afinar, 30m o 1h para ver la sesión entera de un vistazo) no hay opción, y saltar entre intervalos durante la sesión cuesta clics. Además, hoy un dígito tecleado fuera de un campo abre el lanzador de tickers, cuando casi ningún ticker empieza por número.

## Solución

Un dígito tecleado en cualquier parte de la página (fuera de un campo de texto, con ningún diálogo abierto) abre un cuadro pequeño, **Intervalo**, con ese dígito ya escrito. Mientras se escribe, el cuadro dice qué entiende ("10 minutos", "1 hora") o "no disponible". Enter lo aplica; Esc o un clic fuera lo cierran sin cambiar nada. Un número solo son minutos; `m` y `h` (mayúscula o minúscula) marcan minutos y horas: `5`, `5m`, `1h`, `H` (= 1h). `60`, `120`, `180` y `240` son las horas 1h, 2h, 3h y 4h.

Los intervalos pasan a ser los tamaños de barra de IB de minutos y horas, menos 8h: **1, 2, 3, 5, 10, 15, 20 y 30 minutos, y 1, 2, 3 y 4 horas**. El `<select>` de la barra superior se cambia por un desplegable como **gex** y **liquidez**, con todos ellos agrupados en minutos y horas. El intervalo elegido se recuerda en el navegador. Las letras siguen abriendo el lanzador; los dígitos ya no.

## Historias de usuario

1. Como trader, quiero teclear un número en cualquier parte de la página y que se abra el cuadro de intervalo con ese número ya escrito, para cambiar de intervalo sin ratón.
2. Como trader en un portátil sin teclado numérico, quiero que los dígitos de la fila superior hagan lo mismo que los del teclado numérico, para usar el atajo en cualquier teclado.
3. Como trader, quiero escribir `10` y Enter y ver velas de 10 minutos, para cambiar de intervalo con tres teclas.
4. Como trader, quiero escribir `1h` (o `1H`) y Enter y ver velas de 1 hora, para pasar a horas igual de rápido.
5. Como trader, quiero que `5m` y `5M` sean 5 minutos, igual que `5`, para no tener que acordarme de si hace falta la unidad.
6. Como trader, quiero que `60` sea 1 hora (y `120`, `180`, `240`, 2, 3 y 4 horas), para escribir el intervalo como lo pienso.
7. Como trader, quiero que una unidad sin número (`h`) sea 1 de esa unidad, para escribir aún menos.
8. Como trader, quiero ver mientras escribo qué intervalo entiende el cuadro ("10 minutos", "1 hora"), para saber qué cargará Enter antes de pulsarlo.
9. Como trader, quiero que un intervalo que no existe (`7`, `45`, `8h`, `0`, `2x`) se marque "no disponible" y que Enter no haga nada, para no cargar algo distinto de lo que escribí.
10. Como trader, quiero que Esc o un clic fuera cierren el cuadro sin cambiar nada, para arrepentirme sin consecuencias.
11. Como trader, quiero que el cuadro no aplique nada solo, por una pausa, para que un número a medio escribir (`1` de `15`) no cargue velas de 1 minuto.
12. Como trader, quiero que aplicar el mismo intervalo que ya miro solo cierre el cuadro, para que no recargue nada.
13. Como trader, quiero que un dígito tecleado dentro de un campo de texto (el lanzador, el propio cuadro) se escriba en él y no abra nada, para que el atajo no estorbe.
14. Como trader, quiero que un dígito con el lanzador abierto se escriba en él y no abra el cuadro, y que un dígito con la ayuda de atajos abierta la cierre y abra el cuadro, como hace hoy una letra con el lanzador, para que nunca haya dos diálogos a la vez.
15. Como trader, quiero que las letras sigan abriendo el lanzador con la letra escrita, para buscar tickers como hasta ahora.
16. Como trader, quiero cambiar de intervalo también en una sesión pasada o un perfil pasado, igual que hoy con el selector, para mirar un día anterior a otra escala.
17. Como trader, quiero que cambiar de intervalo deje en pantalla el perfil, las burbujas y el mapa de liquidez, como hoy, para no perder lo que ya estaba cargado.
18. Como trader, quiero elegir entre 1, 2, 3, 5, 10, 15, 20 y 30 minutos y 1, 2, 3 y 4 horas, para leer el GEX a la escala que necesite.
19. Como trader, quiero un desplegable en la barra superior con el intervalo actual (`5m`) que liste todos los intervalos agrupados en minutos y horas, para cambiarlo también con el ratón.
20. Como trader, quiero que el desplegable recuerde que se puede teclear el intervalo, para descubrir el atajo.
21. Como trader, quiero que el desplegable se cierre con un clic fuera o con Esc, como **gex** y **liquidez**, para que todos los menús funcionen igual.
22. Como trader, quiero que al recargar la página vuelva el último intervalo que elegí, para no volver a 5m cada vez.
23. Como trader, quiero que la página funcione igual si el navegador no deja guardar el intervalo (ventana privada), abriendo en 5m, para que eso nunca la rompa.
24. Como trader, quiero que la cuenta atrás de la vela (`vela 1h · 23:12`) diga lo que le queda a la vela en curso, también en 20m y en horas, para saber cuándo cierra.
25. Como trader, quiero que la marca de agua y la cuenta atrás nombren el intervalo como el desplegable (`SPY 1h`), para que todo hable igual.
26. Como trader, quiero que la ayuda de atajos liste el del intervalo (`0–9`, "Cambiar el intervalo") y el del lanzador como `A–Z`, para saber qué abre cada tecla.
27. Como trader, quiero que un intervalo que no tengo en caché cargue de IB la primera vez y luego se sirva de la caché, sin IB, como los de hoy, para verlo también con IB caído.
28. Como trader, quiero que SPY y QQQ (la watchlist) sigan teniendo listas en caché 1m, 5m y 15m tras cada cierre, sin que el trabajo de después del cierre crezca con los intervalos nuevos, para no gastar el límite de peticiones históricas de IB.
29. Como usuario de lector de pantalla, quiero que el cuadro sea un diálogo con su campo etiquetado y que lo que entiende se anuncie, para saber qué aplicará Enter.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Los dígitos abren el intervalo y las letras el lanzador | Los dígitos siguen abriendo el lanzador | Es lo que hace TradingView; casi ningún ticker de EE. UU. empieza por número, y uno así se busca con ⌘K |
| Solo los tamaños de barra de IB, de minutos y horas | Cualquier número de minutos, juntando velas de 1m | Sin construir velas: ni caché ni velas en vivo ni alineación propias. IB ya da las velas de cada tamaño |
| Sin 8h | Todos los de IB | Una sesión dura 6,5 h: sería casi una vela diaria |
| Sin días ni semanas | D y W en esta issue | Con 20 sesiones de historia serían 20 y 4 velas; la historia, la caché por sesión, las burbujas, el mapa, las líneas de sesión y la cuenta atrás están pensados para intradía. Va en otra issue |
| `m` son minutos; no hay meses | `M` meses, como TradingView | No hay intervalos de meses, y así `m` y `M` son lo mismo |
| Enter aplica; nada se aplica solo | Aplicar tras una pausa | Un `1` a medio escribir de `15` cargaría velas de 1 minuto |
| Un desplegable sobre `Menu.tsx` | El `<select>`; unos pocos botones favoritos | Doce intervalos agrupados, y la barra queda como **gex** y **liquidez** |
| La watchlist sigue guardando 1m, 5m y 15m; el resto se cachea al mirarlo | Guardar todos los intervalos | Serían 12 peticiones de 20 D por ticker tras cada cierre, con el límite de peticiones históricas de IB |
| Un intervalo por navegador, en `localStorage` | Uno por ticker; ninguno | Igual que las capas; casi siempre se mira cada ticker a la misma escala |
| La cuenta atrás desde la hora de inicio de la vela en curso | Múltiplos del intervalo desde la medianoche ET, como hoy | Acierta alinee como alinee IB las velas de 20m y de horas, que las 9:30 no dividen |

### Intervalos

- Son, en este orden: `1m`, `2m`, `3m`, `5m`, `10m`, `15m`, `20m`, `30m`, `1h`, `2h`, `3h`, `4h`. Son también lo que viaja por la API y el WebSocket (`interval=1h`) y lo que se guarda en la caché (columna `interval`).
- Los tamaños de barra de IB: `1 min`, `2 mins`, `3 mins`, `5 mins`, `10 mins`, `15 mins`, `20 mins`, `30 mins`, `1 hour`, `2 hours`, `3 hours`, `4 hours`.

### Backend

- `candles.py`: `Interval` y `INTERVALS` ganan los nuevos, con su `size` y su `length`. Lo demás (`CandleCache`, `CandleStream`, `save_closed`, la cobertura) ya va por intervalo y no cambia.
- La API y `/ws` ya validan contra `INTERVALS`: aceptan los nuevos sin más, y uno desconocido sigue siendo el error de hoy.
- `scheduler.py`: la caché de la watchlist recorre una lista propia, `WATCHLIST_INTERVALS` (`1m`, `5m`, `15m`), no `INTERVALS`.
- Nada nuevo en el `Store`: la tabla `candle` ya tiene la clave `(symbol, interval, time)`.

### Frontend

- **Modelo del intervalo** (módulo puro nuevo, p. ej. `interval.ts`, con vitest):
  - `INTERVALS` en orden y el tipo `Interval` (sale de `types.ts`), su duración en segundos (`intervalSeconds`, que deja `time.ts`), y los grupos del desplegable (minutos, horas).
  - `parseInterval(text)`, un resultado etiquetado: `{ type: 'interval', interval }`, `{ type: 'unavailable' }` o `{ type: 'empty' }`, este con el texto vacío o solo espacios. Sin distinguir mayúsculas y sin espacios: `<número>`, `<número>m`, `<número>h`, `m` o `h` (= 1). Los ceros a la izquierda no cuentan (`05` = 5m). Minutos que son horas exactas de la lista (60, 120, 180, 240) son esas horas. Todo lo demás es `unavailable`, también `0`, `8h`, `90` y cualquier otra letra.
  - `intervalName(interval)`: "1 minuto", "10 minutos", "1 hora", "2 horas", lo que el cuadro dice que entiende.
  - El intervalo guardado: `loadInterval()` / `saveInterval(interval)` en `localStorage` bajo una clave del proyecto (`trade-gamma.interval`), con cada lectura y escritura en `try/catch`. Una lectura que falla o que no es uno de `INTERVALS` es `5m`.
- **Atajo** (`shortcut.ts`): `TYPED_INTERVAL` (`hint` `0–9`, "Cambiar el intervalo") se queda con los dígitos: sin ⌘, Ctrl ni Alt, sin un IME componiendo, por `event.key` (así valen el teclado numérico y la fila superior, con Bloq Num activado). `TYPED_TICKER` pasa a solo letras (`hint` `A–Z`). Los dos en `SHORTCUTS`, para la ayuda.
- **`App`**: el mismo `keydown` de `window` abre el cuadro con el dígito en las mismas condiciones que hoy abre el lanzador una tecla (fuera de un campo de texto y sin el lanzador abierto, donde el dígito se escribe), con `preventDefault`, y cierra la ayuda si está abierta. Aplicar un intervalo es lo mismo que el `onInterval` de hoy (el ticker que carga, o el que se ve si el último pedido falló) y además lo guarda. Aplicar el intervalo que ya se ve solo cierra el cuadro. El intervalo inicial es `loadInterval()`, no `'5m'`.
- **Cuadro de intervalo** (componente nuevo): un diálogo pequeño centrado, sobre `.dialog-backdrop`, como el lanzador. Un campo con el foco, con el dígito escrito y el cursor detrás, y debajo lo que entiende `parseInterval` (`intervalName`, o "no disponible" atenuado; nada con el campo vacío). Enter con un intervalo lo aplica; con "no disponible" o vacío no hace nada. Esc y el clic fuera lo cierran; el clic fuera, en el `mousedown` del fondo (`.dialog-backdrop`) con su acción por defecto detenida, como el lanzador, para que el foco devuelto al cerrar se quede donde estaba. Al cerrar, el foco vuelve a donde estaba. Accesible: `role="dialog"` con `aria-modal`, el campo etiquetado "Intervalo" y lo que entiende en una región `aria-live="polite"`.
- **Barra superior**: el `<select>` de intervalo se cambia por un desplegable sobre `Menu.tsx`, como **gex** y **liquidez**. El botón muestra el intervalo actual; el panel, los intervalos en dos grupos (minutos, horas), marcado el actual, y al pie la pista "escribe un número · 0–9". Elegir uno lo aplica (como el cuadro) y cierra el panel.
- **Cuenta atrás** (`CandleCountdown`, `time.ts`): `secondsLeftInCandle` cuenta hasta el fin de la vela en curso: su `time` (la última vela del gráfico, en vivo o cargada) más la duración del intervalo, sin pasar de las 16:00 ET de su sesión. Con el fin ya pasado (la vela siguiente aún no llegó), `00:00`. Como hoy, solo se ve con el mercado abierto en la vista en vivo, así que en un medio día deja de verse a su cierre.
- El resto ya va por `intervalSeconds` y no cambia: `timeX` de las burbujas y del mapa, las líneas de sesión, `candlesEndET` y la marca de agua.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: la respuesta HTTP o el mensaje en el backend, la salida de las funciones puras en el frontend. Nada de espiar llamadas internas ni de probar la forma de los componentes.
- **Backend** (seam de hoy: `TestClient` sobre el `FakeIB`): `GET /api/candles/SPY?interval=1h` pide a IB barras `1 hour` y las sirve; un intervalo desconocido (`7m`) da el error de hoy; un `subscribe` a `2m` abre su `CandleStream` con `2 mins`. Con el `Scheduler` sobre el `Clock`: tras el cierre, la caché de la watchlist pide 1m, 5m y 15m y ningún otro.
- **Frontend, por el modelo del intervalo** (vitest): `parseInterval` (`5`, `5m`, `5M`, `05`, `1h`, `1H`, `h`, `m`, `60` → 1h, `240` → 4h, `90`, `7`, `0`, `8h`, `2x`, `''`, espacios); `intervalName` (singular y plural); `loadInterval` (vacío, roto o desconocido → 5m).
- **`shortcut.test.ts`**: `TYPED_INTERVAL` acepta `0`–`9` con o sin Shift y no con ⌘, Ctrl ni Alt, ni con un IME componiendo; `TYPED_TICKER` ya no acepta dígitos.
- **`time.test.ts`**: la cuenta atrás desde el inicio de la vela, en 5m, 20m y 1h, con el tope de las 16:00 ET y `00:00` con el fin pasado.
- El resto (el cuadro, el foco, el desplegable) se comprueba a mano en la app.

## Fuera de alcance

- Días, semanas y meses (otra issue, con su propia historia).
- Segundos y 8h.
- Intervalos que IB no da (7m, 45m, 90m), construidos juntando velas.
- Un intervalo por ticker.
- Intervalos favoritos o fijados en la barra superior.
- Cambiar el ticker desde el cuadro de intervalo (y el intervalo desde el lanzador).

## Notas

- **Comprobado el 2026-12-15:** con `useRTH`, IB alinea las velas de 20m y de horas a la hora en punto y no a las 9:30, así que la primera de la sesión es más corta (9:30–9:40 en 20m, 9:30–10:00 en 1h) y a veces la última también. `keepUpToDate` actualiza las de horas; no se llegó a ver que abra la siguiente. Detalle en el [ticket 05](issues/05-comprobar-con-tws-las-velas-de-20m-y-de-horas.md) y en `docs/SPEC.md` §11.15; lo que hay que corregir (la cuenta atrás incluida), en el [ticket 06](issues/06-velas-mas-cortas-que-su-intervalo.md).
- Al terminar: actualizar `docs/SPEC.md` (§7.7 y §7.6, los intervalos y `WATCHLIST_INTERVALS`; §7.8, el `interval` de `/api/candles` y del `subscribe`; §8.1, el desplegable; §8.2, la cuenta atrás; §8.6, los atajos `0–9` y `A–Z`) y el `CLAUDE.md` (`shortcut.ts`, el módulo del intervalo, el cuadro, la lista de `npm test`, el scheduler y `candles.py`).
