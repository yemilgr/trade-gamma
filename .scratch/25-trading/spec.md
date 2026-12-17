# 25 · Trading

Abrir y cerrar desde la app, replicando lo que ya hace trade-kit (`../trade-kit`: `src/ib_client.py`, `src/opt_utils.py`, `app.py`). Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Apertura larga / corta**, **Cierre**, **Cierre de la mitad**, **Presupuesto**, **Cantidad automática**, **Bracket**, **Límite de pérdida diaria**, **Selección de contrato**). ADR: [0006](../../docs/adr/0006-trading-from-the-app.md), que sustituye al 0003 en lo de "solo lee". Todo el texto de la UI en inglés (ADR 0001): Open Long, Open Short, Close, Close Half, Budget, Daily Loss Limit.

## Alcance

- Aperturas de acciones (largas y cortas) y de opciones (solo compras: call = larga, put = corta; nunca se venden opciones al descubierto), Cierre y Cierre de la mitad, Bracket con SL/TP opcionales, tipo de orden `MKT` / `LMT`.
- **Fuera**: señales de Telegram, vender opciones al descubierto, grabar órdenes o la cuenta en SQLite (0003 sigue ahí), historial de P&L, modificar órdenes a mano. Cancelar sí (pestaña Orders): cualquier orden viva de la cuenta, o un Bracket entero desde cualquiera de sus patas; las de otras aplicaciones (y las de TWS) solo las cancela IB al cliente maestro (`IB_CLIENT_ID=0`).

## Atajos

| Atajo | Acción |
| --- | --- |
| Ctrl+L | Open Long de acciones |
| Ctrl+S | Open Short de acciones |
| Ctrl+C | Comprar un call |
| Ctrl+P | Comprar un put |

- Siempre **Ctrl**, también en Mac, nunca ⌘ (por `event.ctrlKey`, `!metaKey`, `!altKey`, `!shiftKey`); `shortcut.ts` los define como el resto y entran en la ayuda de atajos.
- Solo con el foco **fuera** de un campo de texto, sin texto seleccionado y sin otro diálogo abierto (`dialogOpen`); en los demás casos siguen siendo copiar, imprimir, guardar y la barra de direcciones. Con efecto, `preventDefault`.
- Abren el diálogo de la Apertura sobre el ticker del **gráfico activo**. Ctrl+L / Ctrl+S sobre un índice (`INDICES`) se rechazan con su motivo; Ctrl+C / Ctrl+P valen para índices.
- Cerrar no tiene atajo.
- **Sin confirmación** (ADR 0011): Ctrl+Shift+L / S / C / P hacen lo mismo pero el diálogo envía la orden en cuanto el preview es válido (cantidad del Budget, contrato elegido por el backend); solo conserva Cancelar.

## Diálogo de Apertura

Sobre `components/DialogBackdrop.tsx`, con la insignia PAPER / LIVE de la cuenta. Antes de confirmar, el backend da una **vista previa** (sin enviar nada):

- **Acciones**: ticker, lado, precio de entrada (ask en larga, bid en corta, el último si faltan), cantidad (en blanco = Cantidad automática: `floor(Presupuesto / entrada)`) y coste, y el SL/TP que saldría.
- **Opciones**: el contrato elegido (vencimiento, strike, precio, delta), la cantidad que paga el Presupuesto y el coste total.
- Cantidad editable; Confirmar se desactiva mientras envía (sin doble envío); Escape o click fuera cancelan sin enviar nada. Los rechazos del backend salen en el diálogo, en inglés, con su motivo. IB acepta la orden: el diálogo se cierra y la orden se ve en **Orders** del cajón de Cuenta.
- Un rechazo posterior de IB (margen, etc.) sale como aviso fijo en la barra superior hasta descartarlo.

## Selección de contrato (opciones)

Ajuste `OPT_SELECTION`: `auto` (por defecto) o `manual`.

- **auto**: el backend elige con el ranking de trade-kit (`opt_utils.py`: filtros de volumen, spread, delta y presupuesto; puntuación por delta, gamma, volumen, spread e IV). El diálogo muestra la vista previa y se confirma sin elegir.
- **manual**: el diálogo lista los contratos de ese lado (call o put) de los **dos primeros vencimientos**, con selector de vencimiento y una tabla de strikes alrededor del spot (`OPT_NUM_STRIKES`, 20): strike, bid, ask, spread, delta, volumen y OI. Viene preseleccionado el contrato que habría elegido `auto`. Los que no pasan los filtros de calidad se marcan con su motivo (`low volume`, `wide spread`…) pero se pueden elegir.
- El Presupuesto y el Límite de pérdida diaria rigen en los dos modos: si ni un contrato cabe en el Presupuesto, se rechaza la Apertura.
- Los filtros `OPT_MIN_VOLUME`, `OPT_MIN_DELTA`, `OPT_TARGET_DELTA`, `OPT_NUM_STRIKES` y `OPT_ALLOW_0DTE` siguen solo en `.env`.

