# 60. Barras compuestas VOL + OI

Estado: implementado (2026-12-14).

Una opción del perfil de GEX en la que cada barra muestra a la vez las dos métricas de su strike: un tramo de VOL y otro de OI. Cada métrica se mide en su propia escala. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Barras**, **Métrica**, **Nivel mayor**, **Zero gamma**). UI en inglés (ADR 0001).

## Por qué así

Medido el 2026-12-14 sobre 715 fotos grabadas en horario regular (1.er vencimiento, unas 640 de SPY y QQQ):

- **No es una suma (`N = VOL + OI`).** En SPY y QQQ, VOL es el 96 % del GEX absoluto (mediana), así que la suma es casi VOL. Además el OI (posiciones al cierre anterior) y el volumen (aperturas, cierres e intradía de hoy) no son partes de un total.
- **No comparten escala en dólares.** Apilando dólares en una franja de 300 px, en SPY y QQQ después de las 10:00 el tramo de OI mide 3 px de mediana y no llega a 4 px en el 57 % de los strikes principales.
- **Cada tramo conserva su signo.** VOL y OI tienen signo contrario en el 24 % de los strikes principales de SPY y QQQ, y en el 30 % de los demás tickers.

## Las barras

- Siguen siendo una por strike del 1.er vencimiento, en la misma franja, saliendo del borde derecho, a la misma altura y con el mismo grosor.
- Cada barra tiene dos tramos contiguos: **VOL pegado al borde** y **OI en la punta**.
- Color de cada tramo, por el signo del net de su métrica en ese strike, con las variables que ya existen:

| | Positivo | Negativo |
| --- | --- | --- |
| VOL | `--bar-positive` (verde) | `--bar-negative` (rojo) |
| OI | `--oi-bar-positive` (azul) | `--oi-bar-negative` (naranja) |

- Longitud. Para cada strike, `v = |net VOL| / máx|net VOL|` y `o = |net OI| / máx|net OI|`, con los máximos sobre las barras del perfil. La barra mide `(v + o) / máx(v + o) × alcance`, así que la más larga llena la franja; cada tramo, su parte proporcional.
- Una métrica sin ningún net (todo 0) no aporta tramo a ninguna barra. Un strike con net 0 en una métrica solo tiene el tramo de la otra, y con 0 en las dos no se dibuja.
- Un tramo con net distinto de 0 mide al menos 1 px.
- El extremo redondeado es solo el exterior de la barra entera; la unión entre tramos es recta.
- El orden de los tramos y sus escalas no dependen de la métrica elegida.

## Niveles y lo demás

(Cambiado el 2026-12-14: antes seguían la métrica marcada antes de añadir la otra, así que dependían del orden de los clics.)

Con las barras compuestas, el orden en que se marcaron VOL y OI no cambia nada:

- **Mayores**: los de las dos métricas, de los vencimientos encendidos. Los que coinciden en un strike son una sola línea y píldora, que los nombra por DTE (`VOL+ OI+ 0DTE 640`, `VOL+ 0DTE · OI+ 1DTE 640`), con el color y el trazo del primero (1.er vencimiento antes que el 2.º, VOL antes que OI). Las barras gruesas son las de los mayores del 1.er vencimiento de ambas.
- **Zero gamma y zonas de gamma**: no se dibujan, para no añadir líneas; su interruptor del menú queda desactivado.
- **Net GEX** de la leyenda: el de VOL, y lo dice (`Net GEX VOL`).
- **Alertas**: los mayores del 1.er vencimiento de las dos métricas; ninguna de zero gamma.
- **Compañero**: VOL.
- El aviso `no VOL data` / `no OI data` sale de cada métrica sin datos.

El movimiento esperado y el alcance de la escala de precios (todos los strikes) no cambian. No hay cambios en el backend: el perfil ya trae las dos métricas, también en una sesión o un perfil pasados.

## Activación

- Sin interruptor propio: los botones **VOL** y **OI** de la métrica, en el menú **gex**, pueden estar marcados a la vez, y entonces las barras son compuestas. Con una marcada, pulsar la otra la añade; con las dos, pulsar una la quita; siempre queda una. (Cambiado el 2026-12-14: antes era un interruptor **composite bars**.)
- La métrica elegida pasa a ser VOL, se hubiera marcado antes la que fuera. El botón del menú resume `VOL+OI`, y la muestra de **bars** es de dos colores.
- Es una capa más del GEX (`GexLayers.composite`): se guarda por gráfico en la disposición y la sincroniza **Sync charts → GEX**. A diferencia de las demás capas, lo que no tenga valor guardado queda apagado.
- Apagado, las barras se dibujan como hoy.

## Tooltip

Con las barras compuestas, la parte de GEX pasa de una columna a dos, **VOL** y **OI**, con las filas `net`, `calls` y `puts` en dólares. La tabla de volumen, OI e IV por call y put no cambia. El puntero está sobre la barra en cualquiera de sus dos tramos.

El largo de una barra compuesta no son dólares: el valor en dólares solo está aquí.

## Límite aceptado

Con escalas propias, el tramo de VOL dice cuánto destaca un strike en el volumen, no cuánto volumen hay. A las 9:30, con muy poco volumen, pesa en la barra lo mismo que el OI.

## Pruebas

- `gexProfilePrimitive.test.ts`: las longitudes de los tramos (escalas propias, signos contrarios, una métrica a 0, un strike a 0 en una o en las dos, el mínimo de 1 px).
- `gexLayers.test.ts`: `composite` apagado sin valor guardado o con uno que no es un booleano.

## Al implementar

Actualizar `docs/SPEC.md` (§8, Perfil de GEX y menú **gex**), `GLOSSARY.md` (**Barras compuestas**) y `docs/ARCHITECTURE.md`.

## Fuera

- La extensión de TradingView. (Ya no: las dibuja desde el 14 dic 2026, con las mismas reglas.)
- Una tercera métrica `VOL+OI` y la suma en dólares.
- Que la zero gamma o los niveles mayores sumen o mezclen las dos métricas.
