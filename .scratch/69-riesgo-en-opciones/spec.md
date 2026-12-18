# 69 · Riesgo en las Aperturas de opciones, con el stop en el subyacente

Status: implemented, closed by the user (2026-12-18); the PAPER check of a condition on an index (SPX) is pending

Lleva a Buy Call / Buy Put el Riesgo que el [spec 51](../51-riesgo-en-acciones/spec.md) dio a las acciones. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Riesgo**, **Stop del subyacente**, **Pérdida por contrato**, **Cantidad por riesgo**, **Cantidad automática**, **Presupuesto**, **Bracket**, **Orden de protección**, **Selección de contrato**). ADR nuevo: [0028](../../docs/adr/0028-an-options-stop-can-watch-the-underlying.md). Otros: [0006](../../docs/adr/0006-trading-from-the-app.md) (reglas en el backend), [0007](../../docs/adr/0007-modify-order-prices-from-the-chart.md) (arrastrar un precio), [0010](../../docs/adr/0010-protective-orders-from-the-chart.md), [0011](../../docs/adr/0011-open-without-confirmation.md) (Ctrl+Shift), [0017](../../docs/adr/0017-a-live-orders-oca-group-is-never-revised.md) y [0020](../../docs/adr/0020-stop-and-take-profit-are-born-as-a-pair.md) (órdenes reenviadas en pareja). Todo el texto de la UI, en inglés (ADR 0001).

## Problem Statement

Una Apertura de opciones con la cantidad en blanco se dimensiona con el Presupuesto: cada una pone el mismo dinero, sin relación con lo que se pierde si la idea falla. El usuario decide su salida en el gráfico del subyacente («si TSLA pierde 396, me equivoqué»), pero la app solo sabe poner el stop como un porcentaje de la prima. Ese stop:

- no corresponde a ningún nivel del gráfico;
- puede saltar por el spread, la volatilidad implícita o el paso del tiempo sin que el subyacente haya llegado al nivel;
- no dice cuántos contratos comprar para arriesgar una cantidad fija.

## Solution

El diálogo de Buy Call / Buy Put tiene un campo **Underlying stop**: el precio del subyacente donde la idea deja de valer. Con un **Riesgo** de opciones fijado (`Risk %`, Ajustes, Trading, Options) y la cantidad en blanco, la app compra los contratos que, si el subyacente llega a ese precio, pierden aproximadamente ese porcentaje del net liquidation:

```
distancia             = |spot − stop|
pérdida por contrato  = min(|delta| × distancia, prima) × 100
riesgo $              = net liquidation × Risk % / 100
contratos             = floor(riesgo $ / pérdida por contrato)
```

La cantidad se limita por lo que pagan el Presupuesto de opciones (si está fijado) y el poder de compra (si IB lo da), el más estricto de los dos. El stop es una orden de IB: cuando el subyacente cruza el precio, vende la opción a mercado, también con la app cerrada.

TSLA a 398, call a $1.00 con delta 0.40, Riesgo de $400 y Presupuesto de $1,000:

| Underlying stop | Distancia | Pérdida por contrato | Por Riesgo | Cantidad | Pérdida estimada en el stop | Prima total |
| --- | --- | --- | --- | --- | --- | --- |
| 396.00 | 2.00 | $80 | 5 | **5** | $400 | $500 |
| 394.00 | 4.00 | $100 (tope en la prima) | 4 | **4** | $400 | $400 |
| 397.70 | 0.30 | $12 | 33 | **10** (limitada por el Presupuesto) | $120 | $1,000 |
| en blanco, `Stop loss %` 20 | en la prima | $20 | 20 | **10** (limitada por el Presupuesto) | $200 | $1,000 |
| en blanco, sin `Stop loss %` | sin stop | $100 (prima entera) | 4 | **4** | $400 | $400 |

Con la posición abierta, el stop se ve como una línea en el gráfico del subyacente y se arrastra como las demás.

## User Stories

### Abrir

