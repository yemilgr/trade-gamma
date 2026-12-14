# 61. Cerrar desde una lista

Estado: implementado (2026-12-14).

Cerrar una tenencia, o una parte, sin tener su gráfico abierto. Los atajos de cierre abren una ventana con todas las tenencias. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Cierre**, **Cierre de la mitad**). UI en inglés (ADR 0001).

## Atajos

- ⇧Esc (50 %), ⇧1–⇧9 (10–90 %) y Esc Esc (100 %) abren **siempre** la lista, aunque el gráfico activo tenga tenencia. Con ella, el caso normal sigue siendo atajo + Enter.
- ⌥⇧B (BE Stop) no cambia: actúa sobre la tenencia del gráfico activo.
- Un Bracket pendiente sigue antes que Esc Esc: el primer Escape lo descarta.
- Sin cuenta al día, o sin tenencias, sale un aviso y no se abre.

## La lista

- Todas las tenencias de la cuenta (acciones y opciones, de todas las pestañas), por valor de mercado, como en el cajón.
- Seleccionada: la tenencia del gráfico activo, o la primera.
- Cada fila: instrumento, cantidad, P&L y lo que se enviará (`Sell 5 of 10`). Título con el porcentaje e insignia PAPER / LIVE.
- ↑ ↓ mueven la selección (sin dar la vuelta); un clic selecciona.
- ⇧1–⇧9, ⇧Esc y ⇧0 (100 %) cambian el porcentaje sin salir.
- **Enter envía a mercado la fila seleccionada, sin otro diálogo**: la lista es la confirmación. El botón hace lo mismo. Escape, Cancel o un clic fuera no envían nada.
- Aceptado, se cierra. Rechazado, sigue abierta con el motivo del backend.

## Para que Enter no cierre otra cosa

- El orden de las filas queda fijo al abrir; una tenencia nueva va al final. Cantidades y P&L se actualizan.
- Si la tenencia seleccionada desaparece (salta su stop), no queda ninguna: la selección no pasa a otra.
- Un Enter repetido no envía, y no se envía dos veces.
- Con la cuenta desactualizada no se puede enviar.

## Lo que no cambia

- Los botones Close y Close Half de cada fila del cajón, con su confirmación.
- El backend: `POST /api/close/{con_id}`.

## Piezas

- `frontend/src/closeList.ts` (modelo puro, con tests) y `components/CloseListDialog.tsx`.
- `App.tsx` (atajos) y `shortcut.ts` (descripciones de la ayuda).
