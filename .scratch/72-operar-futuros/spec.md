# 72 · Operar futuros de índice

Status: ready-for-agent

Open Long / Open Short de los futuros de índice (`MNQ1!`, `ES1!`…), con sus propios Ajustes, su Presupuesto y su Riesgo, y con todo lo que ya tienen las acciones para proteger y cerrar una tenencia.

- Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Futuro continuo**, **Futuro de índice**, **Roll**, **Apertura larga / corta**, **Presupuesto**, **Margen**, **Riesgo**, **Cantidad automática**, **Cantidad por riesgo**, **Bracket**, **Orden de protección**, **Apertura pendiente**, **Límite de pérdida diaria**).
- ADR nuevo: [0032](../../docs/adr/0032-index-futures-are-traded-in-the-front-month.md) (qué futuros se operan y con qué reglas propias). Enmienda el [0030](../../docs/adr/0030-futures-are-continuous-tickers-with-a-1-suffix.md), que los dejaba solo en gráficos.
- Otros ADR: [0006](../../docs/adr/0006-trading-from-the-app.md) (reglas en el backend), [0011](../../docs/adr/0011-open-without-confirmation.md) (Ctrl+Shift), [0026](../../docs/adr/0026-shares-trade-outside-regular-hours.md) (acciones fuera de horario, que aquí no aplica), [0027](../../docs/adr/0027-an-open-of-shares-can-be-sent-from-the-chart.md) (Apertura en el gráfico) y [0031](../../docs/adr/0031-futures-history-is-stitched-unadjusted.md) (la regla del roll).
- Specs de las que parte: [51](../51-riesgo-en-acciones/spec.md) (Riesgo en acciones), [67](../67-apertura-en-el-grafico/spec.md) (Apertura en el gráfico) y [71](../71-futuros/spec.md) (futuros en gráficos).
- Todo el texto de la UI, en inglés (ADR 0001).

## Problem Statement

El usuario ya ve `MNQ1!` en un gráfico con sus niveles y sus alertas, pero para operarlo tiene que irse a TWS: la app contesta `No trading for futures yet`. Allí no tiene ni su Presupuesto, ni su Riesgo, ni el Límite de pérdida diaria, ni el Bracket automático, y es donde más falta hacen: 40 puntos en contra son $80 en un MNQ y $800 en un NQ.

Además, una tenencia de futuros abierta en TWS ya aparece en la Cuenta con sus botones, pero la app trata todo lo que no es una opción como si tuviera un tick de $0.01. Un stop de MNQ a 24,960.13 no existe (su tick es 0.25).

## Solution

Con un **Futuro de índice** en el gráfico activo, Open Long y Open Short funcionan como en una acción: Ctrl+L y Ctrl+S (diálogo o gráfico, según el ajuste) y Ctrl+Shift+L y Ctrl+Shift+S (sin confirmar). La orden va al vencimiento frontal, el mismo que se ve en el gráfico.

Con el Riesgo fijado y la cantidad en blanco:

```
riesgo $             = net liquidation × Risk % / 100
pérdida por contrato = |entrada − stop| × multiplicador
contratos            = floor(riesgo $ / pérdida por contrato)
```

limitados por `floor(Presupuesto / Margen)` y por `floor(fondos disponibles / Margen)`, el más estricto. El Presupuesto limita el dinero inmovilizado; el Riesgo, la pérdida.

Ejemplo con $50,000 de net liquidation y de cash, Riesgo del 1 % ($500) y Presupuesto del 20 % ($10,000). Los Márgenes son los que dio IB el 21 de diciembre de 2026, redondeados ($9,600 en MNQ, $96,000 en NQ y $960 en NNQ):

| Apertura | Distancia | Pérdida por contrato | Por Riesgo | Tope del Presupuesto | Resultado |
| --- | --- | --- | --- | --- | --- |
| Larga MNQ (×2) | 40 pts | $80 | 6 | 1 | **1** (limitada), pierde $80 en el stop |
| Larga NNQ (×0.2) | 40 pts | $8 | 62 | 10 | **10** (limitada), pierde $80 |
| Larga NNQ (×0.2) | 400 pts | $80 | 6 | 10 | **6**, pierde $480 |
| Corta NQ (×20) | 40 pts | $800 | 0 | 0 | rechazada, sugiere `MNQ1!` |

Con una cuenta de $8,700 y los mismos porcentajes, el Presupuesto ($1,740) no paga un MNQ: la Apertura se rechaza y sugiere `NNQ1!`.