1. As a trader, I want an **Underlying stop** field in the Buy Call / Buy Put dialog, so that my exit is the chart level where my idea is wrong.
2. As a trader with an options Risk set, I want a blank quantity sized so that the underlying reaching my stop loses about that percentage of net liquidation, so that every option trade risks the same.
3. As a trader, I want the loss per contract worked out from the contract's delta and the distance to the stop, so that I can check the math by hand.
4. As a trader, I want the loss per contract never above the premium paid, so that a far stop or a 0DTE is sized by what I can really lose.
5. As a trader, I want the stop below the underlying's price for a call and above it for a put, and the Open refused otherwise, so that a typo can't place a stop that fires at once.
6. As a trader, I want a stop that isn't a number, or is ≤ 0, to mark the field and disable Confirm.
7. As a trader, I want the stop rounded to a cent before its side is checked, so that the sizing uses the price placed.
8. As a trader, I want a quantity I type used as it is, with the Underlying stop still placed and the estimated loss shown.
9. As a trader with no Risk set, I want to be able to use an Underlying stop, with the Budget sizing the Open as today.
10. As a trader with neither a Risk nor an Underlying stop, I want option Opens exactly as today.
11. As a trader with a Risk set and the stop blank, I want each contract counted at what my `Stop loss %` would lose, so that the Risk applies to the stop I do have.
12. As a trader with a Risk set, the stop blank and no `Stop loss %`, I want each contract counted at its whole premium and the Open accepted, since a bought option can't lose more.
13. As a trader using Ctrl+Shift+C / Ctrl+Shift+P, I want the rules of a blank stop, so that the instant Open keeps working and is still sized by the Risk.
14. As a trader, I want the Underlying stop to replace the `Stop loss %` one when I type it, so that a holding has a single stop and the premium's can't take me out first.
15. As a trader, I want no take profit sent beside an Underlying stop, and the dialog to say so, since IB holds it back for margin and it would never fill (ticket 03).
16. As a trader with automatic contract selection, I want a contract whose loss per contract is over the Risk left out and the next best one taken, so that no contract is bought over the Risk.
17. As a trader, I want the Open refused when no contract fits the Risk, with a reason that says so.
18. As a trader with manual selection, I want the contract I picked refused when one alone is over the Risk, with both amounts in the reason.
19. As a trader, I want the Risk Quantity capped by the options' Budget, so that a tight stop never builds an oversized position that a gap could wipe out.
20. As a trader, I want it capped by the buying power IB reports too, so that there is a limit with no Budget set.
21. As a trader, I want a Risk-sized Open refused while net liquidation is unknown or ≤ 0.
22. As a trader, I want to buy options on indices (SPX, NDX, RUT) with the stop on the index itself.
23. As a trader, I want the Daily Loss Limit, the opposite-holding check, the contract filters, the IV filter and the one-Open-at-a-time rule applied as today.
24. As a trader, I want the backend to size the Open again when it's placed, so that a stale preview never decides the quantity.

### La vista previa

25. As a trader, I want the preview to refresh a moment after I type the stop, as it does for the quantity.
26. As a trader, I want to see the Risk with its dollars, its percentage and the loss per contract, or `Off`.
27. As a trader, I want to see the stop and how far the underlying is from it, so that I notice a wrong level.
28. As a trader, I want to see the estimated loss at the stop, marked as an estimate, apart from the whole premium, which is the most I can lose.
29. As a trader, I want to see which cap cut the quantity.
30. As a trader, I want all of it worked out again as the option's and the underlying's prices move, so that what I see is what the backend would place.
31. As a trader, I want Confirm disabled with the reason when the underlying crosses my stop while the dialog is open.
32. As a trader, I want the quantity's placeholder to read `auto (risk)` while the options' Risk is set.
33. As a trader, I want the log to show the Risk, the delta, the distance, the loss per contract, the quantity and the cap, so that I can check the math afterwards.

### Con la posición abierta

34. As a trader, I want the Underlying stop drawn as a line on the underlying's chart with its contract and quantity, so that I see it where I chose it.
35. As a trader, I want to drag that line to move the stop: PAPER sends on release, LIVE asks first.
36. As a trader, I want a move to the wrong side of the underlying's price refused, so that I can't fire the stop by dragging it.
37. As a trader, I want to move the stop past where the underlying was when I entered, so that I can protect a profit.
38. As a trader, I want the orders list to read `Stop · TSLA ≤ 396.00` (`≥` for a put), so that I don't take it for a plain market order.
39. As a trader, I want BE Stop, BE Trail, and a stop or a trailing stop placed on the contract's chart to replace the Underlying stop, with a notice that says so, so that there is never more than one stop.
40. As a trader, I want Bracket refused while an Underlying stop rests, with the reason.
41. As a trader, I want a take profit beside an Underlying stop refused, with the reason, so that I don't count on an exit that IB holds back.
42. As a trader, I want Close to cancel the Underlying stop, Close Half to shrink it, and its quantity to be changeable like any order's.
43. As a trader, I want the app to recognise the stop after it restarts or IB reconnects.
44. As a trader, I want the companion to know the holding has a stop at a price of the underlying, so that it doesn't say I have none.
45. As a trader, I want a stop IB turns down reported as any other rejection.

