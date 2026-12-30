# 79 · La Apertura de opciones, en el gráfico

Status: implemented; pending the PAPER check (below)

Buy Call / Buy Put se pueden ajustar y enviar desde el gráfico del subyacente, como las acciones (spec 67) y los futuros (spec 72), con el stop y el take profit a precios del subyacente. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Apertura pendiente**, **Stop del subyacente**, **Objetivo del subyacente**, **Selección de contrato**, **Pérdida por contrato**). ADR nuevo: [0039](../../docs/adr/0039-an-open-of-options-can-be-sent-from-the-chart.md). Todo el texto de la UI, en inglés (ADR 0001).

## Problema

Con acciones y futuros el usuario elige dónde ajusta la Apertura; con opciones solo hay diálogo. Allí el stop del subyacente se teclea y no hay take profit a su lado, aunque la salida la decide mirando el gráfico del subyacente.

## Solución

Decisiones acordadas con el usuario (2026-12-30):

1. **Ajuste** `Open options from` (`opt_order_ticket` / `OPT_ORDER_TICKET`), Trading → Options, `Dialog` (por defecto) o `Chart`. Con la selección de contrato en `manual` se abre siempre el diálogo y el ajuste sale desactivado con el motivo; su valor se conserva.
2. **El stop es obligatorio**: nace puesto, se arrastra y no se quita. El take profit se quita con ✕ y se vuelve a añadir con **TP**. Sin stop, o con stop en % de la prima, queda el diálogo.
3. **Nacen los dos** a la última distancia enviada, en % del subyacente, con memoria propia (`bracket.underlying`). La primera vez, 0.5% y 1%.
4. **Transmit compra el contrato que muestra la barra** (`con_id`), comprobando otra vez sus filtros. Si ya no los cumple se rechaza y la barra propone otro. Hasta entonces, mover el stop puede cambiar el contrato: el Riesgo descarta los que pierden demasiado.
5. **Dinero de las líneas**, con `≈`: el stop, la Pérdida por contrato; el take profit, `|delta| × distancia × 100`, sin tope.
6. **El diálogo no cambia.**

Además:

- La línea de entrada sigue el último precio del subyacente y no se arrastra. La opción se compra ya, `LMT` o `MKT` según `Order type` de opciones.
- La barra: contrato y delta, prima con su bid / ask en vivo, coste, Riesgo, cantidad editable, cómo sale la orden de protección y los avisos del filtro de IV.
- Shift+T, Shift+C y los dos clics de Transmit en LIVE, como en toda Apertura pendiente (ADR 0035). Los atajos sin confirmación no pasan por el gráfico.
- Índices (SPX…) también.
- Fuera del horario regular se permite, avisando de que la compra espera a la apertura y de que un hueco puede cruzar el stop.

## El dibujo de la entrada

Al ejecutarse la compra, la posición que se dibuja en el subyacente nace con el stop y el take profit que tenía la orden (decidido con el usuario el 2026-12-30). Moverlos después no cambia el dibujo, que es el plan con el que se entró. Sin take profit, el objetivo va a 2R; sin stop del subyacente, el dibujo es el automático de siempre.

## Orden

La entrada de siempre y, colgada de ella, una sola venta a mercado con las dos condiciones unidas con «o» (`tk:underlying-stop+target`), la del spec 75. Sin take profit, solo la del stop. El backend admite `underlying_target` sin entrada dibujada, siempre que haya `underlying_stop`, y juzga los dos contra el precio actual del subyacente.

Con la compra todavía sin ejecutar, no se puede quitar el take profit de esa orden: volvería a enviarse suelta y vendería algo que no se tiene.

## Fuera de alcance

- Un campo de objetivo del subyacente en el diálogo.
- Arrastrar la entrada: para eso, un dibujo (spec 75).

## Comprobar en PAPER

- [ ] Un call y un put desde el gráfico: la orden de protección queda en IB con las dos condiciones.
- [ ] Salta el stop en uno y el take profit en el otro.
- [ ] Con la compra `LMT` sin ejecutar, la cruz de `TP` se rechaza; cancelar la compra se lleva la orden de protección.
- [ ] El dibujo de la entrada coincide con las líneas `SL` y `TP`.
- [ ] Shift+T envía el contrato que muestra la barra.