Lo que cambia respecto a las acciones:

- **El stop es obligatorio**: escrito, arrastrado o de `Stop loss %`. Sin él no se abre nada.
- **El Presupuesto se mide en Margen**, no en el valor de lo que se compra.
- **No hay «fuera de horario»**: de 18:00 a 17:00 ET todo funciona igual. Con el mercado cerrado no se abre.
- **Los precios se leen en puntos y dólares**, no en porcentaje.
- **Un Roll no mueve la tenencia**: la app avisa y el usuario la cierra.

## User Stories

### Abrir

1. As a trader, I want Ctrl+L and Ctrl+S on an index future's chart to open long and short, so that I trade it as I do a stock.
2. As a trader, I want Ctrl+Shift+L and Ctrl+Shift+S to send it without confirmation, so that a fast entry is as fast as in a stock.
3. As a trader, I want the order to go to the front month the chart follows, and the dialog to name it (`Open Long MNQ1! · Mar27`), so that I know what I buy.
4. As a trader, I want only the futures of the S&P 500 (ES, MES, NES), the Nasdaq-100 (NQ, MNQ, NNQ), the Russell 2000 (RTY, M2K, N2K) and the Dow (YM, MYM, NDOW) tradable, so that I'm never left in a contract with physical delivery.
5. As a trader, I want any other future refused with the reason, so that I know it's charted only and not broken.
6. As a trader, I want Buy Call and Buy Put refused on a future, saying options on futures aren't supported.
7. As a trader, I want an Open refused while the future is closed, saying when it opens, so that nothing sized on Friday's price fills after Sunday's gap.
8. As a trader, I want an Open at 20:00 or at 3:00 ET to work as at 10:00, with the order type I set, so that I can trade the overnight.
9. As a trader, I want an Open refused when I hold the same product the other way, in any month, so that it never reduces or flips a holding.
10. As a trader, I want MNQ allowed against NQ or NNQ, and either against QQQ, so that I can hedge on purpose.
11. As a trader, I want the Daily Loss Limit of the whole account to stop futures too.
12. As a trader, I want IB's own reason shown when it has no quote (CBOT without a subscription), so that I know why YM can't be opened.

### Stop, tamaño y Margen

13. As a trader, I want every Open of a future to need a stop, so that a leveraged position never goes out unprotected.
14. As a trader, I want to type the stop and the take profit, or have the settings give them, as in shares.
15. As a trader, I want every price put on the product's tick (0.25 in MNQ, 0.5 in NNQ, 0.1 in M2K, 1 in YM), so that IB doesn't turn the Bracket down.
16. As a trader with a Risk set, I want a blank quantity sized by what each contract loses at the stop, multiplier included.
17. As a trader, I want the quantity capped by the Budget counted in margin, so that one trade never ties up the account.
18. As a trader, I want it capped by the available funds too, so that IB doesn't reject what the app sized.
19. As a trader, I want the preview to say which cap applied (`capped by Budget`, `capped by available funds`).
20. As a trader, I want an Open refused when not one contract fits (by the Risk, the Budget or the available funds), naming the largest smaller size that would (`try MNQ1!`, `try NNQ1!`), and never have the app switch products by itself.
21. As a trader with no Risk set, I want the Budget to size the Open by its margin.
22. As a trader, I want a blank quantity refused when the Budget needs the margin and IB doesn't give it, so that it's never sized blind.
23. As a trader, I want a typed quantity to go ahead without the margin, shown as `Margin N/A`.
24. As a trader, I want a typed quantity used as it is, with a warning when it loses more than my Risk (`16× your Risk`), so that a 10 typed on NQ instead of MNQ stands out.
25. As a trader, I want the margin already known when I press the shortcut, so that asking for it doesn't slow the entry.

### Vista previa y Ajustes

26. As a trader, I want the margin and the notional in the dialog instead of a cost, so that I see what the position ties up and what it controls.
27. As a trader, I want the Risk line to show points and dollars per contract.
    - And, beside the loss at the stop, about what opening and closing costs in commissions, since on a nano it is a large part of what's at stake.
28. As a trader, I want the lines on the chart to show points and dollars.
29. As a trader, I want a Futures tab in Settings, Trading, with its own Budget, Risk, order type, stop loss, take profit and where it opens from.
30. As a trader, I want a futures setting left empty to be off, never taken from Shares, so that a 2 % stop meant for stocks isn't 500 points of NQ.

