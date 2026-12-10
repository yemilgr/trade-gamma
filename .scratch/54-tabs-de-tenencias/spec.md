# 54 · Tabs de tenencias

Repartir las **tenencias** de la Cuenta (ver `GLOSSARY.md`) en tabs propios para organizarlas. ADR 0021.

## Alcance

- Un tab **General**, que siempre está: se renombra, no se cierra.
- Tabs propios: se crean con `+`, se renombran y se cierran.
- Una tenencia se mueve arrastrando su fila al nombre de un tab, o con clic derecho → `Move to <tab>`.
- **Fuera**: reordenar tabs, totales de P&L por tab, tabs para órdenes o el resumen del día.

## Comportamiento

- La barra va sobre la tabla de tenencias; cada tab lleva cuántas tenencias abiertas tiene. Con muchos, se desplaza en horizontal.
- `+` crea `Tab 2`, `Tab 3`…, lo muestra y abre su nombre para editarlo.
- Renombrar: doble clic o F2. Enter o salir del campo guarda, Escape cancela, vacío deja el nombre que había; 24 caracteres como mucho. Mientras se escribe no actúa ningún atajo.
- Cerrar: `×` del tab, o Delete / Backspace con el foco en él. Con tenencias abiertas pregunta antes; vacío se cierra sin más. Sus tenencias vuelven a General; si era el tab mostrado, se muestra General.
- Una tenencia sin asignar está en General. La asignación va por contrato (`conId`): si se cierra y se vuelve a abrir el mismo, vuelve a su tab. Otro contrato de opción del mismo ticker empieza en General.
- Los tabs, sus asignaciones y el tab mostrado son Estado guardado (clave `position-tabs`), los mismos en paper y en live.
- Los atajos de Cierre y las líneas del gráfico no dependen del tab mostrado.
