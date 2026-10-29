# 12 — Indicadores

Fecha: 2026-10-29 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**indicador**, **media móvil (SMA N)**, **VWAP**, **intervalo**, **historia**, **sesión**). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar (§8.1, §8.2, §10). Modelo: los indicadores de TradingView, calculados en el intervalo del gráfico.

## Problema

El gráfico enseña las velas, el volumen, el GEX y la liquidez, pero ninguna de las referencias que casi todo trader intradía mira a la vez: las medias móviles de 20, 50 y 200 velas y el VWAP de la sesión. Para saber si un nivel del GEX coincide con el VWAP o con la SMA 200 hay que abrir otra plataforma y comparar a ojo. La referencia (`docs/reference.png`) tiene un control **Indicadores**, que la v1 dejó fuera de alcance (§10).

## Solución

Un desplegable nuevo en la barra superior, **indicadores**, después de **liquidez**, con un interruptor por indicador: **VWAP**, **SMA 20**, **SMA 50** y **SMA 200**. Cada uno encendido dibuja una línea fina de su color sobre las velas, con su valor actual y un título corto en el eje de precios (`VWAP`, `20`, `50`, `200`). Se calculan en el navegador con las velas del intervalo que se ve, también la vela en curso, así que cambian con el intervalo y se mueven en directo. El VWAP vuelve a empezar en cada sesión y se dibuja cortado entre una y otra. Las medias cruzan sesiones. El navegador recuerda qué está encendido; al principio, nada.

## Historias de usuario

1. Como trader, quiero un desplegable **indicadores** en la barra superior, como **gex** y **liquidez**, para poner y quitar indicadores sin salir del gráfico.
2. Como trader, quiero que el botón del desplegable resuma lo que está encendido (`VWAP · 20 · 200`, o `ninguno`), para saberlo sin abrirlo.
3. Como trader, quiero un interruptor por indicador con una muestra de su línea en su color, para saber qué línea es cuál.
4. Como trader, quiero ver la SMA 20, la SMA 50 y la SMA 200 sobre las velas, para leer la tendencia a tres plazos.
5. Como trader, quiero que cada media sea la del cierre de las últimas N velas del intervalo que miro, cruzando sesiones, para que coincida con la de TradingView en el mismo intervalo.
6. Como trader, quiero que una media no se dibuje hasta la primera vela con N velas detrás, para no leer una media hecha con menos velas de las que dice.
7. Como trader, quiero que, si una media no tiene ni una vela con N detrás en la historia cargada (la SMA 200 a 1h o más, la SMA 50 a 4h), su interruptor diga "pocas velas a 1h", para entender por qué no aparece.
8. Como trader, quiero ver el VWAP de la sesión sobre las velas, para saber si el precio está por encima o por debajo del precio medio del día.
9. Como trader, quiero que el VWAP empiece de cero en la primera vela de la sesión y se dibuje solo en la última sesión de las velas que veo, para que las sesiones anteriores no llenen el gráfico de líneas.
10. Como trader, quiero que el VWAP pese cada vela por su precio típico, `(máx + mín + cierre) / 3`, para que en velas largas se acerque al de velas cortas.
11. Como trader que mira un índice (SPX, NDX, RUT), quiero que el interruptor del VWAP salga deshabilitado con la nota "sin volumen", sin perder si lo tengo encendido para los demás tickers, para entender por qué no hay VWAP y que vuelva al cambiar a una acción.
12. Como trader, quiero que la vela en curso cuente y que el último punto de cada indicador se mueva con ella, para que el valor del eje sea el de ahora.
13. Como trader, quiero ver en el eje de precios el valor actual de cada indicador encendido, con su título corto y su color, para leerlo sin poner el cursor encima.
14. Como trader, quiero que los indicadores no estiren la escala de precios, para que una SMA 200 lejos del precio no aplaste las velas.
15. Como trader, quiero que al cambiar de intervalo los indicadores se recalculen con las velas nuevas, para que la SMA 20 sea siempre de 20 velas del intervalo que veo.
16. Como trader, quiero que en una sesión pasada o con un perfil pasado los indicadores sigan a las velas que se ven, para mirar el VWAP de un día anterior.
17. Como trader, quiero que al cambiar de ticker desaparezcan los indicadores del anterior con sus velas y aparezcan los del nuevo al cargar, para no mezclar tickers.
18. Como trader, quiero que el navegador recuerde qué indicadores tengo encendidos, y que la primera vez no haya ninguno, para que el gráfico no se llene de líneas que no pedí.
19. Como trader, quiero que la página funcione igual si el navegador no deja guardar los indicadores (ventana privada), empezando sin ninguno, para que eso nunca la rompa.
20. Como trader, quiero que los colores de los indicadores no se confundan con los de los niveles del GEX (azul y naranja de OI, verde y rojo de VOL, gris del EM, blanco de la zero gamma), para no tomar una media por un nivel.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Calculados en el frontend con las velas del intervalo mostrado | En el backend; el VWAP con velas de 1m | Es lo que hace TradingView; ni API ni caché nuevas; la vela en curso ya llega al frontend |
| Cuatro indicadores fijos (VWAP, SMA 20, 50, 200) | Periodos editables; añadir indicadores con un buscador | Es lo que se pidió. El modelo es una lista, y añadir otro es una entrada |
| Una SMA sin velas suficientes no se dibuja y su interruptor lo dice | Pedir más historia al backend; ocultar el interruptor | Pedir más sesiones toca la caché de velas, la cobertura y los límites de IB: es otra issue (ver Notas) |
| Las medias cruzan sesiones | Reiniciarlas en cada sesión | Es la SMA estándar sobre un gráfico RTH; reiniciada, la SMA 200 casi nunca existiría |
| VWAP con el precio típico `(H+L+C)/3` | El cierre × volumen | Lo usa TradingView; en velas largas se acerca más al VWAP de 1m |
| El VWAP solo en la última sesión de las velas que se ven | En todas las sesiones de la historia, cortado entre ellas | Pedido tras verlo (2026-10-29): las de días anteriores llenaban el gráfico; la última es la que se opera |
| Un series primitive propio que dibuja las líneas | Una `LineSeries` por indicador | Sin `autoscaleInfo` no estira la escala. Cortar el VWAP con `LineSeries` pide puntos en blanco, que añaden huecos a la escala de tiempo o se comen la primera vela de cada sesión |
| Valor y título en el eje; nada en la leyenda | Un chip en la leyenda | El valor se lee de un vistazo; la leyenda sigue siendo de los niveles del GEX |
| Todos apagados al principio | El VWAP encendido | El gráfico ya lleva el GEX, las burbujas y el mapa; encender un indicador es una decisión |
| Un estado por navegador, en `localStorage` | Uno por ticker | Igual que las capas del GEX y de liquidez |

