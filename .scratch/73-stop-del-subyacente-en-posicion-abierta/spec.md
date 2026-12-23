# 73 · Stop del subyacente en una posición de opciones ya abierta

Status: implemented; the PAPER check is pending ([ticket 01](issues/01-place-it-from-the-underlyings-chart.md))

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Stop del subyacente**, **Orden de protección**). ADR nuevo: [0033](../../docs/adr/0033-an-underlying-stop-can-be-put-on-an-open-holding.md). Parte del [spec 69](../69-riesgo-en-opciones/spec.md) (ADR 0028) y del [spec 37](../37-ordenes-de-proteccion/spec.md) (ADR 0010).

## Problema

El Stop del subyacente solo se podía definir en el diálogo de Buy Call / Buy Put. Con la opción ya comprada, la app solo ponía stops sobre la prima, aunque la salida se decide en el gráfico del subyacente.

## Solución

En el gráfico del subyacente, ⌥S y un clic ponen el stop de la opción a ese precio. Decisiones acordadas con el usuario (2026-12-23):

1. Se reutiliza ⌥S. En el gráfico del contrato sigue siendo un stop sobre la prima.
2. Con varias tenencias en el ticker (acciones y opciones compradas), una lista pregunta para cuál es. Con una sola, no.
3. Sustituye el stop, el trailing y el take profit que tenga la opción, y lo dice antes del clic. Si IB rechaza el nuevo, se restaura lo que había.
4. Si solo tiene Stops del subyacente, los mueve con su cantidad y avisa de lo que queda sin cubrir.
5. Uno nuevo cubre toda la tenencia. PAPER envía con el clic; LIVE pregunta.
6. El lado se valida contra el precio actual del subyacente, no contra el de la entrada.
7. Se puede poner fuera del horario regular, con un aviso de cuándo actúa.
8. La barra muestra precio, cantidad y contrato, y lo que sustituye.

## Fuera de alcance

La pérdida estimada en la barra, el take profit y el trailing en el subyacente, las opciones vendidas y un botón en la lista de tenencias.
