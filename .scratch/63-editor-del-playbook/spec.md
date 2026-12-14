# 63. Editor del playbook

Estado: implementado.

Editar el **Playbook** ([spec 57](../57-companero-de-trading/spec.md)) desde la app, sin buscar `playbook.md` (en la app de escritorio está en `~/Library/Application Support/TradeGamma`). UI en inglés (ADR 0001).

- Botón **Playbook** en la cabecera del panel del companion, también con el companion apagado.
- Modal con el Markdown en código fuente (sin vista previa). **Save** o ⌘S / Ctrl+S guarda y cierra; la siguiente llamada ya lo usa.
- **Cancel**, Escape o clic fuera cierran; con cambios preguntan antes `Discard changes?`.
- No se guarda en blanco ni con más de 64 000 caracteres.
- Mientras está abierto, los atajos de la página no hacen nada.
- Guardar sobrescribe el archivo: lo cambiado con un editor externo mientras el modal estaba abierto se pierde.