### Indicadores

- En este orden (el del panel y el del resumen): `vwap`, `sma20`, `sma50`, `sma200`.
- Cada uno tiene su nombre en el panel (`VWAP`, `SMA 20`, `SMA 50`, `SMA 200`), su título en el eje y en el resumen (`VWAP`, `20`, `50`, `200`) y su color, un token nuevo de `index.css`: `--indicator-vwap` (amarillo), `--indicator-sma20` (azul, más profundo que el de OI y lejos del cian del SPOT), `--indicator-sma50` (rojo carmesí, apartado de `--negative`), `--indicator-sma200` (púrpura). Los tonos se ajustan a ojo en el navegador junto a los niveles del GEX.
- Todos son una línea continua de 1 px.

### Cálculo (módulo puro nuevo, `indicators.ts`)

- Las velas son las del gráfico (`Candle`: `time`, `open`, `high`, `low`, `close`, `volume`), en orden de tiempo. Cada indicador da sus **tramos**: listas de puntos `{ time, value }`, cada punto en el `time` de una vela. Las medias dan un tramo como mucho y el VWAP uno por sesión. Entre tramos no se dibuja nada.
- **SMA N**: en cada vela desde la N-ésima, la media del `close` de esa vela y las N−1 anteriores, cruzando sesiones. Con menos de N velas, ningún tramo.
- **VWAP**: solo la última sesión de las velas (las de la fecha ET de la última, como `lastSessionLength` en `time.ts`). En cada una de sus velas, Σ(precio típico × volumen) / Σ volumen desde su primera vela, con el precio típico `(high + low + close) / 3`. Una vela con `volume` `null` no suma nada, y hasta la primera con volumen de la sesión no hay punto. Si esa sesión no tiene ninguna vela con volumen, no hay tramo.
- Los avisos de cada indicador, para el panel: una SMA N con velas cargadas, pero menos de N, dice "pocas velas a {intervalo}" (`pocas velas a 1h`). El VWAP con velas cargadas sin ninguna con volumen (un índice) dice "sin volumen" y su interruptor sale deshabilitado. Sin velas (cargando un ticker), ningún aviso.

### Estado guardado (módulo nuevo, `indicatorLayers.ts`, como `gexLayers.ts`)

