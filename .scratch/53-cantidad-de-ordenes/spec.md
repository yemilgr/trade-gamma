# 53. Cambiar la cantidad de una orden

Estado: implementado y aceptado en PAPER (2026-12-15).

Cambiar las shares o contratos de una orden viva desde el gráfico (clic en la cantidad de la píldora) o desde el panel Orders (clic en Qty). Decisiones y reglas: `docs/adr/0019-order-quantity-can-be-changed.md`.

## Comprobado en PAPER

El usuario lo dio por correcto (2026-12-15), sin detalle de cada prueba:

- Una `LMT` suelta, desde el gráfico y desde el panel.
- Un par stop / take profit en un grupo OCA: IB acepta el nuevo tamaño y no cancela ninguno.
- Un Bracket con la entrada pendiente, subiendo y bajando.
- Un `TRAIL`: el stop no se afloja al reenviarlo.
