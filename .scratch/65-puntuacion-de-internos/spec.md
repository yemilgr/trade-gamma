# 65. Market Internals Score (MIS)

Fecha: 2026-12-15 · Estado: implementado (tickets 01 a 07); falta la comprobación en vivo del [ticket 08](issues/08-rendimiento-y-documentacion.md).

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**internos del mercado**, **TICK**, **TRIN**, **ADD**, **VOLD**, **Market Internals Score**, **indicador**, **intervalo**, **sesión**). Modelo: el indicador de TradingView `market_internals_score.pine` del proyecto hermano `../tradingview/internals` (fuera de este repo), adaptado a lo que da IB. Antecedentes: [`43-internos-del-mercado`](../43-internos-del-mercado/spec.md) y [`46-internos-linea-velas`](../46-internos-linea-velas/spec.md), construidos y **quitados el 2026-11-19** (commit `ea3d19f`) porque ralentizaban los gráficos: cada tick de precio recalculaba todos los indicadores, los carriles de internos incluidos, estuvieran encendidos o no. La UI está en inglés (ADR 0001).

> **Cambiado por la [spec 68](../68-panel-de-mercado/spec.md)**: el MIS ya no es un panel de cada gráfico sino un panel de mercado único.

## Problema

El usuario opera opciones de SPY y QQQ intradía y lee el GEX contra el precio, pero no contra la participación del mercado: si la subida o la bajada la acompaña la mayoría de las acciones y del volumen, o solo unas pocas. Hoy lo mira en TradingView con su indicador MIS, fuera de la app y en otro eje de tiempo.

## Solución