### Gráfico y tenencia

31. As a trader, I want to set an Open on the future's chart, dragging its stop and take profit, as in shares.
32. As a trader, I want the holding's entry, its orders and its fills drawn on the continuous future's chart.
33. As a trader, I want to drag those orders, change their quantity, and place a stop, a take profit, a trailing stop or a Bracket on the holding from the chart.
34. As a trader, I want Close, Close Half and the partial closes to work on a future at any hour it trades.
35. As a trader, I want a Close accepted while the market is closed, telling me it waits and that the holding has no stop meanwhile.
36. As a trader, I want BE Stop and BE Trail to work on the product's tick.
37. As a trader, I want the fills of ES1! off the chart of the stock ES, and the other way round.

### Roll y vencimiento

38. As a trader, I want to be told when the chart rolls and I still hold the old month, with its expiration day.
39. As a trader, I want that holding marked in the Account drawer until I close it.
40. As a trader, I want the Account drawer to name each future's month (`MNQ Dec26`), so that I tell two months apart.
41. As a trader, I want the chart not to draw the old month's entry and orders on the new month's prices, so that I never place a stop at a price that means something else.
42. As a trader, I want the old month closed and moved to break-even from the Account drawer.
43. As a trader, I want the app never to close, open or roll a future by itself.

## Implementation Decisions

### Qué se opera

- Los Futuros de índice son una lista fija en `futures.py`, cada índice con sus tres tamaños, de mayor a menor. La página tiene la misma en `futures.ts`.

  | Índice | E-mini | Micro | Nano |
  | --- | --- | --- | --- |
  | S&P 500 | ES | MES | NES |
  | Nasdaq-100 | NQ | MNQ | NNQ |
  | Russell 2000 | RTY | M2K | N2K |
  | Dow | YM | MYM | NDOW |

  Cada tamaño es la décima parte del anterior. Los nanos (E-nano) existen desde el 24 de agosto de 2026 y se liquidan en efectivo, con el mismo valor final que sus hermanos. Su tick es el doble en puntos que el del micro (0.5 en NNQ y NES).
- El rechazo de hoy (`_refuse_future`, `No trading for futures yet`) queda solo para los demás futuros: `CL1! is charted only: the app trades index futures (ES, NQ, RTY, YM, their micros and nanos)`.
- El contrato sale del resolvedor de continuos (`contracts.future`), con su tick, su multiplicador y sus sesiones. Nunca se envía una orden a un `CONTFUT`.
- `contracts.underlying` sigue sin dar un futuro a quien no lo pide (GEX, liquidez, opciones). Las órdenes y la cotización de entrada (`entry_quote`) lo piden expresamente.

### Reglas de una Apertura, en orden

1. Futuro de índice y Apertura de futuros (no `option`, no `underlying_stop`).
2. Límite de pérdida diaria.
3. Tenencia contraria: un `FUT` del mismo símbolo, en cualquier vencimiento. Una del mismo sentido no la impide, aunque sea de otro mes: serían dos tenencias. Un `FUT` nunca cuenta contra una acción u opción del mismo símbolo (ES), ni al revés.
4. Cantidad, stop y take profit escritos: positivos y en el tick.
5. Mercado abierto, por las sesiones de IB del vencimiento. Si IB no lista ninguna, por las horas fijas (domingo 18:00 a viernes 17:00 ET, con la pausa de 17:00 a 18:00).
6. Fondos: Riesgo y Presupuesto, como en acciones, con los ajustes de futuros.
7. Precio de entrada: ask en larga, bid en corta, el último si falta. La línea abierta vale si su último tick es reciente (5 s en horario regular, 30 s en el Overnight); si no, una foto. Nunca vale una línea vieja por estar «fuera de horario», como en las acciones.
8. Stop: el escrito o el de `Stop loss %`. **Ninguno se rechaza siempre**, también con cantidad escrita o sin Riesgo: `An Open of a future needs a stop: type a Stop price or set Stop loss % in Settings, Trading, Futures`. Después, su lado, como en acciones.
9. Dimensionado y take profit.

Una cantidad en blanco en la que no cabe ni un contrato, por el Riesgo o por un tope, se rechaza nombrando el tamaño que sí cabría: el mayor de los más pequeños del mismo índice cuya pérdida en el stop, y cuyo Margen si se conoce, entran en todos los límites, contando una décima parte por tamaño. Es una estimación: al abrir ese, se calcula con su propio Margen. Si no cabe ninguno, no se sugiere nada. `Risk $500.00 can't cover one contract of NQ1!: it loses $800.00 at its stop; try MNQ1!`.