## Reglas (siempre en el backend)

- Una Apertura se rechaza si: el Límite de pérdida diaria está alcanzado, no se puede comprobar (net liquidation desconocido o ≤ 0) o no está configurado; ya hay una tenencia en sentido contrario del mismo valor (también con opciones: una call comprada o un put vendido apuestan a la subida, un put comprado o una call vendida a la bajada, igual que acciones largas o cortas; una Apertura se rechaza contra cualquier tenencia del mismo subyacente que apueste en contra); se pide por Presupuesto y no hay cash o no cabe ni una unidad; es de acciones sobre un índice.
- **Límite alcanzado** = la pérdida del día (el P&L diario que IB da a la cuenta, que incluye lo hecho desde otras aplicaciones) llega al `DAILY_LOSS_PERCENT` del net liquidation.
- **Presupuesto** = `ORDER_BUDGET_PERCENT` del cash, recalculado en cada Apertura; no hay bolsa para el día.
- Cierre y Cierre de la mitad nunca se rechazan por riesgo. Se rechazan solo mientras haya sobre la tenencia órdenes de otra aplicación que este cliente no puede gestionar (como `_refuse_if_outside_legs` de trade-kit).
- Rechazo = 4xx `{"error"}` con el motivo en inglés; IB caído o sin respuesta = 503.
- Un cliente envía una Apertura a la vez; el backend rechaza otra mientras una está en curso. Igual con el Cierre de una misma tenencia. El Cierre rechaza cantidades no enteras. Las patas SL / TP van en el tick del instrumento y se rechaza una que quede por debajo de un tick (p. ej. SL del 100 % en una larga).

## Bracket y órdenes

Como trade-kit: la Apertura más su stop loss y su take profit (porcentajes de la entrada, debajo en la larga y encima en la corta; cada uno opcional), con `transmit=False` hasta la última pata. Tipo `LMT` (acciones: ask en larga, bid en corta; opciones: punto medio) o `MKT`. Cierre: cancela antes el Bracket y aplana con `MKT`. Cierre de la mitad: redondea hacia arriba, reduce los Brackets (el más nuevo primero) y envía `MKT`; con una sola unidad es un Cierre.

## Conexión

Se quita `readonly=True`. Guardarraíl como trade-kit: con un puerto paper y uno live escuchando a la vez, no conecta y da error; si el modo del puerto no coincide con el id de la cuenta (`D…` = paper), desconecta con error. Hoy se conecta al primer puerto que escucha.

## Ajustes (sección **Trading** de Ajustes, spec 24)

| Campo (variable) | Rango | Nota |
| --- | --- | --- |
| Budget % (`ORDER_BUDGET_PERCENT`) | 0–100 (exclusive 0) | sin él no se abre por Presupuesto |
| Daily Loss Limit % (`DAILY_LOSS_PERCENT`) | 0–100 (exclusive 0) | sin él no se abre nada |
| Order type (`ORDER_TYPE`) | `MKT`, `LMT` | por defecto `LMT` |
| Stop loss % (`ORDER_SL_PERCENT`) | 0–100, opcional | |
| Take profit % (`ORDER_TP_PERCENT`) | 0–100, opcional | |
| Risk % (`ORDER_RISK_PERCENT`) | 0–100 (exclusive 0), opcional | solo acciones: dimensiona la cantidad en blanco por el stop ([spec 51](../51-riesgo-en-acciones/spec.md)) |
| Risk % (`OPT_RISK_PERCENT`) | 0–100 (exclusive 0), opcional | solo opciones, sin heredar el de acciones: dimensiona la cantidad en blanco por la pérdida por contrato ([spec 69](../69-riesgo-en-opciones/spec.md)) |
| Take profit (× stop distance) (`ORDER_TP_R`) | 0–100 (exclusive 0), opcional | solo acciones: con un stop, sustituye a Take profit % (spec 51) |
| Contract selection (`OPT_SELECTION`) | `auto`, `manual` | por defecto `auto` |

Mismo mecanismo de valor del entorno y anulación (ADR 0005). Las reglas las aplica siempre el backend: la página solo envía el conjunto, como con los demás. Los ajustes viven en el navegador: en uno nuevo, sin Límite de pérdida diaria, no se abre nada.

## Tickets

1. Conexión y guardarraíl.
2. Ajustes de Trading.
3. Apertura de acciones.
4. Apertura de opciones (auto).
5. Selección manual de contrato.
6. Cierre y Cierre de la mitad.
7. Avisos, ayuda de atajos y documentación.
