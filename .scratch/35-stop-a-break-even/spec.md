# 35 · Stop a break-even y trailing de break-even

Proteger una tenencia entera en su precio medio con un clic, o cambiar su stop por un trailing stop que arranca ahí. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Stop de break-even**, **Trailing de break-even**, **Bracket**, **Cierre**). ADR: [0009](../../docs/adr/0009-break-even-stop-and-trail.md), que enmienda el 0007 (que no cambiaba el tipo de una orden); también cuentan 0006 (opciones nunca cortas) y 0007 (PAPER envía, LIVE confirma). Todo el texto de la UI en inglés (ADR 0001): **BE Stop**, **BE Trail**.

## Alcance

- Dos acciones por tenencia, en las filas de Holdings del cajón de Cuenta, junto a Close y Close Half. Sin atajo.
- Acciones largas y cortas, y opciones (solo largas).
- **Fuera**: botones en el gráfico de contrato, colchón o distancia configurables, cambiar un `TRAIL` ya puesto, trailing por porcentaje o por ATR, comisiones en el break-even, grabar nada en SQLite.

## Precio y elegibilidad

- **Break-even** = `avg_price` de la tenencia (`averageCost / multiplier`), sin comisiones, redondeado al tick del instrumento hacia el lado del beneficio (arriba en una larga, abajo en una corta).
- Se exige que el último precio esté al menos **un tick** del lado del beneficio del break-even. Si no, el botón sale deshabilitado con el tooltip `Not in profit yet` y el backend lo rechaza igual (el mercado se mueve entre el clic y la orden).
- Ninguna de las dos acciones se rechaza por riesgo: ni el Límite de pérdida diaria ni el Presupuesto las bloquean. Se rechazan solo mientras haya órdenes de otras aplicaciones que este cliente no puede gestionar sobre la tenencia (como Close), o mientras la tenencia ya tenga un `TRAIL` de esta conexión (`Already trailing`; también deshabilita los dos botones). Una tenencia que cambió desde que se abrió el diálogo se rechaza.
- Una misma tenencia no admite dos de estas acciones a la vez (como el Cierre).

## BE Stop

- Con patas de stop del Bracket de esta conexión: se **modifican** al break-even (reenviando la orden con el nuevo precio, como el arrastre del ADR 0007). El take profit no se toca.
- Sin patas de stop: se **crea** un `STP` GTC por la cantidad entera de la tenencia, del lado de la pérdida (debajo en la larga, encima en la corta), sin `outsideRth`.
- Si las patas de stop suman menos que la tenencia (varias Aperturas del mismo contrato), la cantidad sin cubrir queda sin proteger y el aviso lo dice; no se completa sola.

## BE Trail

Orden de operaciones, para que nunca haya a la vez dos órdenes de cierre por la tenencia entera sin un OCA que las ate (una opción nunca queda corta):

1. Reenviar el take profit del Bracket (si lo hay) con un `ocaGroup` nuevo, el mismo que llevará el `TRAIL`. Si IB lo rechaza, no se ha tocado nada: se rechaza todo con el motivo.
2. Cancelar las patas de stop y esperar la confirmación de IB (`CANCEL_TIMEOUT_SECONDS`, como Close).
3. Enviar el `TRAIL` GTC, sin `outsideRth`, por la cantidad entera, con el mismo `ocaGroup` y con distancia `último − BE` (al tick), de modo que su stop arranque en el break-even y luego solo avance a favor.
4. Si el `TRAIL` falla, reponer un `STP` en el precio de la pata cancelada y mostrar el fallo como Rechazo de IB en la barra superior.

Sin take profit, el `TRAIL` va solo (sin `ocaGroup`). Sin patas de stop previas, los pasos 1 y 2 se saltan y el `TRAIL` cubre la tenencia entera. Se rechaza si el colchón (`último − BE`) es menor que un tick.

## Suposiciones a comprobar en PAPER

Aceptado en PAPER (2026-12-15), salvo el cambio de `ocaGroup`, que IB rechaza (spec 38, ADR 0017).

Como los códigos de error del ADR 0006, hasta comprobarlo con TWS: que IB acepta cambiar el `ocaGroup` de una orden viva, que acepta un `TRAIL` con `auxPrice` sobre opciones, y que sus avisos no son un rechazo. Si el cambio de `ocaGroup` falla, el paso 1 rechaza antes de tocar nada.

## Confirmación

Mismo diálogo que Close (`DialogBackdrop`): insignia PAPER / LIVE, el break-even, la cantidad, qué se hará (`Move stop to 12.34` / `Create stop at 12.34` / `Trail from 12.34, 0.40 behind`) y, en BE Trail, que el take profit se mantiene. PAPER envía al confirmar; LIVE pide además el paso de confirmación del ADR 0007. Confirmar se desactiva mientras envía; Escape o clic fuera cancelan sin enviar nada.

## Tickets

1. BE Stop en el backend.
2. BE Trail en el backend.
3. Botones y diálogo en el cajón de Cuenta.
4. Documentación y comprobación en PAPER.