- Qué indicadores están encendidos, uno por id. `loadIndicatorLayers()` y `saveIndicatorLayers()` en `localStorage`, bajo `trade-gamma.indicators`, con cada lectura y escritura en `try/catch`. Lo que no se pueda leer, o un indicador sin valor válido, está apagado.
- El aviso "sin volumen" no cambia el estado guardado: el VWAP encendido sigue encendido, y vuelve a verse en un ticker con volumen.

### Frontend

- **Barra superior**: `components/IndicatorsMenu.tsx`, sobre `Menu.tsx` como `LiquidityMenu`, después de **liquidez**. Botón `indicadores` con el resumen de los encendidos y dibujables, por títulos y en orden (`VWAP · 20 · 200`), o `ninguno`. Un `MenuSwitch` por indicador, con una muestra de su línea en su color y, si lo tiene, su aviso atenuado.
- **`App`**: el estado inicial es `loadIndicatorLayers()`, y cada cambio se guarda. Se lo pasa a la barra superior y al gráfico, con los avisos de las velas que hay en pantalla.
- **Gráfico** (`chart/indicatorsPrimitive.ts`, nuevo): un series primitive, enganchado después del perfil y los niveles y antes de las burbujas, así que queda sobre las velas y bajo las burbujas. Dibuja los tramos de los indicadores encendidos, en media pixels, con `timeToCoordinate` y `priceToCoordinate`, recortados al área de las velas (a la izquierda de `stripWidth`, como las burbujas y el mapa). No tiene `autoscaleInfo`. Pone en el eje de precios (`priceAxisViews`) una etiqueta por indicador encendido con tramos: el valor del último punto de su último tramo, con su título y su color de fondo.
- `GexChart` le da las velas enteras (no solo los tiempos) en cada carga y en cada cambio de intervalo, y la vela viva en `updateCandle`: esta sustituye a la última si tiene su `time`, o se añade si es nueva, y los tramos se recalculan. Recalcularlo todo en cada actualización basta: son como mucho ~7.800 velas (20 sesiones a 1m).
- Al cargar otro ticker, el gráfico se vacía (`loading`) y los indicadores con él.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo, la salida de las funciones puras. Nada de espiar el canvas ni de probar la forma de los componentes.
- **`indicators.test.ts`** (vitest):
  - SMA: valores conocidos a mano con N = 3; sin punto antes de la N-ésima vela; ningún tramo con menos de N velas; cruza el cambio de sesión.
  - VWAP: valores a mano con el precio típico; solo la última sesión, desde su primera vela (un tramo); una vela con `volume` `null` no suma; una última sesión sin volumen no da tramo; velas sin ningún volumen no dan ninguno.
  - Avisos: `pocas velas a 1h` con menos de N velas; `sin volumen` sin volumen; ninguno sin velas.
  - Una vela viva que sustituye a la última cambia el último punto de cada indicador.
- **`indicatorLayers.test.ts`**: nada guardado, ilegible o `localStorage` que lanza dan todo apagado; uno guardado vuelve tal cual; un id sin valor válido, apagado.
- El resto (el panel, el dibujo, las etiquetas del eje, los colores) se comprueba a mano en la app.

## Fuera de alcance

- Pedir más historia para que la SMA 200 exista a 1h, 2h, 3h y 4h (y la SMA 50 a 4h).
- Periodos editables, otros tipos de media (EMA) y otros indicadores.
- Bandas de desviación del VWAP y VWAP anclado a otra cosa que la sesión.
- Un atajo de teclado para los indicadores.
- El valor de los indicadores en el tooltip del crosshair.
- Indicadores en un panel propio (RSI, MACD).

## Notas

- **Siguiente paso, otra issue**: con 20 sesiones de historia, a 1h hay ~140 velas, a 2h ~80 y a 4h ~40. Para la SMA 200 a 1h harían falta ~29 sesiones, a 4h ~100. Habría que pedir a `/api/candles` más sesiones cuando una media lo necesite, cuidando la caché de velas, su cobertura y el límite de peticiones históricas de IB.
- La SMA a 1m sobre 20 sesiones RTH: ~7.800 velas. Recalcular todo en cada vela viva sigue siendo trivial, pero si se nota, se puede calcular solo el último punto.
- Al terminar: actualizar `docs/SPEC.md` (§8.1, el desplegable **indicadores**; §8.2, las líneas de los indicadores; §10, quitar **Indicadores** de los controles fuera de alcance) y el `CLAUDE.md` (los módulos nuevos, `GexChart`, la barra superior y la lista de `npm test`).
