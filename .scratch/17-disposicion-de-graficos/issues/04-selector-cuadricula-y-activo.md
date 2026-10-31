# 04 — El selector, la cuadrícula y el gráfico activo

Status: ready-for-agent
Blocked by: 03

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**disposición**, **gráfico activo**, **capas**, **dibujo**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend" (gráfico activo, selector, cuadrícula).

## Qué construir

Varios gráficos de verdad.

- **`LayoutMenu.tsx`**: el desplegable **layout** a la izquierda del ticker, con los iconos SVG del catálogo en cuatro filas, la actual marcada; elegir aplica `setKind` y cierra.
- **`LayoutGrid.tsx`**: el árbol en flex, a partes iguales (o con los tamaños guardados), un `ChartView` por hueco con `key` por índice de gráfico, para que un gráfico que se queda no recargue.
- **Gráfico activo**: borde `--selected` (sin borde con un solo gráfico); un `pointerdown` lo activa sin quitar el clic a Lightweight Charts ni a los dibujos; `tabIndex={0}` y `aria-label` (`Chart 2: QQQ 5m`).
- La barra superior, la de dibujo y los atajos de hoy actúan sobre el activo, con sus capas. Cambiar de activo: herramienta al cursor, sin dibujo a medias, sin selección.
- Los dibujos de un ticker se ven y se editan en todos sus gráficos.

## Criterios de aceptación

- [ ] Comprobado en el navegador:
  - cada disposición del catálogo se ve como su icono;
  - SPY 1m, SPY 5m, QQQ 1m y SPX 15m a la vez, cada uno con sus velas en vivo, su perfil, su leyenda y sus capas;
  - el lanzador, el intervalo (menú y dígito), la sesión, el perfil, gex, liquidity, indicators, ⌥R, ⌥L, ⌥B, ⌥H y ⌥T cambian solo el activo;
  - una línea hecha en SPY 1m sale en SPY 5m al momento, y se arrastra desde cualquiera;
  - de 4 a 2 y vuelta a 4: los dos que se fueron vuelven como estaban; de 1 a 2: el nuevo copia el activo;
  - al recargar, la disposición, los gráficos y sus capas siguen igual;
  - con 4 acciones distintas en horario, los gráficos que IB rechaza enseñan "no bubbles: IB limit" / "no book: IB limit" (anotar qué pasó).
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] `docs/SPEC.md` §8 y `CLAUDE.md` (`LayoutMenu.tsx`, `LayoutGrid.tsx`, `App.tsx`) al día.
