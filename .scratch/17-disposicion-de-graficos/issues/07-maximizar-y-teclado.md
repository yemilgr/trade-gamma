# 07 — Maximizar, ⌥1–⌥4 y Tab

Status: resolved
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**gráfico activo**, **disposición**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend › Maximizar" y "Teclado".

## Qué construir

- **Maximizar**: el activo ocupa la cuadrícula y los demás se ocultan sin desmontarse; botón en la leyenda y `MAXIMIZE_CHART` (⌥Enter). Cambiar de disposición restaura. No se guarda.
- **`ACTIVATE_CHART`** (⌥1–⌥4, por `event.code`): activa ese gráfico si es visible; con uno maximizado, activa y maximiza el pedido.
- **`NEXT_CHART`** (Tab / Shift+Tab): con el foco en el contenedor de un gráfico y más de uno visible, activa y enfoca el siguiente o el anterior, dando la vuelta; si no, Tab hace lo suyo.
- Los tres en `SHORTCUTS` y en la ayuda (⌘/), nada con un diálogo abierto.

## Criterios de aceptación

- [x] vitest de `shortcut.ts`: ⌥Enter, ⌥1–⌥4 por `event.code` (con el carácter que escribe ⌥ en un Mac), Tab y Shift+Tab.
- [ ] Comprobado en el navegador (hecho) y en la app de escritorio (pendiente):
  - ⌥Enter maximiza y restaura sin recargar ningún gráfico;
  - ⌥3 activa el 3.º; ⌥4 en una disposición de 3 no hace nada;
  - con el foco en un gráfico, Tab y Shift+Tab recorren los gráficos; con el foco en un botón de la barra superior, Tab va al siguiente botón;
  - la ayuda (⌘/) los lista.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `docs/SPEC.md` §8.6 y `CLAUDE.md` (`shortcut.ts`) al día.

## Comments

- 2026-10-31: Hecho y comprobado en el navegador; queda la app de escritorio (que ⌥Enter y ⌥1–⌥4 lleguen a la ventana de WKWebView y no los coja macOS), a mano: no se le pueden mandar teclas desde aquí, y `build-app.sh` etiqueta e instala. En el navegador: ⌥Enter maximiza y restaura con el canvas de cada gráfico intacto; ⌥3 con uno maximizado maximiza el 3.º; ⌥4 en una disposición de 3 no hace nada; Tab y Shift+Tab recorren los gráficos y les dan el foco; desde un botón de la barra superior Tab va al siguiente botón; el botón de la leyenda de un gráfico no activo lo activa y lo maximiza; elegir una disposición restaura; la ayuda los lista.
  - **⌥Enter** no hace nada con un solo gráfico (sin botón en la leyenda), y vale con el Enter del teclado numérico.
  - **⌥1–⌥4 con un diálogo abierto** escriben en él, sin `preventDefault`: en un Mac con teclado español ⌥2 y ⌥3 son `@` y `#`.
  - **El foco sigue al activo** si estaba en un gráfico, también con ⌥1–⌥4 (no solo Tab).
  - Tab desde el botón de la leyenda es del navegador: solo cambia de gráfico desde el contenedor.