### Ajustes y documentación

46. As a trader, I want a `Risk %` field in Settings, Trading, Options (0–100, 0 excluded, decimals, empty = off), with its environment value and override, apart from the shares' one.
47. As a trader, I want `GLOSSARY.md`, `CLAUDE.md`, the architecture document, the environment's example and spec 25's settings table to describe all this.

## Implementation Decisions

### Ajustes

- Campo nuevo `Risk %` en Trading, Options → `OPT_RISK_PERCENT`: porcentaje, 0 excluido y hasta 100, decimales; vacío o fuera de rango = apagado, con el mismo aviso que el de acciones. Las opciones no heredan `ORDER_RISK_PERCENT`, como no heredan ninguno de los otros.
- `ORDER_TP_R` sigue siendo solo de las acciones.

### Apertura

- **Petición.** Gana `underlying_stop` (opcional, finito), solo de opciones: en una Apertura de acciones se rechaza, igual que `stop_price` se rechaza en una de opciones. La vista previa y el envío lo aceptan igual.
- **Orden de las reglas.** Las de hoy hasta la cantidad > 0; después stop > 0 (a centavo); con Riesgo y cantidad en blanco, net liquidation > 0 y, si el Presupuesto está fijado, cash conocido; spot; lado del stop; selección del contrato; dimensionado; take profit.
- **Lado.** Se mide contra el precio del subyacente, no contra la prima: `TSLA: underlying stop $400.00 must be below $398.00 for a call`.
- **Pérdida por contrato**, en dólares y redondeada a centavos:
  - con Underlying stop: `min(|delta| × distancia, entrada) × 100`, con la delta del modelo de IB para el contrato, la misma que filtra la selección;
  - sin él y con `Stop loss %`: `(entrada − stop de la prima) × 100`;
  - sin ninguno: `entrada × 100`.
- **Dimensionado**, solo con la cantidad en blanco. Con Riesgo: `floor(riesgo $ / pérdida por contrato)`, sin ruido de coma flotante, y luego el mínimo con lo que pagan el Presupuesto (si está fijado) y el poder de compra (si IB lo da). Sin Presupuesto fijado, el Riesgo dimensiona solo con el otro tope. Sin Riesgo: el Presupuesto, como hoy.
- **Selección.** Con Riesgo y cantidad en blanco, los filtros del contrato ganan uno: un contrato cuya pérdida supera el Riesgo queda fuera (`risk $138 > $100`), y cuenta en el resumen de por qué no cabe ninguno. La puntuación no cambia. Un contrato elegido a mano que no lo pasa se rechaza. El contrato que la vista previa recuerda para el envío depende también del stop y del Riesgo.
- **La tabla de la selección manual** no aplica este filtro, porque se pide antes de que haya un stop: el rechazo llega con la vista previa.
- **Patas.** Con Underlying stop, la pata de stop del Bracket es la del subyacente y la de `Stop loss %` no se envía. El take profit tampoco: IB lo retiene por margen junto a una venta condicionada (ticket 03, ADR 0028).
- **Sin tope por gamma ni tiempo.** Solo delta, a propósito: ver Further Notes.

### La orden

- Una venta a mercado de la opción, GTC, con una condición de precio sobre el subyacente: se activa por debajo en un call y por encima en un put. Cuelga de la entrada como las demás patas. Para un índice, la condición es sobre el propio índice en su bolsa.
- La condición solo se evalúa en horario regular, que es cuando la opción se puede vender. Método de disparo, el de IB por defecto.
- **Se reconoce por una marca propia en la referencia de la orden**, como ya se reconocen la entrada y el Cierre en reposo, no por el tipo (que es el de cualquier orden a mercado). El precio se lee de su condición. Una orden condicionada puesta en TWS no lleva la marca y se trata como hoy.
- **Nunca viaja sin su condición.** Toda copia, cambio de tamaño, reenvío o restauración conserva la condición y la marca; sin la condición sería una venta inmediata. Hoy la copia para reenviar no las lleva. Además, el envío se niega a mandar una orden con la marca y sin condición.
- Las copias no comparten la lista de condiciones con la orden viva: mover el stop no puede alterar la que sigue en reposo.

