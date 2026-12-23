# 74 · Trail gestionado

Status: implemented (tickets 01-08); the PAPER check (ticket 09) is pending

Un trailing stop que mueve la app, que se ve en el gráfico y que se puede configurar.

- Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Trail gestionado**, **ATR de velas**, **Stop del subyacente**, **Orden de protección**, **Barra de orden**, **Trailing de break-even**).
- ADR nuevo: [0034](../../docs/adr/0034-the-app-moves-a-holdings-trailing-stop.md). Otros: [0009](../../docs/adr/0009-break-even-stop-and-trail.md), [0010](../../docs/adr/0010-protective-orders-from-the-chart.md), [0017](../../docs/adr/0017-a-live-orders-oca-group-is-never-revised.md), [0020](../../docs/adr/0020-stop-and-take-profit-are-born-as-a-pair.md), [0026](../../docs/adr/0026-shares-trade-outside-regular-hours.md), [0028](../../docs/adr/0028-an-options-stop-can-watch-the-underlying.md) y [0033](../../docs/adr/0033-an-underlying-stop-can-be-put-on-an-open-holding.md).
- Todo el texto de la UI, en inglés (ADR 0001).

## Problema

El trail se envía a IB como `TRAIL`. En el gráfico es una línea gris y bloqueada, sin distancia ni recorrido, y solo en el gráfico del contrato: el de una opción no se ve en su subyacente. Su movimiento depende de cuándo reenvía IB la orden, así que el usuario acaba mirando TWS. Además solo se elige el precio del clic: la distancia es fija.

## Solución

El stop es una orden normal que descansa en IB, y el backend cambia su precio detrás del mercado, siempre a favor. La línea del gráfico es el precio de esa orden. Decisiones acordadas con el usuario (2026-12-23).

### Modos

| Modo | Nivel para una posición larga | De fábrica |
|---|---|---|
| `$` | precio − distancia | la distancia del clic |
| `%` | precio × (1 − %) | 1 % |
| `ATR` | precio − múltiplo × ATR de velas (14) | 2× |
| `Candles` | mínimo de las últimas N velas cerradas − 1 tick | 3 velas |

En una posición corta, y en el subyacente de un put, es al revés: el nivel va por encima del precio y con el máximo de las velas.

```
nivel nuevo = el del modo, en el tick, alejándose del mercado
stop        = max(stop, nivel nuevo)      (min si el nivel va por encima)
```

- Un nivel que no quede al menos un tick por detrás del precio no se envía: el stop se queda donde está y se vuelve a calcular con el siguiente precio o vela.
- `$`, `%` y `ATR` se mueven con el precio en vivo (`Live`, de fábrica) o al cerrar la vela (`Candle close`, con el cierre). `Candles` siempre al cierre.
- En vivo, un cambio por segundo como máximo, y solo si avanza un tick o más.
- El intervalo es el del gráfico al colocarlo, y se guarda con el trail. Cambiar o cerrar el gráfico no le afecta. En un gráfico de `1d` se usa `5m`, porque el ATR de velas es intradía.
- Sin velas suficientes para el modo, el trail no se coloca y se dice por qué.

### Qué precio sigue

- En el gráfico de un ticker con acciones: el último precio de la acción.
- En el gráfico de un contrato: el precio vivo de la opción que ya usan la barra y `Closer._last`.
- En el gráfico del subyacente de una opción: el último precio del subyacente. Mueve la condición del **Stop del subyacente**, a dos decimales. Al colocarlo sustituye lo que proteja la tenencia, take profit incluido (ADR 0033). Si solo hay Stops del subyacente, los lleva todos al mismo precio, cada uno con su cantidad.
- Con varias tenencias en el ticker, la lista del spec 73 pregunta para cuál es.

### Clic y activación

- En `$` y `%`, el clic fija el stop inicial y la distancia. Si se escribe un valor en el panel, manda el escrito y el clic solo pone el stop inicial.
- En `ATR` y `Candles`, el clic pone solo el stop inicial. Se queda ahí hasta que el nivel del modo sea mejor.
- El lado se valida contra el precio de mercado, nunca contra el precio medio.
- Activación: inmediata de fábrica, o al llegar a un precio en el lado del beneficio. Hasta entonces es un stop fijo. Una vez activado, no se desactiva.

### Estados

`waiting` (espera la activación), `trailing` y `paused` con su motivo. El trail termina, sin aviso de error, cuando la tenencia se cierra, el stop se ejecuta o se cancela, o lo sustituye otra protección (BE Stop, un stop nuevo, otro trail).

| Situación | Qué hace |
|---|---|
| IB desconectado o sin precio | deja de seguir, línea `paused`; al volver retoma solo, sin contar el máximo perdido |
| App reiniciada | igual: se lee del almacén y retoma |
| El stop tiene otro precio que el último enviado, sin que lo moviera la app | en pausa hasta que el usuario pulse `Resume` |
| IB rechaza o no confirma un cambio | el stop anterior sigue; reintenta y, a los 3 fallos seguidos, pausa y avisa |
| Otra acción corre sobre la tenencia (cierre, parcial, cantidad) | espera a que termine y sigue con la orden que quede |
| Cuenta distinta conectada (PAPER / LIVE) | el trail de la otra cuenta no se toca ni se dibuja |

