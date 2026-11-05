# 04 · Sección Sync charts en el menú layout

Status: ready-for-agent

Spec: [../spec.md](../spec.md)

## Qué construir

En `components/LayoutMenu.tsx`, al pie del panel bajo las filas de disposiciones, una sección **Sync charts** con cuatro `MenuSwitch` (**Interval**, **Indicators**, **GEX**, **Liquidity**), como los de los otros desplegables y con sus mismos estilos. Solo se ve con más de un gráfico en pantalla (`chartCount(kind) > 1`). Cambiar uno llama a `setSync` (ticket 01) por `App`.

Al terminar la serie: actualizar `CLAUDE.md` (secciones de `layout.ts`, `LayoutMenu.tsx` y `App.tsx`) y `docs/SPEC.md` si corresponde.

## Criterios de aceptación

- [ ] La sección no aparece con la disposición de un gráfico, y vuelve con el estado conservado al pasar a varios.
- [ ] Cada interruptor tiene `aria-pressed` o rol de switch como los demás menús y es accesible con teclado.
- [ ] Encender copia al instante los valores del activo; apagar deja cada gráfico como está.
- [ ] El estado persiste al recargar (`trade-gamma.layout`).
- [ ] Todo el texto en inglés.
- [ ] `CLAUDE.md` describe la sincronización.

Blocked by: 02, 03