### Con la tenencia abierta

- El Underlying stop cuenta como **el stop de la tenencia** para todas las acciones sobre ella. Es un tercer tipo en el lado de la pérdida, junto al stop y al trailing.
- BE Stop, BE Trail y la Orden de protección de stop o trailing lo sustituyen con el orden de operaciones del ADR 0017 (cancelar, esperar, enviar el stop primero, restaurar si falla). Las vistas previas y los avisos lo nombran (`replaces the underlying stop at 396.00`).
- Añadir un take profit, o un Bracket, se rechaza mientras el Underlying stop está en reposo: IB retendría el take profit por margen (ticket 03).
- **Mover el precio** usa el mismo camino que los demás, pero el precio es del subyacente: va a centavo y su lado se comprueba contra el precio actual del subyacente, no contra el precio medio de la tenencia. Sin precio del subyacente, se rechaza.
- La Cantidad no se recalcula al moverlo.

### Lo que ve la página

- La vista previa de una opción añade `underlying_stop`, `spot`, `loss_per_contract`, `loss_at_stop` (null sin ningún stop), `risk`, `sized_by`, `cap` y `caps`, con el mismo significado que en acciones. `stop_loss` es null con un Underlying stop.
- Cada orden de la cuenta añade `underlying_stop` (`{price, above}`) o null.
- **Diálogo.** Campo **Underlying stop** bajo Quantity, solo en Buy Call / Buy Put y no en modo automático; placeholder `optional`. Mismo retardo y mismo descarte de respuestas tardías que el Stop price de acciones. Líneas:
  - `Risk`: `$400.00 (1%) · $80.00/contract`, `N/A (1%, no net liquidation)` u `Off`;
  - `Stop loss`: `TSLA ≤ $396.00 · $2.00 away`, o el de la prima, como hoy;
  - `Loss at stop`: `≈ $400.00`;
  - `Max loss`: la prima total;
  - `capped by Budget` / `capped by buying power` junto al coste.
- **En vivo.** La página recalcula con la prima, el spot en vivo del subyacente y la delta (la de la tabla en la selección manual, que llega en vivo; si no, la de la vista previa). Un subyacente que cruza el stop bloquea Confirm. El cálculo vive en el modelo puro de la Apertura, no en el componente.
- **Línea en el gráfico del subyacente**, solo en la última sesión, como las órdenes de acciones: `SL 396.00 · 5 × 400 C`. Una por orden, aunque haya varias opciones del mismo subyacente. Mientras la entrada no se haya ejecutado también se ve. No se dibuja en el gráfico del contrato, cuya escala es la prima.
- **Log.** `Risk $400.00 (1%) / $80.00 per contract (delta 0.40 × $2.00) = 5 contracts`, más `; capped by Budget $1,000.00 to 10 contracts` si toca.

## Testing Decisions

- Un buen test comprueba lo que el usuario obtiene: las órdenes que llegan al IB falso (tipo, cantidad, condición, pareja), la respuesta de la vista previa, el motivo de un rechazo, la línea del log. No prueba ayudantes internos.
- Sin puntos de prueba nuevos: se usan los tres que ya usó el spec 51, más los de las acciones sobre una tenencia.
- **1. Los endpoints contra el IB falso**, que es el principal.
  - *Apertura* (como los tests de Apertura de opciones y los de Riesgo en acciones): cada fila de la tabla de arriba, en call y put; delta frente al tope de la prima; lado equivocado y stop que redondea sobre el spot; `stop_price` en opciones y `underlying_stop` en acciones; net liquidation desconocido; los dos topes y cuál gana; sin Presupuesto; cantidad escrita; Riesgo apagado con stop; contrato descartado por Riesgo y el siguiente elegido; ninguno cabe; elegido a mano; índice; línea del log.
  - *La orden*: condición, contrato vigilado, dirección, marca, y que con Underlying stop no sale la pata de `Stop loss %`.
  - *Sobre la tenencia* (como los tests de protección, break-even, Bracket, Cierre, precio y cantidad de las órdenes): mover el precio y su lado; BE Stop, BE Trail, stop y trailing lo sustituyen, y lo restauran si falla el nuevo; **añadir un take profit se rechaza**; Close lo cancela; Close Half y el cambio de cantidad conservan la condición; ninguna orden con la marca sale sin ella.
  - *Cuenta y companion*: la fila de la orden lleva su precio y dirección; el companion ve el stop.
