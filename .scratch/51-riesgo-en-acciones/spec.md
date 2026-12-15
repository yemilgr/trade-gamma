# 51 · Riesgo en las Aperturas de acciones

Status: implemented; the PAPER check (ticket 04) is pending

Replica en trade-gamma el spec 05 de trade-kit (`../trade-kit/.scratch/05-risk-sizing-stocks/spec.md`), con lo que aquí ya hay: vista previa en vivo y Ajustes. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Riesgo**, **Cantidad por riesgo**, **Cantidad automática**, **Presupuesto**, **Apertura larga / corta**, **Bracket**, **Límite de pérdida diaria**). ADR: [0006](../../docs/adr/0006-trading-from-the-app.md) (reglas en el backend), [0011](../../docs/adr/0011-open-without-confirmation.md) (Ctrl+Shift), [0005](../../docs/adr/0005-settings-in-the-browser.md) (valor del entorno y anulación). Sin ADR nuevo: se desactiva dejando el ajuste vacío. Todo el texto de la UI en inglés (ADR 0001).

## Problem Statement

Una Apertura de acciones con la cantidad en blanco se dimensiona con el Presupuesto (`ORDER_BUDGET_PERCENT` del cash): cada Apertura pone el mismo dinero, esté el stop cerca o lejos. Lo que el usuario pierde si salta el stop cambia mucho de una operación a otra. Con un Presupuesto de $5,000:

- Una acción comprada a $200 con el stop a $198 pierde $50.
- Una acción comprada a $300 con el stop a $285 pierde $250.

Además el stop loss está siempre a `ORDER_SL_PERCENT` de la entrada: el usuario no lo puede poner en un nivel del gráfico (bajo un soporte, bajo el mínimo de la vela).

## Solution

El diálogo de Apertura de acciones (Ctrl+L / Ctrl+S) tiene un campo **Stop price**. Con un **Riesgo** fijado (`Risk %` en Ajustes, Trading) y la cantidad en blanco, la app dimensiona la Apertura para que, si salta ese stop, se pierda un porcentaje fijo del net liquidation:

```
riesgo $  = net liquidation × Risk % / 100
cantidad  = floor(riesgo $ / |entrada − stop|)
```

y la limita por lo que paga el Presupuesto (si está fijado) y por el poder de compra (si IB lo da), el más estricto de los dos. El stop escrito es también el stop loss del Bracket. Con `Take profit (× stop distance)` fijado, el take profit queda a ese múltiplo de la distancia al stop: `entrada ± N × |entrada − stop|`.

Con 100,000 de net liquidation, Riesgo del 1 % y Presupuesto del 10 % (cash 100,000):

| Apertura | Entrada | Stop | Distancia | Por Riesgo | Tope del Presupuesto | Cantidad | Pérdida en el stop |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Larga AAPL | 200.00 | 198.00 | 2.00 | 500 | 50 | **50** (limitada) | 100 |
| Larga TSLA | 300.00 | 285.00 | 15.00 | 66 | 33 | **33** (limitada) | 495 |
| Larga XYZ | 20.00 | 18.00 | 2.00 | 500 | 500 | **500** | 1,000 |

El Presupuesto es el techo del valor de la posición; el Riesgo, el de la pérdida. El usuario ajusta los dos porcentajes para que normalmente decida el Riesgo.

La vista previa del diálogo enseña, antes de confirmar y al ritmo de la cotización en vivo, la cantidad, el coste, el stop y el take profit, el Riesgo en dólares y la **pérdida en el stop**.

## User Stories

