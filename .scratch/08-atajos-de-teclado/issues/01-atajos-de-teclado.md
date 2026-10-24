# 01 — Atajos de teclado: ayuda (⌘/) y restablecer el gráfico (⌥R)

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Relacionado: `docs/SPEC.md` §8.5 (lanzador) y §8.6 (atajos).

Hasta ahora había un solo atajo, ⌘K para el lanzador, y nada en la app lo mostraba.

## Qué construir

- **Ayuda de atajos (⌘/, Ctrl+/ fuera de Mac).**
  - Una ventana con cada atajo, lo que hace y sus teclas.
  - Se cierra con el mismo atajo, con Esc o con un clic fuera; el foco vuelve a donde estaba.
  - Vale también con Shift: en un teclado español `/` es Shift+7.
- **Restablecer el gráfico (⌥R, Alt+R fuera de Mac)**, como "Reset chart view" de TradingView:
  - la escala de precios vuelve a ajustarse sola, aunque se haya arrastrado;
  - las velas vuelven a llenar el ancho a la izquierda de la franja, la última a 8 px de ella, aunque se haya hecho zoom o desplazado el gráfico.
  - Va por la tecla (`event.code`): en Mac, ⌥R escribe `®`.
  - No hace nada con el lanzador o la ayuda abiertos.
- **Los dos diálogos se excluyen:** abrir uno cierra el otro.
- **Una sola lista de atajos** (`SHORTCUTS` en `shortcut.ts`), que leen la ayuda y la barra superior.

## Criterios de aceptación

- [x] ⌘/ abre la ayuda con sus tres atajos: Cambiar de ticker ⌘K, Restablecer el gráfico ⌥R, Atajos de teclado ⌘/.
- [x] ⌘/ otra vez, Esc o un clic fuera la cierran.
- [x] ⌘K con la ayuda abierta la cambia por el lanzador, y ⌘/ con el lanzador abierto lo cambia por la ayuda.
- [x] ⌥R después de hacer zoom, desplazar el gráfico y arrastrar la escala de precios deja el gráfico como al cargar.
- [x] ⌥R con el lanzador abierto no hace nada ni escribe `®` en su campo.
- [x] Tests de qué teclas son cada atajo, en Mac y en el resto (`shortcut.test.ts`).
- [x] Documentación actualizada: `docs/SPEC.md` §8.6, el árbol de §2 y §9; `CLAUDE.md`.
- [x] Pasan `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

**2026-10-24 (implementación).**

- `GexChartHandle.resetView()` activa otra vez el ajuste automático de la escala de precios y llama a `keepCandlesLeft`. En lightweight-charts 5.2.1, aplicar `rightOffset` también desplaza el gráfico hasta la última vela.
- **Navegador.** Comprobado el sábado 24 oct en Chromium (UA de Mac), SPY 23 oct 5m:
  - la ayuda: abrir, cerrar con ⌘/, Esc y un clic fuera, y el cambio con el lanzador en los dos sentidos;
  - ⌥R después de zoom con la rueda, arrastre del panel y arrastre de la escala de precios: la captura es idéntica, píxel a píxel, a la de antes;
  - ⌥R con el lanzador abierto: el campo sigue vacío.
- **Pendiente.** No se ha probado con un teclado español real: ⌘⇧7 y la tecla que tiene `/` sin ⌘. Los tests cubren los dos casos.
- **Observación.** Si la ayuda se abre desde el lanzador, el foco que guarda es el campo del lanzador, que desaparece. Al cerrar la ayuda, el foco queda en el `body`.