> **Cambiado el 2026-12-16**: el TRIN ya no entra en el score y sin ADD ni VOLD no hay score. Lo que sigue se lee con [ese cambio](#cambio-del-2026-12-16-el-trin-fuera-del-score).

Un indicador nuevo, **MIS**, en un grupo **Internals** del menú Indicators: un score de **−100 a +100** que combina cuatro internos del mercado, dibujado como histograma en un panel bajo las velas, con su línea de señal, umbrales y una tabla de componentes en la cabecera del gráfico. Es el mismo para todos los gráficos y todos los tickers, porque es del mercado y no del ticker.

**El backend da los datos, el frontend calcula el score.** El backend reúne por minuto los valores de los ocho índices de IB (cuatro por mercado) y los manda; el frontend hace el score con un modelo puro, una vez por minuto cerrado y, para el minuto en curso, como mucho una vez por segundo. Nada de esto pasa por el cálculo de los demás indicadores ni por el camino de cada tick de precio (ver *Rendimiento*).

### Componentes

Cada componente se lleva a −1…+1 (dividido por su tope y limitado) y el score es `100 × Σ(wᵢ·cᵢ) / Σwᵢ` sobre los componentes que tienen valor, con los cuatro pesos a 1. Un componente sin valor en un minuto no cuenta y su peso se reparte entre los demás (como el `na` del Pine). Sin ninguno, no hay score.

| Componente | NYSE / NASDAQ en IB | Valor crudo | ±100 en | Histórico |
|---|---|---|---|---|
| **TICK** | `TICK-NYSE` / `TICK-NASD` | EMA de 5 minutos del TICK al cierre de cada minuto, reiniciada en la apertura | NYSE ±1000, NASDAQ ±1500 | IB, velas de 1 min |
| **ADD** | `AD-NYSE` / `AD-NASD` | `(avanzan − bajan) / (avanzan + bajan)` | ±0.5 (amplitud 75/25) | lo graba la app |
| **VOLD** | `VOL-NYSE` / `VOL-NASD` | `(vol. arriba − vol. abajo) / (vol. arriba + vol. abajo)` | ±0.6 (80/20) | lo graba la app |
| **TRIN** | `TRIN-NYSE` / `TRIN-NASD` | `−ln(TRIN)` | `ln 2` (TRIN 0.5 = +100, 1 = 0, 2 = −100) | IB, velas de 1 min |

- **TRIN sustituye al "% sobre el VWAP" del Pine**, que IB no tiene. Con el logaritmo, un TRIN de 0.5 y uno de 2 pesan lo mismo en sentido contrario.
- **ADD y VOLD son ratios, no netos**, como en el Pine: un día 75/25 se lee igual coticen 3,000 o 5,000 emisoras, y VOLD no depende del volumen del día. Para eso hacen falta avances y retrocesos por separado. `AD-*` manda los avances en `bid` y los retrocesos en `ask`, y `VOL-*` el volumen al alza en `bid` y a la baja en `ask`, en acciones y acumulado del día. **Comprobado el 2026-12-15 con el mercado abierto** en los dos mercados ([ticket 01](issues/01-comprobar-ad-y-vol.md)).
- **El VOLD de IB no es el del Pine.** El ADD cuadra con TradingView, pero el VOLD no (NYSE −0.24 contra −0.39; NASDAQ +0.24 contra +0.08): todo indica que IB no reclasifica el volumen de una acción cuando esta cambia de signo y TradingView sí. Se usa el de IB, sabiendo que se mueve menos a medida que avanza el día.
- **Mercado**: un ajuste global, **NYSE** por defecto, `NYSE`, `NASDAQ` o `Both`. Con `Both` cada componente se calcula por separado en cada mercado y se promedian 50/50 (si falta en uno, cuenta el otro).

### Sesión

- Solo la sesión regular, 9:30–16:00 ET. Fuera, el panel queda vacío y el estado es `CLOSED`.
- **Calentamiento**: los primeros 5 minutos se dibujan en gris; ADD y VOLD salen de muy pocas operaciones y oscilan mucho.
- La EMA del TICK y la línea de señal empiezan de nuevo en cada apertura; nada de la sesión anterior entra.

### Lo que se ve

- **Panel bajo las velas** (bajo RVOL y CVD si están), creado solo con MIS encendido:
  - histograma del score: **cian** sobre cero y subiendo, **azul** sobre cero y bajando, **rojo** bajo cero y bajando, **granate** bajo cero y subiendo, **gris** en el calentamiento;
  - **línea de señal** naranja: EMA 9 del score;
  - líneas discontinuas en **±60** (umbral) y punteadas en **±20** (banda neutral), y una tenue en 0;
  - el valor del score en su eje.
- **Cabecera del gráfico**: `MIS NYSE  BULL +64  TICK +72 · ADD +55 · VOLD +61 · TRIN +48`, cada número coloreado por su signo. Estados: `BULL` / `BEAR` (fuera de ±20), `NEUTRAL` (dentro de ±20), `WARM-UP`, `CLOSED`, `NO DATA`. Un componente sin valor sale como `n/a`. Con `Both`, el estado lleva `NYSE+NASDAQ`.
- **Líneas de componentes**: una opción del menú, apagada por defecto, que añade al panel las cuatro componentes (×100) como líneas finas.
- **Intervalos**: un punto por vela, el score del último minuto cerrado dentro de ella; la vela en curso, el del minuto en curso. Deshabilitado en `1d` con `not on 1d`. En un gráfico de contrato de opción no se ofrece.
- **Sesión pasada**: los minutos de esa sesión (TICK y TRIN de IB, ADD y VOLD si se grabaron). **Replay** (spec 64): solo los minutos hasta la hora T.

### Rendimiento (por qué se quitó la versión anterior)

- **El score no es un `Indicator` de `indicators.ts`** ni pasa por `IndicatorsPrimitive.recompute`. Tiene su propio modelo y sus propias series en el panel.
- **Un tick de precio no hace nada en el MIS.** El panel solo se actualiza con un mensaje `internals` del `/ws`, que el backend manda como mucho una vez por segundo para el minuto en curso y una vez al cerrar cada minuto.
- **El cálculo es incremental**: cerrar un minuto añade un punto; el minuto en curso solo cambia el último. Volver a calcular la sesión entera (≤ 390 minutos) solo al cargar, al cambiar de mercado o de sesión.
- **Apagado no cuesta nada en el frontend**: sin MIS encendido en ningún gráfico no hay panel, ni series, ni suscripción a `internals`.
- En el backend, las líneas de TICK y TRIN se abren solo mientras algún cliente tiene MIS encendido. Las de ADD y VOLD sí se abren durante la sesión con el backend conectado, para grabar (ver abajo): son 4 líneas de nivel 1 de las 100 que IB comparte con el GEX y TWS.

## Historias de usuario

1. Como trader, quiero un grupo **Internals** en el menú Indicators con un interruptor **MIS**, apagado la primera vez, para activarlo cuando lo quiera.
2. Como trader, quiero elegir el mercado (`NYSE`, `NASDAQ`, `Both`) en el mismo menú, una vez para toda la app, para que SPY y QQQ lean el mismo score.
3. Como trader, quiero el MIS en un panel bajo las velas con el mismo eje de tiempo y la misma cruz, para leer la participación en la vela que señalo.
4. Como trader, quiero el histograma con cuatro colores según el signo y si sube o baja, para ver de un vistazo si la presión crece o se apaga.
5. Como trader, quiero la línea de señal y las líneas de ±60 y ±20, para distinguir un día de tendencia de uno de rango.
6. Como trader, quiero los primeros 5 minutos en gris, para no fiarme del ruido de la apertura.
7. Como trader, quiero el estado, el score y cada componente en la cabecera del gráfico, para leerlos sin mirar el panel.
8. Como trader, quiero `n/a` en un componente que no llega y que el score siga con los demás, para que un dato que falta no lo tire a cero.
9. Como trader que abre la app a media sesión, quiero el score desde la apertura con TICK y TRIN, y ADD y VOLD desde que se empezaron a grabar, con una nota `ADD/VOLD since 10:42`, para saber qué parte está completa.
10. Como trader, quiero que el MIS siga el intervalo del gráfico (un punto por vela) y que no se ofrezca en `1d` ni en un gráfico de contrato.
11. Como trader, quiero ver el MIS de una sesión pasada y en el replay, para estudiar días anteriores.
12. Como trader, quiero un aviso en el panel cuando IB no da datos por falta de suscripción (`No internals from IB: market data subscription`), para saber qué arreglar.
13. Como trader, quiero que encender el MIS no haga más lentos los gráficos, y que apagado no cueste nada.
14. Como trader, quiero poder mostrar las cuatro componentes como líneas en el panel, para ver cuál tira del score.
15. Como trader, quiero que la app recuerde si el MIS está encendido en cada gráfico, el mercado elegido y las líneas de componentes, en el estado guardado.
16. Como trader, quiero un tooltip en el interruptor que explique el MIS en una frase.

## Decisiones de implementación

- **Backend, `internals.py`** (nuevo): los ocho contratos `Index(sym, 'NYSE' | 'NASDAQ', 'USD')`, resueltos por `Contracts` sin ser tickers que el usuario pueda cargar. Da por minuto, por mercado, `tick` (cierre), `trin` (cierre), `adv`, `dec`, `upVol`, `downVol` (el último valor del minuto), con `null` donde no hay.
  - **Histórico** de TICK y TRIN: `reqHistoricalData(…, '1 D', '1 min', 'TRADES', useRTH=True)` por `answers.answered` (30 s), una vez por sesión y contrato y cacheado.
  - **Vivo**: líneas de nivel 1 por `Level1Lines`, nunca un segundo `reqMktData` del mismo contrato. TICK y TRIN, `last`; ADD y VOLD, `bid` y `ask`.
  - **Grabación** de ADD y VOLD de los dos mercados: una muestra cada 5 s en una tabla nueva **`internal_minute`** del `Store`, una fila por mercado y minuto con el último valor (no `internal_sample`, que `store.py` borra al arrancar). Durante la sesión regular, con el backend conectado, esté el MIS encendido o no; un corte deja un hueco. Se guardan como las demás grabaciones del `Store`, para poder ver sesiones pasadas.
  - **Transporte**: `GET /api/internals?session=YYYY-MM-DD` da los minutos de la sesión (hoy por defecto), con `recordedFrom` (el primer minuto grabado de ADD y VOLD) y `notice` (sin suscripción, IB caído). El `/ws` lleva `internals` con el minuto en curso (como mucho 1/s) y el minuto que se cierra; un cliente lo pide al encender el MIS y deja de pedirlo al apagarlo en su último gráfico.
  - Errores de IB 10168 / 354 (sin suscripción en vivo) y 162 (histórico) dan el `notice`, no una excepción. Son de los códigos que `CLAUDE.md` da por supuestos hasta comprobarlos en TWS.
- **Frontend, `internals.ts`** (nuevo, puro, vitest): de los minutos al score.
  - `components(minute, market)`: cada componente en −1…+1 o `null`; la EMA del TICK por sesión; `Both` como media de los dos mercados.
  - `score(components)`: la suma ponderada renormalizada, `null` sin ninguna.
  - `signal`: EMA 9 del score, reiniciada en la apertura.
  - `tone(score, previous, warm)`: `up` / `fading-up` / `down` / `fading-down` / `warm`.
  - `state`: `BULL` / `BEAR` / `NEUTRAL` / `WARM-UP` / `CLOSED` / `NO DATA`.
  - `perCandle(minutes, interval)`: el punto de cada vela.
  - Topes, umbrales, longitudes y pesos son constantes del módulo en esta versión (los del Pine); no van a Settings.
- **Frontend, panel**: un subpanel de `GexChart` como los de RVOL y CVD, con una serie de histograma (color por punto), una de línea para la señal, `createPriceLine` para 0, ±20 y ±60, y cuatro series de línea para las componentes si se piden. Se crean al encender y se quitan al apagar.
- **Hook `useInternals`**: uno por página, no por gráfico. Carga la sesión, escucha `internals` y reparte lo mismo a todos los gráficos con MIS encendido.
- **Estado guardado** (`prefs.ts`, ADR 0013, nunca `localStorage`): el interruptor por gráfico, como los demás indicadores; el mercado y las líneas de componentes, globales.
- **Colores**: tokens nuevos en todos los temas (`--mis-up`, `--mis-fading-up`, `--mis-down`, `--mis-fading-down`, `--mis-warm`, `--mis-signal` y uno por componente), distintos de los del GEX y los demás indicadores.
- Documentación: `docs/ARCHITECTURE.md` (los módulos de arriba), `GLOSSARY.md` y el `npm test` de `CLAUDE.md`.

## Pruebas

- Una buena prueba usa el comportamiento público del módulo, no cómo llega a él.
- **Frontend (vitest), `internals.ts`**: cada componente en su tope y pasado de él; TRIN 0.5 / 1 / 2; un componente `null` reparte su peso; sin ninguno no hay score; `Both` con un mercado sin dato; la EMA del TICK y la señal empiezan de nuevo en la apertura; el calentamiento; los cuatro tonos; los estados; un punto por vela a 1, 5 y 15 minutos y 1 hora, con el minuto en curso sustituyendo al último; nada fuera de la sesión.
- **Backend (pytest, `IB` falso)**: el histórico de TICK y TRIN por minuto; ADD y VOLD de `bid` / `ask`; la grabación cada 5 s solo en sesión, con su hueco tras un corte; un fallo del `Store` es un WARNING; las líneas de TICK y TRIN se abren con el primer cliente y se cierran con el último; el `/ws` no manda más de un `internals` por segundo; 10168 / 354 / 162 dan el aviso; una petición sin respuesta termina por `answers.answered`.
- **Rendimiento**, probado a mano en la app con el mercado abierto: con el MIS apagado, ningún trabajo nuevo por tick (perfil del navegador igual que sin la feature); encendido en cuatro gráficos, el frame sigue fluido y `internals` llega como mucho a 1/s.
- El panel se revisa a mano, como RVOL y CVD.

## Fuera de alcance

- **Alertas** de cruce de ±60 y de cero (el Pine las tiene): una spec aparte sobre las alertas de la spec 56.
- Pasar el MIS al **compañero de trading** como contexto.
- Ajustar topes, umbrales, longitudes y pesos desde Settings.
- Los carriles sueltos de TICK, TRIN, ADD y VOLD de la spec 43, el modo velas de la spec 46.
- El "% de acciones sobre el VWAP" (IB no lo tiene), divergencias contra el precio.
- Un ADD o VOLD aproximado con una cesta de acciones si IB no da avances y retrocesos por separado.
- Elegir el mercado automáticamente por ticker.
- El VIX y demás índices de CBOE (suscripción aparte que el usuario no tiene).

## Cómo quedó (2026-12-15)

Lo que se decidió al construirlo, o cambió respecto a lo de arriba:

- En el cable los campos van en snake_case, como el resto de la API: `up_vol`, `down_vol`, `recorded_from`.
- La señal es la EMA 9 de los **minutos**, no de las velas del gráfico como en el Pine: se lee igual a cualquier intervalo, y por encima de 1 minuto no coincide con la de TradingView.
- Una vela enseña su último minuto con score, y sale en gris solo si ese minuto es de los 5 primeros: la primera vela de 15 minutos, ya cerrada, va en color.
- Una sesión pasada, y el replay al final, dicen en la cabecera cómo acabó el día (`BULL +27`), no `CLOSED`.
- El aviso (`notice`) tiene dos causas más: `other_session` (otra sesión de IB se lleva los datos) y `history` (un histórico que falló, o minutos que el vivo perdió; se vuelve a pedir cada 3 minutos como mucho).
- Un TICK sin nada nuevo en 60 s deja de contar, y el TRIN con él si lleva callado lo mismo; el TRIN solo, a los 30 minutos. El límite del TRIN sale de las velas de 1 minuto de TradingView (hasta 13 minutos sin cambiar en el NASDAQ), no de IB: se comprueba en el ticket 08.
- De una fecha pasada IB no da el horario: si no hay velas desde las 13:00 ET, se toma por media sesión.

## Cambio del 2026-12-16: el TRIN fuera del score

El primer día (2026-12-15, SPY de 703 a 689) el MIS cerró en +15 y el Pine en −81. Reconstruido con los datos de TradingView de ese día (NYSE, velas de 5 minutos):

| | Media desde las 10:00 | Cierre |
|---|---|---|
| Pine (TICK, ADD, VOLD, % sobre el VWAP) | −54 | −81 |
| MIS ese día (solo TICK y TRIN: ADD y VOLD no se habían grabado) | +8 | +15 |
| MIS con ADD y VOLD (los de TradingView) | −27 | −40 |
| Lo mismo sin TRIN | −44 | −66 |

- **El TRIN no sustituye al "% sobre el VWAP"**, como decía esta spec. Es el cociente entre el ADD y el VOLD: dice si el volumen acompaña a las que suben más o menos de lo que les toca por número, no de qué lado está el mercado. Ese día dio +22 de media con el ADD en −69 y el % sobre el VWAP en −67. Sale del score, que es la media de **TICK, ADD y VOLD**, y del panel; queda en la cabecera con su valor, aparte: `MIS NYSE  BULL +63  TICK +72 · ADD +55 · VOLD +61  TRIN 0.78` (con `Both`, `TRIN 0.78 / 0.56`).
- **Sin ADD ni VOLD no hay score**: el TICK solo no dice nada del día. El panel lo dice (`No score without ADD and VOLD`) y la cabecera da lo que haya del resto. Con uno de los dos, el peso del otro se reparte como antes. Las sesiones anteriores al 2026-12-16 no tienen score, porque no se grabaron.
- **El TICK de IB se mueve menos** que el `USI:TICK` de TradingView (146 contra 332 de media en valor absoluto, al cierre de las velas de 5 minutos; correlación 0.73), así que con el mismo tope de ±1000 pesa poco. El tope no se toca con un solo día: se decide en el ticket 08 tras comparar varias sesiones.

## Notas

- **Pruebas de datos (2026-12-14, TWS en el puerto 7497)**, con el NASDAQ Global Index Data Service y el NYSE Global Index Feed recién contratados:
  - en vivo, los ocho índices dejaron de dar 10168 / 354; en premercado ya llegaba `TICK-NASD` (−28) y `TICK-NYSE` (−4), y el cierre de `TRIN-NYSE` (1.09);
  - histórico de 1 minuto: `TICK-NASD`, `TRIN-NASD`, `TICK-NYSE` y `TRIN-NYSE` sí (390 velas de la sesión anterior); `AD-*` y `VOL-*` no (`HMDS query returned no data`), salvo unas pocas velas diarias sueltas de `AD-NYSE`;
  - los campos en vivo de `AD-*` y `VOL-*` no se pudieron ver ese día con el mercado abierto; se vieron el 2026-12-15 (ticket 01).
- Con otra sesión de IB abierta (Client Portal, móvil), TWS no recibe los datos y el histórico responde `Trading TWS session is connected from a different IP address`.
- Los scripts de prueba están fuera del repo (`check_internals.py`, `check_nyse.py`, `check_fields.py` en el scratchpad de la sesión); el ticket 01 dejó uno en `backend/scripts/probe_internals.py` para repetirlo.
- Tickets en `issues/`: 01 comprobar los campos de AD y VOL; 02 datos de TICK y TRIN en el backend; 03 grabación de ADD y VOLD; 04 modelo del score; 05 panel y cabecera; 06 sesiones pasadas y replay; 07 avisos y casos límite; 08 rendimiento y documentación.