1. As a trader, I want a **Stop price** field in the Open Long / Open Short dialog, so that I can put the stop loss at a chart level instead of a fixed percentage.
2. As a trader, I want the stop price I type to be the Bracket's stop loss, overriding `Stop loss %`, whether I typed a quantity or not.
3. As a trader, I want a blank Stop price to behave as today (`Stop loss %`, or no stop when that's unset).
4. As a trader, I want the preview to refresh a moment after I type in the Stop price field, as it does for the quantity, so that I see what would be sent before confirming.
5. As a trader with a Risk set, I want a blank quantity sized so that hitting the stop loses that percentage of net liquidation, so that every trade risks the same.
6. As a trader with a Risk set and a blank Stop price, I want the `Stop loss %` stop used to size the Open, so that Risk sizing still applies without typing a stop.
7. As a trader with a Risk set, no Stop price and no `Stop loss %`, I want a blank-quantity Open refused with a reason that says it needs a stop and names both ways to give one, so that nothing goes out unprotected and unsized.
8. As a trader using Ctrl+Shift+L / Ctrl+Shift+S, I want the same rules as a blank Stop price (the `Stop loss %` stop sizes it, or the Open is refused), so that the instant Open never goes out unsized.
9. As a trader with a Budget set too, I want the Budget to cap the Risk Quantity, so that a tight stop never builds an oversized position.
10. As a trader, I want the Risk Quantity capped by the buying power IB reports, so that a mistyped stop (99.99 for 100) can't send a huge order when no Budget is set.
11. As a trader, I want the preview to say which cap applied (`capped by Budget` / `capped by buying power`), so that I know why the quantity is smaller than the Risk would give.
12. As a trader, I want a quantity I type to be used as it is (no Risk sizing, no cap), as today.
13. As a trader, I want an Open refused when the stop is on the wrong side of the entry (at or above it for a long, at or below it for a short), so that a typo can't place a stop that fires at once or protects nothing.
14. As a trader, I want a stop ≤ 0, or one that isn't a number, refused like a bad quantity.
15. As a trader, I want the stop rounded to the instrument's tick, like the other legs, so that IB doesn't turn it down and the sizing uses the price placed.
16. As a trader, I want a Risk-sized Open refused while net liquidation is unknown or ≤ 0, so that a missing account value never sizes a trade.
17. As a trader, I want a Risk-sized Open refused when the Risk can't pay for one share at the stop distance, with a reason that names the Risk and the distance.
18. As a trader, I want a Risk-sized Open refused when a cap leaves zero shares, with the Budget's existing "can't afford one share" reason (or its buying-power twin).
19. As a trader, I want the preview to show `Risk $1,000.00 (1%) · $2.00/share`, or `Risk Off` when it isn't set, so that I know which sizing applies before confirming.
20. As a trader, I want the quantity field's placeholder to read `auto (risk)` while a Risk is set, and as today otherwise.
21. As a trader, I want the preview to show `Loss at stop $990.00` whenever the Open has a stop, also with a typed quantity, so that I see what's at stake.
22. As a trader, I want the quantity, the cost and the loss at the stop recalculated from the live quote, like the legs already are, so that what I see matches what the backend will place.
23. As a trader, I want the backend to size the Open again when it's placed, so that a stale preview never decides the quantity.
24. As a trader, I want the backend log (and the logs panel) to show the Risk in dollars, the distance per share, the resulting quantity and the cap that applied, so that I can check the math afterwards.
25. As a trader, I want a `Risk %` field in Settings, Trading (0–100, 0 excluded, decimals allowed, empty = off), with its environment value and override like the other fields.
26. As a trader, I want a `Take profit (× stop distance)` field in Settings, Trading (> 0 and up to 100, decimals allowed, empty = off), with its environment value and override.
27. As a trader with `Take profit (× stop distance)` set and a stop (typed or from `Stop loss %`), I want the take profit at entry ± that many stop distances, overriding `Take profit %`, so that my target is a multiple of my risk.
28. As a trader with `Take profit (× stop distance)` set and no stop at all, I want the take profit to fall back to `Take profit %`.
29. As a trader, I want an Open refused when the multiple-of-distance target lands at or below zero (a short whose stop is far away), so that no nonsense leg is sent.
30. As a trader with no Risk set, I want stock Opens sized from the Budget exactly as today.
31. As a trader, I want option Opens (Ctrl+C / Ctrl+P and their Ctrl+Shift twins) unchanged.
32. As a trader, I want the Daily Loss Limit, the opposite-holding check and the one-Open-at-a-time rule applied as today, before any sizing.
33. As a trader, I want `GLOSSARY.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `.env.example` and spec 25's settings table to describe the Risk, the stop price and the new settings.

## Implementation Decisions

- **Ajustes.** Dos campos nuevos en la sección Trading, con valor del entorno y anulación (ADR 0005), validados por el mismo esquema de ajustes que el resto:
  - `Risk %` → `ORDER_RISK_PERCENT`: porcentaje, 0–100 con el 0 excluido, decimales; vacío = apagado.
  - `Take profit (× stop distance)` → `ORDER_TP_R`: número > 0 y ≤ 100, decimales; vacío = apagado. La variable conserva el nombre de trade-kit para compartir `.env`; en la UI y el glosario no se habla de "R".
  - Ni uno ni otro afectan a las opciones (`options_config` no los hereda).
- **Petición de Apertura.** Gana un campo opcional `stop_price` (finito). Solo vale para acciones; en una Apertura de opciones se ignora o se rechaza (rechazo, para no dar a entender que se usó). La vista previa y el envío lo aceptan igual.
- **Orden de las reglas** en el plan de una Apertura de acciones: índice → Límite de pérdida diaria → tenencia contraria → cantidad > 0 → stop > 0 → (Riesgo encendido y cantidad en blanco: net liquidation > 0; Presupuesto fijado: cash conocido) → precio de entrada → stop resuelto y su lado → dimensionado → take profit.
  - **Stop resuelto**: `stop_price` en el tick del instrumento (como las patas), si no el de `Stop loss %` desde la entrada (como hoy), si no ninguno. Uno en el lado equivocado (larga ≥ entrada, corta ≤ entrada) se rechaza: `AAPL: stop $200.00 must be below the entry $200.00 for a long`. El redondeo va antes del lado, así que uno que redondea sobre la entrada también se rechaza.
  - **Dimensionado**, solo con la cantidad en blanco:
    - Riesgo encendido: hace falta un stop (si no, `A Risk-sized Open needs a stop: type a Stop price or set Stop loss % in Settings, Trading`). `floor(riesgo $ / distancia)`, con la distancia redondeada para evitar ruido de coma flotante; luego el mínimo con `floor(Presupuesto / entrada)` si el Presupuesto está fijado y con `floor(poder de compra / entrada)` si IB lo da (desconocido = sin ese tope). Por Riesgo 0 → rechazo que nombra el Riesgo y la distancia; tope 0 → el rechazo de "can't afford one share" del Presupuesto o su gemelo del poder de compra.
    - Riesgo apagado: el Presupuesto exactamente como hoy (con el Presupuesto sin fijar se sigue pidiendo una cantidad).
  - **Riesgo $** = net liquidation × `Risk %` / 100, redondeado a centavos, con el mismo mensaje de cuenta que ya usan el Límite de pérdida diaria y el Presupuesto. Nunca hay Riesgo sin net liquidation > 0.
  - **Take profit**: con `ORDER_TP_R` y un stop, `entrada ± N × distancia` en el tick, que sustituye al de `Take profit %`; sin stop, el de `Take profit %` (o ninguno). Uno ≤ 0 (o bajo un tick) se rechaza.
  - **Entrada** = el precio de hoy (ask en larga, bid en corta, el último si faltan). Con `MKT` la ejecución puede diferir: la pérdida real en el stop es aproximada. No cuenta deslizamiento ni comisiones.
- **Plan y vista previa.** El plan lleva el stop y el take profit resueltos y lo que el diálogo necesita para recalcular con la entrada en vivo. La respuesta de la vista previa añade:
  - `stop_price`: el stop escrito (en el tick), o null si viene de `Stop loss %` o no hay, para que la página sepa si el stop es fijo o se mueve con la entrada.
  - `take_profit_multiple`: el `ORDER_TP_R` aplicado, o null.
  - `risk`: `{dollars, percent}` cuando el Riesgo está encendido y hay net liquidation; `{dollars: null, percent}` sin net liquidation (el diálogo dice `N/A`); null apagado. Una cantidad escrita no lo oculta, solo no lo usa.
  - `sized_by`: `"risk"`, `"budget"` o `"typed"`; `cap`: `{by: "budget" | "buying_power", dollars}` cuando un tope recortó la Cantidad por riesgo, y los dólares de los dos topes para que la página repita el cálculo; `loss_at_stop`: cantidad × distancia, o null sin stop.
- **Diálogo (frontend).** Campo **Stop price** bajo Quantity (placeholder `optional`), solo en Open Long / Open Short. Se interpreta como la cantidad: vacío = sin stop, no numérico o ≤ 0 = inválido (marca el campo, sin vista previa, Confirm desactivado). Cambiarlo pide la vista previa tras el mismo retardo que la cantidad; una respuesta tardía de otro stop no se muestra. Con Riesgo, el placeholder de la cantidad es `auto (risk)`. Líneas nuevas: `Risk $1,000.00 (1%) · $2.00/share` (o `Risk N/A (1%, no net liquidation)` / `Risk Off`), `Loss at stop $990.00`, y la nota `capped by Budget` / `capped by buying power`. El stop loss se describe sin porcentaje cuando es el escrito y el take profit como `$204.00 · 2× stop distance` cuando sale del múltiplo.
- **Recalcular en vivo.** Igual que hoy las patas, la página recalcula con el precio en vivo: el stop de `Stop loss %` y el take profit; con cantidad en blanco y Riesgo, la Cantidad por riesgo y su tope; el coste y la pérdida en el stop. Un stop escrito no se mueve. Si con la entrada en vivo el stop queda del lado equivocado, el diálogo lo dice y desactiva Confirm, como el backend. El modelo vive en el módulo puro de la Apertura (`openOrder.ts`), no en el componente.
- **Ctrl+Shift+L / S** (ADR 0011) envían con el stop vacío; el diálogo no cambia su flujo: con Riesgo, el `Stop loss %` dimensiona, o el rechazo queda en pantalla como cualquier otro.
- **Log.** Una Apertura dimensionada por Riesgo escribe una línea INFO antes de las del Bracket: `Risk $1,000.00 (1%) / $2.00 per share = 500 sh` más `; capped by Budget $5,000.00 to 25 sh` o `; capped by buying power $50,000.00 to 250 sh`.
- **Documentación.** `GLOSSARY.md` ya tiene **Riesgo**, **Cantidad por riesgo** y la nueva **Cantidad automática**. `CLAUDE.md`: el resumen de trading menciona el Riesgo. `docs/ARCHITECTURE.md`: las entradas de `orders.py`, los ajustes y el diálogo de Apertura. `.env.example`: las dos variables, comentadas. Spec 25: las dos filas en la tabla de Ajustes.

## Testing Decisions

- Un buen test comprueba lo que el usuario obtiene: las órdenes que llegan al IB falso (cantidad, precio del stop, precio del take profit), la respuesta de la vista previa, el motivo de un rechazo y la línea del log. No prueba ayudantes internos.
- **Seam 1: los endpoints de Apertura (vista previa y envío) contra el `FakeIB`** (como `backend/tests/test_orders.py`). Archivo nuevo `test_risk_sizing.py`:
  - El stop escrito es la pata de stop con cantidad escrita y en blanco, sustituye a `Stop loss %` y va en el tick.
  - Stop en el lado equivocado (larga y corta), y uno que redondea sobre la entrada → nada enviado, rechazo. Stop ≤ 0 → rechazo.
  - Riesgo encendido: `floor(riesgo / distancia)` en larga y corta; sin Stop price lo dimensiona el de `Stop loss %`; sin stop alguno → rechazo.
  - Tope del Presupuesto y del poder de compra (el más estricto gana, `cap` en la vista previa, línea del log); Presupuesto sin fijar → sin ese tope; poder de compra desconocido → sin ese tope; Presupuesto fijado con cash desconocido → rechazo.
  - Net liquidation desconocido o ≤ 0 con Riesgo → rechazo. Riesgo apagado → Presupuesto como hoy (los tests de `test_orders.py` siguen verdes sin tocarlos).
  - Riesgo menor que la distancia de una acción → rechazo con el Riesgo y la distancia.
  - Cantidad escrita con Riesgo → tal cual, sin tope; `risk` y `loss_at_stop` en la vista previa.
  - Take profit por múltiplo en larga y corta, desde stop escrito y desde `Stop loss %`; sin stop → `Take profit %`; objetivo ≤ 0 → rechazo.
  - Opciones: sin cambios (`test_orders_options.py` verde); `stop_price` en una Apertura de opciones → rechazo.
- **Seam 2: los ajustes** (como `test_config.py` y `test_settings.py`): lectura de las dos variables con decimales, rangos, vacío o fuera de rango = apagado o rechazado como los demás campos.
- **Seam 3: el modelo del diálogo en `openOrder.ts`** (como `openOrder.test.ts`): lectura del Stop price (vacío, inválido, válido), recálculo en vivo de la Cantidad por riesgo con su tope, del coste y de la pérdida en el stop, el stop escrito que no se mueve, el take profit por múltiplo, las líneas `Risk …` / `Risk N/A …` / `Risk Off` / `capped by …`, el placeholder `auto (risk)` y Confirm desactivado con el stop del lado equivocado.
- Sin tests de componente del diálogo, como hoy.

## Out of Scope

- **Opciones.** Ctrl+C / Ctrl+P siguen con el Presupuesto. Su Riesgo vendrá de un stop sobre el **subyacente** (una `PriceCondition` sobre otro `conId`), en su propio spec.
- Elegir el stop con un clic en el gráfico (como la Barra de orden del spec 37) o tomarlo de una **Posición** dibujada (entrada, stop y objetivo): specs posteriores, sobre este.
- Limitar el Riesgo por lo que queda hasta el Límite de pérdida diaria.
- Stops automáticos (ATR u otros).
- Dimensionar por Riesgo al añadir a una tenencia, en Close / Close Half, o en las Órdenes de protección y el Bracket sobre una tenencia.
- Contar deslizamiento o comisiones en el Riesgo.
- Guardar el Riesgo de cada operación (0003 sigue: no se graban órdenes).

## Further Notes

- Con un stop por porcentaje (`Stop loss %`, sin Stop price) el Riesgo da un valor de posición fijo (`riesgo / SL %`), igual que el Presupuesto: el Riesgo compensa cuando el stop es un nivel del gráfico que cambia de una operación a otra.
- Tickets previstos, como los de trade-kit: (1) Stop price en el diálogo y pata de stop, (2) Cantidad por riesgo, con su línea en el diálogo y los ajustes, (3) take profit por múltiplo de la distancia al stop. El 2 y el 3 dependen del 1 y no entre sí.