### Gráfico

- Línea continua en el color del stop, con `TRAIL 612.40 · 1.20 behind · 5`. En pausa, discontinua y `TRAIL paused 612.40 · 5`. Sobre el subyacente, con el contrato, como el Stop del subyacente.
- El recorrido escalonado del stop desde que se colocó, mientras la tenencia siga abierta.
- La activación es otra línea, discontinua y arrastrable: `TRAIL starts 615.00`.
- Arrastrar la línea del trail en `$` y `%` cambia la distancia. En `ATR` y `Candles` mueve el stop y el trail sigue desde ahí. Es la única forma de alejarlo del precio.
- Un `TRAIL` de IB, puesto por `Hand to IB` o desde TWS, muestra su distancia y el color del stop, y sigue bloqueado.

### Panel

- ⌥⇧S arma la barra y abre un panel pequeño junto a ella: `Mode`, `Value`, `Interval`, `Move` (`Live` / `Candle close`) y `Start` (`Now` / `At price`). Recuerda lo último usado (`prefs.ts`). Un clic en el gráfico coloca el trail sin tocar el panel.
- Un clic en la etiqueta de un trail abre el mismo panel con `Pause` / `Resume`, `Hand to IB` y `Save`. El clic en la cantidad y en la X siguen haciendo lo de ahora.
- PAPER envía con el clic. LIVE pregunta una vez al colocar o editar, y dice: `The app will then move this stop by itself, only in your favor`. Arrastrar en LIVE pregunta, como hoy.

### BE Trail y Hand to IB

- **BE Trail** coloca un Trail gestionado en `$`, con el mismo arranque (precio medio) y la misma distancia que hoy.
- **Hand to IB** cambia el stop por un `TRAIL` de IB desde el nivel actual, por `Closer._swap`. `$` y `%` conservan su distancia; `ATR` y `Candles` pasan a la distancia que haya entre el precio y el stop. En espera de activación o sobre un Stop del subyacente no se ofrece, y se dice por qué.
- Al cerrar la app de escritorio con un trail activo, pregunta: `1 trailing stop will stop following the price. Its stop stays at IB. Quit?`. `./app.sh stop` no pregunta.

### Horario

- **Acciones, pre y after**: sigue, con el `STP LMT` del ADR 0026. Un `STP` normal se sustituye una vez, en su primer cambio fuera de horario, y eso deja un momento sin stop.
- El backend descarta las velas del after-hours, y las del pre-market llegan solo con su ajuste activado. Sin velas nuevas, `Candles` y `Candle close` no mueven el stop, y `ATR` sigue con el último ATR de velas conocido.
- **Opciones**: fuera del horario regular no se mueve, y continúa en la apertura.

### Avisos

Al activarse, al pausarse, al perder el precio, al retomar y al ejecutarse. Ninguno por cada movimiento.

## Implementación

- Módulo nuevo `backend/src/managed_trail.py`: el cálculo del nivel, puro, separado del motor que escucha precios y velas. El motor arranca en el `lifespan` y no depende de que haya una página abierta.
- Precio por `Level1Lines`, nunca un `reqMktData` propio; velas por las suscripciones existentes, con el motor como un oyente más.
- Todo cambio sale por `Closer` y `protective.send`, bajo los mismos bloqueos que las demás acciones. Un Stop del subyacente nunca sale sin su condición.
- El lado se valida con el mercado. `change_price` lo valida contra el precio medio en un stop normal, así que rechazaría un trail en beneficio: el trail no puede pasar por esa regla.
- El trail pertenece a la tenencia (cuenta y `conId`), no al id de la orden: poner un take profit, un parcial o un cierre a medias reenvía el stop con otro id.
- Tabla nueva en el almacén: configuración, estado, motivo de la pausa, último precio enviado y recorrido.
- Para el compañero, su diario y los detectores, un movimiento del trail no es que el usuario mueva el stop: ni despierta ni se mide.

## Tests

- El cálculo: cada modo, largo, corto, call y put; nunca en contra; el tick; el nivel pegado al mercado.
- El motor, contra el `FakeIB`: límite de un cambio por segundo, activación, reinicio, desconexión, stop movido en TWS, tres rechazos, otra acción en curso, stop reenviado con otro id.
- vitest de los modelos: línea, etiqueta, panel, arrastre y qué recuerda.

## Fuera de alcance

- Seguir una media o el VWAP, y los escalones.
- Futuros, hasta que su tenencia se dibuje en el gráfico ([spec 72](../72-operar-futuros/spec.md), ticket 05).
- Opciones vendidas.
- Un trail en el Bracket de una Apertura.
- Más de un trail por tenencia.
