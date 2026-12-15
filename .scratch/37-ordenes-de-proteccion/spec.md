# 37 · Órdenes de protección desde el gráfico

Con una tenencia abierta, poner un stop, un take profit limit o un trailing stop con un clic en el gráfico, como hace IB. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Orden de protección**, **Barra de orden**, **Línea de orden**, **Bracket**, **Tenencia**, **Stop de break-even**). ADR: [0010](../../docs/adr/0010-protective-orders-from-the-chart.md), que enmienda el 0009; también cuentan 0006 (opciones nunca cortas, sin rechazo por riesgo en lo que reduce) y 0007 (PAPER envía, LIVE confirma). Todo el texto de la UI en inglés (ADR 0001): **Stop**, **Take profit**, **Trail**.

## Alcance

- Tres atajos, uno por tipo: **Alt+S** Stop, **Alt+P** Take profit limit, **Alt+Shift+S** Trail. Se leen con `event.code` (en Mac Alt+letra escribe otro carácter). Solo con el foco fuera de campos de texto y de diálogos; las letras sueltas y los dígitos ya son del lanzador de tickers y del intervalo.
- Acciones largas y cortas, y opciones (solo largas).
- Siempre la **tenencia entera**.
- **Fuera**: cantidad parcial, cancelar una orden de protección desde el gráfico (una × en la pastilla; va a `TODO.md`), trail por porcentaje, otros tipos de orden, grabar nada en SQLite.

## Dónde

Los mismos sitios que dibujan líneas de orden (`linesDrawn`): el gráfico de contrato de una opción y el gráfico de un ticker en su última sesión (acciones). En cualquier otro gráfico, o en una sesión pasada, el atajo avisa y no arma. Sin tenencia que proteger, también.

## Gesto

1. El atajo **arma** un modo de un solo uso. Pulsar el mismo atajo o Escape lo cancela.
2. Mientras está armado, la **barra de orden** (línea horizontal con pastilla `STOP 4.10`, `TP 4.60`, `TRAIL 4.10 · 0.40`) sigue al cursor, ajustada al tick (`snapToTick`: 0.01, o 0.05 desde 3 $ en opciones de índice).
3. La barra se pone **roja** si el precio queda del lado equivocado del mercado, y el clic no hace nada.
4. Un clic en un precio válido envía y desarma. PAPER envía directo; LIVE abre el diálogo de confirmación del ADR 0007 (`DialogBackdrop`, insignia, qué se hará, segundo paso `Yes, … on LIVE`).

## Reglas

- **Lado, contra el mercado** (último precio): en una larga, el stop va por debajo y el take profit por encima; en una corta, al revés. Un stop por encima del precio medio pero por debajo del mercado es válido (fija beneficio). El backend repite la comprobación, porque el mercado se mueve entre el clic y la orden.
- **Nunca por riesgo**: ni el Límite de pérdida diaria ni el Presupuesto las bloquean. Se rechazan por IB caído, por una acción en curso sobre la tenencia, por una tenencia que cambió desde el clic, por órdenes de otras aplicaciones que esta conexión no puede gestionar sobre la tenencia (como Close y BE) y por el lado.
- **Una de cada tipo**: si la tenencia ya tiene stops (patas de un Bracket o un `STP` suelto), Stop los **mueve** al precio clicado reenviándolos (`_move_stops`, como el ADR 0007); si no, crea un `STP` GTC por la tenencia entera, sin `outsideRth`. Take profit hace lo mismo con los `LMT`. Mover un stop hacia el lado de la pérdida está permitido.
- **Stop y Trail se excluyen**: Trail sustituye a los stops, y Stop sustituye a un `TRAIL`. Orden de operaciones, el de BE Trail (ADR 0009): reagrupar el take profit en un `ocaGroup` nuevo, cancelar el stop y esperar a IB (`CANCEL_TIMEOUT_SECONDS`), enviar la orden nueva en ese grupo, y si falla reponer lo anterior en los grupos que tenía y mostrar un Rechazo de IB.
- **OCA**: un stop o trail suelto y un take profit suelto van siempre en el mismo `ocaGroup`, `ocaType` 1 (si no, ambos podrían ejecutarse y dejar una opción corta). Las patas de un Bracket se enlazan por `parentId` y no se tocan.
- **Trail**: el clic fija el precio de arranque del stop (`trailStopPrice`); `auxPrice` = `último − precio clicado`, fijo en dólares, al tick. Se rechaza si la distancia es menor que un tick.
- **Parámetros**: GTC, disparo por defecto de IB, sin `outsideRth`; `STP` y `LMT` al tick.
- Si varios stops se mueven y uno es rechazado, los ya movidos vuelven a su precio (como BE Stop).

## Suposiciones a comprobar en PAPER

Aceptado en PAPER (2026-12-15).

Como los códigos de error del ADR 0006, hasta comprobarlo con TWS:

- que IB acepta un `TRAIL` con `auxPrice` sobre opciones;
- que un `STP` suelto y un `LMT` suelto con el mismo `ocaGroup` se cancelan entre sí;
- que sustituir un stop por un trail (y al revés) no deja dos órdenes vivas;
- que el método de disparo por defecto de IB en opciones se comporta como se espera.

## Tickets

1. Backend: stop, take profit y trail (crear, mover, sustituir).
2. Modelo y barra de orden en el gráfico.
3. Atajos, confirmación y avisos.
4. Documentación y comprobación en PAPER.
