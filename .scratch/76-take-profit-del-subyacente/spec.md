# 76 · Take profit del subyacente en una posición de opciones ya abierta

Status: implemented; pending the PAPER check (below)

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Objetivo del subyacente**, **Stop del subyacente**). ADR nuevo: [0037](../../docs/adr/0037-an-underlying-target-can-be-put-on-an-open-holding.md). Parte del [spec 73](../73-stop-del-subyacente-en-posicion-abierta/spec.md) y del [spec 75](../75-entrar-desde-un-dibujo/spec.md).

## Problema

En el gráfico de un ticker, ⌥S pone el stop de una opción al precio del subyacente, pero ⌥P solo miraba las acciones: con solo opciones, decía que no había posición.

## Solución

Decisiones acordadas con el usuario (2026-12-29):

1. ⌥P en el gráfico del ticker pone el take profit de la opción a un precio del subyacente. Con varias tenencias (acciones y opciones compradas), la misma lista que ⌥S.
2. Stop y take profit del subyacente son siempre una sola orden de venta a mercado con dos condiciones unidas con «o», en cualquier orden en que se pongan. Sin stop, la orden lleva solo la del take profit.
3. Sustituye un take profit sobre la prima. Si la opción tiene un stop o un trailing sobre la prima, se rechaza: hay que poner antes el stop del subyacente (⌥S). Poner un take profit nunca quita la protección.
4. IB no acepta añadir una condición a una orden activa (visto en PAPER el 2026-12-29: cambia la referencia e ignora la condición, sin error). Decisión del usuario: cancelar y reenviar con las dos, aunque haya un instante sin stop; si IB rechaza la nueva, se restaura la anterior. Quitar el take profit también cancela y reenvía.
5. El nivel va al lado del beneficio del precio actual del subyacente. Repetir ⌥P lo mueve. Su línea `TP` se arrastra y se cancela sola.
6. Con varios Stops del subyacente, se añade a cada uno, y se avisa de lo que queda sin cubrir.
7. BE Stop, BE Trail y las órdenes puestas en el gráfico del contrato lo quitan y lo avisan.

## Comprobar en PAPER

- Añadir el take profit a un stop, y el stop a un take profit solo: queda una orden con las dos condiciones.
- Una orden con solo la condición de take profit se dispara al nivel.
- La cruz de la línea `TP` deja una orden solo con el stop.