### Margen

- Es el cambio del margen inicial de **un** contrato, por lado, según una orden de simulación de IB (*what-if*), que no se ejecuta. Pasa por `answers.answered` y por un punto único junto a `protective.send`: una simulación nunca puede salir sin su marca `whatIf`.
- Se pide en segundo plano al mostrar un Futuro de índice en un gráfico, como hoy se calienta la ventana de opciones (`warm`), y se guarda 5 minutos por contrato, lado y modo de cuenta. Una vista previa sin margen reciente lo pide y espera como mucho 3 s.
- La misma respuesta trae la **comisión** de una orden de un contrato ($0.61 en un micro y $0.46 en un nano, el 21 de diciembre de 2026). Se guarda con el Margen. IB no la da cuando la cuenta no puede con el contrato.
- Un cambio de margen que falta o es ≤ 0 (la cartera ya compensa ese contrato) es un Margen desconocido.
- Margen desconocido:
  - cantidad en blanco con Presupuesto → rechazo: `IB gave no margin for MNQ1!: type a quantity to size the order`;
  - cantidad en blanco con Riesgo y sin Presupuesto → sale, sin el tope de fondos disponibles, como hoy con el poder de compra desconocido;
  - cantidad escrita → sale, con `Margin N/A`.
- Los **fondos disponibles** son el `AvailableFunds` de IB, leído con los demás saldos de la cuenta. Desconocido = sin ese tope.
- No se vigila la subida del Margen por la noche. La app usa el que IB pide al abrir.

### Órdenes

- El Bracket es el de acciones: la entrada (`LMT` o `MKT`, según el ajuste), el stop `STP` y el take profit `LMT`, los tres GTC, enviados juntos, con la entrada marcada como Apertura.
- Todas menos las de mercado llevan `outsideRth`, porque el horario regular de IB en un futuro es solo una parte de su sesión. No hay conversión a `STP LMT` ni margen de precio: eso es de las acciones (ADR 0026). Un `MKT` se ejecuta a cualquier hora sin la marca, y con ella IB avisa de que la ignora (2109; ticket 01).
- Lo mismo vale para lo que se pone, mueve o reenvía después sobre una tenencia de futuros (Orden de protección, Bracket, BE Stop, BE Trail, reducción por un Close Half): un trailing stop también lleva `outsideRth`.
- Un Cierre es un `MKT` DAY. Con el mercado cerrado se acepta y espera, con un aviso: `Close MNQ Mar27: sell 2 waits for the market to open (Sun 18:00 ET). What it closes has no stop meanwhile`.
- **Por comprobar en PAPER** (tickets 01 y 08): que IB trabaje así los `STP`, `TRAIL` y `MKT` en el Overnight, y qué hace con un `MKT` enviado de 17:00 a 18:00.

### El tick

- El tick de un instrumento se decide en un solo sitio, que hoy no existe: `0.01` está escrito en varios puntos de `closing.py` y de la página para todo lo que no es una opción. Pasa a ser: el de la opción por su precio, el del producto en un futuro, un centavo en una acción.
- El de un futuro se lee de IB por su contrato y se guarda, también para un vencimiento que no es el frontal o un futuro que no es de índice, porque una tenencia puede ser de cualquiera. Si IB no lo da, la acción se rechaza sin enviar nada: no se adivina un tick.
- El break-even se redondea al tick hacia el lado del beneficio, como hoy.

### Cuenta

- Las filas de tenencias, órdenes y operaciones de un `FUT` llevan su mes (`contract_month`), su multiplicador y su tick. La página los usa en vez de suponer 1 y 0.01.
- Se nombran `MNQ Mar27`, en `contracts`, no `shares`.
- El `underlying` sigue siendo el continuo (`MNQ1!`).

### Ajustes

Pestaña **Futures** en Trading, entre Shares y Options. Con valor del entorno y anulación (ADR 0005), y sin heredar de Shares:

