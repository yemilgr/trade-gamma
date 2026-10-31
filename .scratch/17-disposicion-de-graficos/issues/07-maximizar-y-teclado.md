# 07 — Maximizar, ⌥1–⌥4 y Tab

Status: ready-for-agent
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**gráfico activo**, **disposición**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend › Maximizar" y "Teclado".

## Qué construir

- **Maximizar**: el activo ocupa la cuadrícula y los demás se ocultan sin desmontarse; botón en la leyenda y `MAXIMIZE_CHART` (⌥Enter). Cambiar de disposición restaura. No se guarda.
- **`ACTIVATE_CHART`** (⌥1–⌥4, por `event.code`): activa ese gráfico si es visible; con uno maximizado, activa y maximiza el pedido.
- **`NEXT_CHART`** (Tab / Shift+Tab): con el foco en el contenedor de un gráfico y más de uno visible, activa y enfoca el siguiente o el anterior, dando la vuelta; si no, Tab hace lo suyo.
- Los tres en `SHORTCUTS` y en la ayuda (⌘/), nada con un diálogo abierto.

## Criterios de aceptación

- [ ] vitest de `shortcut.ts`: ⌥Enter, ⌥1–⌥4 por `event.code` (con el carácter que escribe ⌥ en un Mac), Tab y Shift+Tab.
- [ ] Comprobado en el navegador y en la app de escritorio:
  - ⌥Enter maximiza y restaura sin recargar ningún gráfico;
  - ⌥3 activa el 3.º; ⌥4 en una disposición de 3 no hace nada;
  - con el foco en un gráfico, Tab y Shift+Tab recorren los gráficos; con el foco en un botón de la barra superior, Tab va al siguiente botón;
  - la ayuda (⌘/) los lista.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] `docs/SPEC.md` §8.6 y `CLAUDE.md` (`shortcut.ts`) al día.
