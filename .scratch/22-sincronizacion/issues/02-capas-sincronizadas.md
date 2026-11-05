# 02 · Capas e indicadores sincronizados

Status: resolved

Spec: [../spec.md](../spec.md)

## Qué construir

Que los cambios de capas del gráfico activo pasen por `syncChange` (ticket 01) en `App.tsx`: `changeActive` (los desplegables **gex**, **liquidity** e **indicators**) y el `toggle` de ⌥L y ⌥B, que hoy llaman a `updateChart` sobre el activo.

Un indicador sincronizado que otro gráfico no puede dibujar (VWAP en un índice, una media móvil con pocas velas) solo copia el encendido/apagado: cada gráfico muestra su aviso y su resumen.

## Criterios de aceptación

- [ ] Con **Indicators** encendido, encender el VWAP en el activo lo enciende en todos los gráficos; con él apagado, solo en el activo.
- [ ] Igual para **GEX** (métrica y capas) y **Liquidity**, desde los desplegables y desde ⌥L / ⌥B.
- [ ] Un indicador sin datos en otro gráfico queda encendido ahí con su aviso, y el interruptor del activo no se desactiva por eso.
- [ ] Los gráficos ocultos por el `kind` reciben el cambio y, al volver, lo muestran.
- [ ] Un gráfico maximizado propaga igual a los otros (montados).

Blocked by: 01

## Answer

`changeActive` (gex, liquidity and indicators dropdowns) and the ⌥L / ⌥B `toggle` in `App.tsx` now go through `syncChange` instead of `updateChart`. The spreading itself (groups on only, hidden charts included, on/off copied for indicators so each chart keeps its own notice) is covered by ticket 01's `syncChange` tests; a maximized chart propagates the same, since all charts stay mounted and share the layout state.