| Ajuste | Clave y variable | Valores | Vacío |
| --- | --- | --- | --- |
| Budget % | `fut_budget_percent` · `FUT_BUDGET_PERCENT` | > 0 y ≤ 100 | sin tope de Margen; sin Riesgo, no se abre con cantidad en blanco |
| Risk % | `fut_risk_percent` · `FUT_RISK_PERCENT` | > 0 y ≤ 100 | la cantidad en blanco la da el Presupuesto |
| Open futures from | `fut_order_ticket` · `FUT_ORDER_TICKET` | `Dialog` / `Chart` | `Dialog` |
| Order type | `fut_order_type` · `FUT_ORDER_TYPE` | `MKT` / `LMT` | `LMT` |
| Stop loss % | `fut_sl_percent` · `FUT_SL_PERCENT` | 0 a 100 | sin stop de los Ajustes: hay que escribirlo |
| Take profit % | `fut_tp_percent` · `FUT_TP_PERCENT` | 0 a 100 | sin take profit |
| Take profit (× stop distance) | `fut_tp_r` · `FUT_TP_R` | > 0 y ≤ 100 | se usa Take profit % |

- El Presupuesto es un porcentaje del cash y el Riesgo, del net liquidation, como en acciones.
- `futures_config` pone estos valores en los campos que lee el plan, igual que `options_config`.
- El texto de ayuda de `Stop loss %` recuerda la escala: `0.15% of NQ at 25,000 is 37.5 points`.

### Vista previa y página

- La respuesta de la vista previa de un futuro añade: `future` (`{root, contract_month, multiplier}`), `margin` (el total, o null), `margin_per_contract`, `notional`, `commission` (la estimada de abrir y cerrar toda la cantidad, o null), y `cap` puede ser `available_funds`. `cost` no se enseña.
- El diálogo:
  - título `Open Long MNQ1! · Mar27`;
  - `Margin $9,600.00` y `Notional $50,000.00`;
  - `Risk $500.00 (1%) · 40.00 pts = $80.00/contract`;
  - `Loss at stop $80.00 + about $1.22 in commissions`: la comisión de un contrato, por la cantidad, por dos órdenes. Sin comisión conocida, solo la pérdida. Es informativa: no cuenta en el Riesgo, ni en la cantidad, ni en el aviso de debajo. La barra de la Apertura pendiente la enseña igual;
  - en la misma línea, si supera el Riesgo fijado, el aviso con cuántas veces (`$8,000.00: 16× your Risk`), que no bloquea Confirm;
  - sin stop, Confirm desactivado con el motivo del backend.
- El recálculo en vivo (`openOrder.ts`) usa el tick y el multiplicador de la vista previa, no constantes.
- Las etiquetas de las líneas de un futuro llevan puntos en lugar de porcentaje: `SL 24,960.00 · −40.00 pts · −$80`. Con los decimales del tick.
- La cotización del diálogo viene del vencimiento frontal.

### En el gráfico

- El gráfico de un continuo dibuja la entrada, las órdenes y el Bracket pendiente de la tenencia **del vencimiento que sigue**, por su conId. Las Órdenes de protección, el arrastre y el cambio de cantidad actúan solo sobre ella.
- Las Marcas de ejecución de un continuo son las de cualquier vencimiento suyo: caen sobre las velas de cuando era el frontal, a precios que se negociaron (ADR 0031).
- Una acción y un futuro del mismo símbolo (ES) no comparten marcas, líneas ni tenencia. Hoy las marcas sí se mezclan (`marksOf` solo descarta opciones).
- La Apertura pendiente es la de la spec 67, con los ajustes de futuros. Si los Ajustes no dan stop, nace con uno a la distancia recordada, y ese no se puede quitar. Se descarta si el gráfico hace el Roll.
- **Distancias recordadas**: las de futuros se guardan aparte de las de acciones y opciones, con dos decimales de porcentaje. Las de partida son 0.15 % el stop y 0.30 % el take profit; las de acciones (5 % y 10 %) serían 1,250 puntos de NQ.

### Roll y vencimiento

- Cuando el frontal cambia y queda una tenencia del vencimiento anterior, la página avisa una vez: `You still hold 2 MNQ Dec26: it expires Fri, Dec 18`. También al abrir la app, si la tenencia ya no es del frontal.
- Su fila en la Cuenta lleva una marca (`Old month · expires Dec 18`) hasta que se cierra. Sus botones de Close, Close Half, BE Stop y BE Trail funcionan como siempre.
- Un clic en esa fila abre el continuo, que no dibuja nada de ella.
- La app nunca cierra ni pasa una tenencia de mes.

### Lo que no cambia

