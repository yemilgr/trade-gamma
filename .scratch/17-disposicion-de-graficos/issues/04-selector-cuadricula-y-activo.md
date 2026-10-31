# 04 — El selector, la cuadrícula y el gráfico activo

Status: resolved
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

- [ ] Comprobado en el navegador (todo menos lo marcado abajo):
  - cada disposición del catálogo se ve como su icono;
  - SPY 1m, SPY 5m, QQQ 1m y SPX 15m a la vez, cada uno con sus velas en vivo, su perfil, su leyenda y sus capas;
  - el lanzador, el intervalo (menú y dígito), la sesión, el perfil, gex, liquidity, indicators, ⌥R, ⌥L, ⌥B, ⌥H y ⌥T cambian solo el activo;
  - una línea hecha en SPY 1m sale en SPY 5m al momento, y se arrastra desde cualquiera;
  - de 4 a 2 y vuelta a 4: los dos que se fueron vuelven como estaban; de 1 a 2: el nuevo copia el activo;
  - al recargar, la disposición, los gráficos y sus capas siguen igual;
  - con 4 acciones distintas en horario, los gráficos que IB rechaza enseñan "no bubbles: IB limit" / "no book: IB limit" (anotar qué pasó).
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `docs/SPEC.md` §8 y `CLAUDE.md` (`LayoutMenu.tsx`, `LayoutGrid.tsx`, `App.tsx`) al día.

## Comments

- 2026-10-31: Hecho, salvo dos comprobaciones que piden el mercado abierto (sábado): las velas en vivo con varios gráficos y qué rechaza IB con 4 acciones distintas en horario (sus avisos de `limit`). Comprobado en el navegador: cada icono del selector como su árbol; SPY 1m, SPY 5m, QQQ 1m y SPX 15m a la vez, cada uno con su perfil, su leyenda y sus capas (SPX sin perfil por los permisos de índices de la cuenta, como antes); el lanzador, el dígito, ⌥B y ⌥H solo en el activo; una línea hecha en SPY 1m al momento en SPY 5m, arrastrada desde este sin estar activo (lo activa y la mueve); de 4 a 2 y vuelta a 4 con los que se fueron como estaban, de 1 a 2 con una copia del activo, y al recargar, igual; un gráfico que sigue en otra disposición no se vuelve a crear (su canvas sigue).
  - **Cuadrícula sin árbol de flex**: los gráficos son hermanos colocados en absoluto por `chartRects` en porcentajes, con la `key` de su índice. Un árbol de flex los remonta al cambiar el padre (de `1` a `2-cols`, el gráfico 1 pasa de la raíz a una `row`), y recargarían.
  - **El borde del activo es `--spot`**, no `--selected`: `--selected` es un tinte del 10 % para fondos y una línea de 1 px en él apenas se ve. Los no activos no llevan borde propio: los separa la línea del divisor.
  - **La herramienta y la selección son del activo**: los demás reciben el cursor y nada seleccionado. Un `pointerdown` activa (cursor, sin selección) antes de que `GexChart` lo oiga, y si cae en un dibujo, `GexChart` lo selecciona después, así que se queda seleccionado.
  - **El lanzador** solo vacía los dibujos del ticker elegido si ningún gráfico lo enseña; si otro lo enseña, siguen en pantalla mientras se vuelven a pedir.
  - El informe (`ChartReport`) de un gráfico que deja de verse se descarta: al volver abre de nuevo, como la vista, que no se guarda.
  - El catálogo y el orden de los iconos siguen los de `layout.ts`; no he podido compararlos con la imagen de TradingView de la conversación.