- **2. Los ajustes** (como los del Riesgo de acciones): lectura, rango, vacío, anulación.
- **3. Los modelos puros de la página**: la Apertura (lectura del campo, recálculo en vivo, textos, Confirm bloqueado), las líneas de orden (línea en el subyacente, rango del arrastre, varias opciones, ninguna en el gráfico del contrato), la lista de órdenes y el Bracket pendiente (sin pata de stop).
- Sin tests de componentes, como hoy.
- Los tests de opciones y de acciones que ya existen siguen verdes sin tocarlos, salvo los que enumeran los campos de la vista previa o de una orden.
- **En PAPER, a mano**: ver Further Notes.

## Out of Scope

- Poner el stop arrastrando una Apertura de opciones en el gráfico (el ADR 0027 la deja fuera porque falta diseñar ahí la selección del contrato).
- Poner un Underlying stop sobre una tenencia ya abierta que no lo tiene.
- Take profit a un precio del subyacente, o como múltiplo de la distancia al stop.
- Trailing sobre el subyacente.
- Riesgo distinto según la calidad de la entrada («Grado A / B»).
- Contar en la Pérdida por contrato la gamma, el tiempo, la volatilidad, el spread o las comisiones.
- Recalcular la cantidad al mover el stop, o dimensionar por Riesgo al añadir a una tenencia.
- Limitar el Riesgo por lo que queda hasta el Límite de pérdida diaria.
- Vender opciones.

## Further Notes

- **Por qué solo delta.** Se compararon la prima entera, la delta, la delta con gamma y Black-Scholes en 216 casos teóricos con volatilidad constante (tres subyacentes, de 0 a 7 días, deltas de 0.30 a 0.50, stops del 0.15 % al 1.5 %). Pérdida media frente al Riesgo fijado:

  | El stop salta… | Delta con tope en la prima | Delta y gamma, corregida |
  | --- | --- | --- |
  | al instante | 89 % | 100 % |
  | 1 hora después | 97 % | 110 % |
  | 3 horas después | 115 % | 129 % |

  Ignorar la gamma exagera la pérdida por movimiento, y ese margen compensa más o menos la primera hora de paso del tiempo. Sin corregir, la fórmula con gamma da pérdidas negativas con un stop lejano.
- **Dónde se queda corta.** Con stops muy ceñidos, sobre todo en 0DTE y si tardan en saltar, o si cae la volatilidad implícita. Un hueco de apertura o un subyacente que se mueve muy rápido también pierden más. Por eso el diálogo marca la pérdida como estimada y enseña aparte la prima total, y conviene tener fijado el Presupuesto.
- **Sin comprobar con IB** al escribir el spec (lo que se ha visto está en los comentarios del ticket 03), para un ticket final en PAPER con el usuario:
  1. acepta la venta a mercado condicionada como pata de un Bracket de opciones, junto al take profit;
  2. qué estado le da mientras espera, y si la cuenta la lista como viva;
  3. al activarse cancela el take profit, y al revés, en el Bracket y en la pareja reenviada;
  4. permite cambiar el precio de la condición y la cantidad de la orden viva; si no, se cancela y se envía otra, como hace el ADR 0017 con los grupos;
  5. la condición sobre un índice funciona;
  6. devuelve la condición y la marca al reconectar.
- Tickets, en [issues](issues/): (01) los reenvíos conservan la orden entera; (02) comprar con Underlying stop; (03) primera comprobación en PAPER; (04) Cantidad por Riesgo y su filtro en la selección; (05) las acciones sobre la tenencia; (06) la línea en el gráfico del subyacente; (07) comprobación final en PAPER. El 02 rechaza las acciones que pondrían un segundo stop hasta que el 05 las resuelve, así que se puede usar sin él. El 05 y el 06 esperan al 03, porque dependen de lo que IB acepte.
