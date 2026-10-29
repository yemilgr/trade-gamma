# 02 — Tamaño de los muros vivos

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**muro**, **muro vivo**). Spec: [13 — Muros de liquidez](../spec.md): "Muros" (`alive`, `size`, `wallSize`) y "Frontend" (mapa). Relacionado: `docs/SPEC.md` §8.2.

## Qué construir

Cada muro que sigue en el libro lleva su tamaño a la derecha de su barra, para saber cuánto hay que comerse para pasar.

- **Modelo** (`liquidity.ts`): `wallSize(size)`, el tamaño abreviado: `850`, `1.2k`, `12k`, `1.2M`.
- **Mapa** (`heatmapPrimitive.ts`): en modo muros, cada muro con `alive` lleva `wallSize(size)` justo a la derecha de su barra, en texto pequeño `--text-muted`, centrado en su precio. Si no cabe antes de la franja de las barras, va pegado a su borde, dentro de la zona de las velas. Los muros que se fueron no llevan etiqueta.

## Criterios de aceptación

- [ ] Test en vitest de `wallSize`: `850`, `1.2k`, `12k`, `1.2M`.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - con el mercado abierto, los muros que llegan a la vela en curso llevan su tamaño, y los que se fueron no;
  - el número cambia con el tamaño del muro en directo;
  - con el gráfico desplazado a la izquierda, la etiqueta queda dentro de la zona de las velas y no pisa las barras del GEX;
  - en una sesión pasada, llevan tamaño los muros que seguían en el libro al cierre.
- [ ] Documentación actualizada: `docs/SPEC.md` §8.2 y la entrada de `heatmapPrimitive.ts` en `CLAUDE.md`.