- El compañero, el replay, la grabación, el GEX, la liquidez y la extensión de TradingView siguen sin futuros.
- Las Aperturas de acciones y de opciones, en todo.

### Documentación

- `GLOSSARY.md` ya está al día. Al implementar: `docs/ARCHITECTURE.md` (`orders.py`, `closing.py`, `futures.py`, `account.py`, los modelos de la página), el resumen de trading de `CLAUDE.md` y su lista de tests, `.env.example` y la ayuda de atajos.

## Testing Decisions

- Un buen test comprueba lo que obtiene quien llama: las órdenes que llegan al IB falso, la respuesta de la vista previa, el motivo de un rechazo, o lo que devuelve un modelo puro. No prueba ayudantes internos ni componentes React.
- **Backend: los endpoints contra el `FakeIB`** (`tests/conftest.py`), que aprende a contestar a una orden *what-if* (con un margen, sin él, o sin contestar) y a dar `AvailableFunds`. Una *what-if* nunca cuenta como orden enviada.
  - Antecedentes: `test_risk_sizing.py`, `test_orders.py`, `test_api_futures.py`, `test_outside_rth.py`, `test_break_even_stop.py`, `test_protect.py`, `test_account.py`.
  - Aperturas: larga y corta al `FUT` frontal, con las patas en el tick de cada producto y `outsideRth` en todas menos las de mercado; ninguna a un `CONTFUT`.
  - Rechazos: futuro que no es de índice, opción sobre un futuro, sin stop (en blanco y con cantidad), mercado cerrado, tenencia contraria en otro mes, límite diario. Y lo que no se rechaza: NQ contra MNQ, la acción ES contra `ES1!`, añadir en el mismo sentido.
  - Tamaño: por Riesgo con el multiplicador, tope del Presupuesto y de los fondos disponibles, el tamaño sugerido (el micro, el nano o ninguno), cada caso de Margen desconocido, cantidad escrita sin tope.
  - Horario: a las 20:00 ET respeta `MKT` y deja el stop en `STP`; a las 17:30 rechaza la Apertura y acepta el Cierre con su aviso.
  - Tenencias: Close, Close Half, BE Stop, BE Trail, protección, Bracket y arrastre de un `FUT` en su tick, también uno que no es el frontal; tick desconocido → nada enviado.
  - Ajustes: las siete claves, sus rangos y que no heredan de `ORDER_*`.
- **Frontend: los modelos puros con vitest**: `openOrder`, `pendingOpen`, `pendingBracket`, `bracket`, `orderLines`, `protectiveOrders`, `fillMarks`, `account`, `futures`, `settings`. Casos: puntos y dólares con el multiplicador, tamaño en vivo con los dos topes, el aviso de `× your Risk`, la tenencia por conId entre dos meses, ES frente a `ES1!`, el aviso de Roll y las distancias recordadas de futuros.
- Las suites de acciones y opciones pasan sin tocarlas.
- **En PAPER, a mano**: tickets 01 y 08.

## Out of Scope

- Opciones sobre futuros (FOP) y su GEX.
- Futuros que no son de índice: energía, metales, bonos, divisas.
- Elegir otro vencimiento al abrir, o pasar una tenencia de mes con un botón.
- Un gráfico propio para un vencimiento que ya no es el frontal.
- Cerrar solo a una hora, antes de la pausa o antes de que suba el Margen de noche.
- Un tope duro para las cantidades escritas.
- Un límite de pérdida diaria propio de futuros.
- El compañero, el replay y los setups en futuros.
- Entradas en espera (límite o stop lejos del mercado).

## Further Notes

- El usuario solo tiene datos de CME en tiempo real. YM, MYM y NDOW (CBOT) se rechazan por falta de cotización hasta que se suscriba.
- El spread de un nano es mayor en proporción que el de su micro: el 21 de diciembre de 2026, a las 9:43 ET, NNQ 2.6 puntos y MNQ 0.5; NES 0.9 y MES 0.3. Un stop de pocos puntos lo nota.
- El Riesgo es aproximado: no cuenta el deslizamiento ni las comisiones, que el diálogo enseña aparte. En un nano pesan: abrir y cerrar un NNQ cuesta unos $1.44 con el spread, y un stop a 40 puntos pierde $8. Un stop no protege de un salto entre las 17:00 y las 18:00 ni en el fin de semana.
- El P&L del día es el de IB para toda la cuenta. IB decide cuándo empieza su día, que puede no ser las 18:00 ET.
