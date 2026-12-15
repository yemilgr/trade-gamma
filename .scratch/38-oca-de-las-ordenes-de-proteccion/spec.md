# 38 · Grupo OCA de las órdenes de protección

Arreglo de un fallo de los specs 35 y 37: IB rechaza con `10327 OCA group type revision is not allowed` el intento de meter en un grupo OCA una orden que ya está viva, así que con un stop suelto no se puede poner un take profit (ni al revés), y BE Stop / BE Trail fallan igual si hay un take profit sin grupo. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Orden de protección**, **Bracket**, **Tenencia**, **Stop de break-even**). ADR nuevo: 0017 (el 0011 ya existía), que enmienda el 0009 y el 0010 en "reagrupar el take profit". Todo el texto de la UI en inglés (ADR 0001).

## Qué falló

`Closer._regroup` (`closing.py`) reenvía la orden viva con su mismo `orderId` y `ocaGroup` / `ocaType=1` nuevos. IB no admite cambiar el grupo ni el tipo OCA de una orden viva, ni de "ninguno" a "uno" (`ocaType` 0 → 1 es la revisión que cita el 10327; el 10326 es la misma regla para el nombre del grupo). La suposición de que sí lo admite estaba en la lista de "a comprobar en PAPER" de los specs 35 y 37 y era falsa. `_regroup` hace rollback y no toca nada, así que no hay riesgo, pero la función no se puede usar: afecta a `_create_stop`, `_swap` (Stop, Take profit y Trail) y BE Trail, siempre que haya una orden compañera sin nuestro grupo.

El `FakeIB` solo simulaba el 10326 cuando la orden ya tenía otro grupo; por eso los tests no lo vieron.

## Regla nueva

**Un grupo OCA nunca se revisa.** Lo que se puede hacer: crear una orden **ya dentro** de un grupo, o cancelar y crear otra. Dos consecuencias:

1. **Nacen agrupadas.** Todo stop, take profit o trail suelto que crea la app (Stop / Take profit / Trail del gráfico, BE Stop, BE Trail) va en un `ocaGroup` propio `BE-<conId>-<ms>` con `ocaType` 1, **aunque esté solo**. La segunda orden de la tenencia entra en ese mismo grupo (`_group_for` ya reutiliza los grupos `BE-<conId>-…`) y no hay nada que modificar. Un grupo de una orden es inofensivo.
2. **Adoptar a la compañera sin grupo.** Si la compañera (el take profit para un stop o trail; los stops y trails para un take profit nuevo) **no** está en un grupo nuestro (un Bracket, una orden anterior a este spec, otra del mismo cliente con un grupo ajeno), se **sustituye**: se cancela, se espera a IB (`CANCEL_TIMEOUT_SECONDS`) y se reenvía una copia **nueva** (mismo tipo, cantidad, precio, `trailStopPrice`, `tif`, `outsideRth`; sin `parentId`) en el grupo, junto a la orden nueva. Nunca se reenvía una orden viva con otro grupo.

## Orden de operaciones

Las del BE Trail (ADR 0009) pasan a ser las de un solo ayudante, usado por `_create_stop`, `_swap` y `break_even_trail`:

1. Calcular el grupo: el nuestro que ya compartan todas las compañeras, o uno nuevo si no hay ninguna o alguna no lo tiene.
2. Cancelar a la vez lo que se sustituye: la orden `old` del mismo tipo (Stop ↔ Trail) y las compañeras sin nuestro grupo. Esperar a IB. Si no confirma: reponer las que sí se cancelaron como estaban y rechazar (`nothing else was sent`).
3. Enviar, de una en una y esperando a que IB acepte (`_send`): primero la protección contra pérdida (stop o trail), luego el take profit. Es el orden que acorta lo que queda sin stop.
4. Si una falla: cancelar las enviadas (pueden aceptarse tarde) y reponer las canceladas tal como eran (con su grupo anterior; una Bracket con padre ya ejecutado se repone sin `parentId`, como ya hace `_restore`). El rechazo de IB se muestra, y dice qué quedó: `the previous orders were put back` o `the holding has NO stop now`.
5. Mover una orden del mismo tipo (`_move_orders`) no cambia de grupo (la copia conserva `ocaGroup`) y **no** adopta a nadie: una tenencia con dos órdenes sueltas sin grupo (de antes de este spec) se queda como estaba hasta que se añada una orden de otro tipo.

Las patas de un Bracket cuyo padre aún espera (un Open sin ejecutar) no protegen todavía y no se tocan (`_active_legs`).

## Qué ve el usuario

- Sin cambios en atajos, barra de orden ni confirmación. El aviso de éxito dice lo que se ha reenviado cuando hay adopción: `Stop at 4.10; the take profit was resent in the same OCA group`.
- La vista previa (`GET /api/protect/{con_id}` y la de BE Trail) añade `resends`: la lista de órdenes que se van a sustituir (`["take profit"]`), vacía si no hay. El diálogo de confirmación (LIVE) las lista (`The take profit is resent`), porque hay una ventana breve sin esa orden (y, al añadir un take profit sobre un stop sin grupo, sin stop: el ADR 0009 ya aceptó esa ventana para BE Trail).
- Sigue sin rechazarse por riesgo.

## Fuera

Agrupar órdenes sueltas ya existentes sin que el usuario pida nada más; cancelar una orden de protección desde el gráfico (sigue en `TODO.md`); órdenes de otras aplicaciones (siguen rechazadas como en Close y BE).

## Suposiciones a comprobar en PAPER

Aceptado en PAPER (2026-12-15); lo que queda sin saber está en el [ticket 03](issues/03-docs-and-paper-check.md).

- que IB acepta una orden nueva en un `ocaGroup` donde ya hay otra viva, y en uno cuyas otras órdenes se cancelaron;
- que un `STP` y un `LMT` en el mismo grupo `ocaType` 1 se cancelan entre sí (la del spec 37, aún abierta);
- que las patas de un Bracket (sin `ocaGroup` desde la app) ya se excluyen entre sí por IB, o no: de ello depende si basta con adoptar solo la compañera;
- que cancelar una pata de Bracket con el padre ya ejecutado y enviar una copia sin `parentId` se acepta (BE Trail ya lo supone).

## Tickets

1. Backend: órdenes que nacen agrupadas y adopción de la compañera, para Stop / Take profit / Trail y BE Stop / BE Trail; `FakeIB` rechaza toda revisión de grupo.
2. Vista previa, aviso y diálogo: qué se reenvía.
3. Documentación (ADR 0017, 0009, 0010, `ARCHITECTURE.md`, `TODO.md`) y comprobación en PAPER.
