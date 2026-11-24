# 49 · Apertura de opciones sin repetir trabajo

Segunda tanda de la lentitud del modal de Buy Call / Buy Put, tras el [spec 48](../48-apertura-rapida-de-opciones/spec.md) (OTM, 10 strikes, espera corta, `place` reutiliza el contrato). Aquí lo que queda repetido o frío. UI en inglés (ADR 0001).

## Alcance

- **Preview de cantidad sin reelegir**: cambiar la cantidad en el modal ya no vuelve a elegir contrato: usa el contrato elegido (el del spec 48 ticket 04, ahora también para el preview) y su cotización viva; solo recalcula cantidad, costo y patas.
- **Spot del stream**: `_spot` lee el precio del subyacente de la línea que el gráfico ya tiene abierta (`Level1Lines`); el snapshot `reqTickersAsync` queda de respaldo.
- **Ventana de contratos precalentada**: al abrir el ticker (o el modal) se llena la caché de `contracts.options` para que el primer preview no pague `reqSecDefOptParams` + `reqContractDetails`.
- **Fuera**: cambiar los filtros o el ranking; decidir sobre el 0DTE (hoy `OPT_ALLOW_0DTE` es true: se mide con el log del spec 48 ticket 01 antes de proponer cambiarlo).
