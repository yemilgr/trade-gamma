# 48 · Apertura rápida de Buy Call / Buy Put

El modal de Buy Call / Buy Put tarda en mostrar el preview y otra vez al confirmar. Causas halladas leyendo `orders.py` (sin medir contra IB todavía; el ticket 01 lo mide): `_nearest_strikes` toma los N strikes más cercanos al spot sin distinguir ITM de OTM (hasta 40 líneas `reqMktData`, la mitad ITM que casi nunca ganan), `_quotes` espera a que **todas** las líneas manden cotización, volumen y griegas (o los 3 s de `QUOTE_SECONDS`, que los strikes ilíquidos agotan casi siempre) y `place` repite todo el `_plan_option` tras el preview. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md). ADR: 0006; spec 25 ticket 04. UI en inglés (ADR 0001).

## Alcance

- Medir primero: log de la duración de cada etapa del plan de una opción.
- **Solo OTM, en `auto` y en manual**: calls con strike ≥ spot, puts con strike ≤ spot (el ATM cuenta como OTM); `OPT_NUM_STRIKES` por defecto **10** (era 20), contados desde el spot hacia fuera.  La selección manual (`chain`) lista los mismos candidatos: ya no muestra strikes ITM.
- **No esperar a la última línea**: `_quotes` termina cuando las líneas que pueden calificar ya llegaron, sin esperar a las que no pueden ni a los 3 s completos.
- **No repetir al confirmar**: `place` reutiliza el contrato que eligió el preview (vive pocos segundos) y solo vuelve a pedir su cotización; las reglas de riesgo (Daily Loss Limit, tenencia opuesta, Budget, cantidad) y el precio se recalculan siempre.
- **Fuera**: preview solo de cantidad, spot del stream, precalentar la caché de contratos (spec 49); cambiar el ranking o los filtros.

## Notas

- Un override guardado de `opt_num_strikes` (estado guardado, ADR 0013) sigue mandando sobre el nuevo defecto; el ticket 02 lo dice en las notas de la pestaña Options.
- Orden: 01, 02 y 03 son independientes entre sí salvo que 01 sirve para comparar antes/después de los demás.
