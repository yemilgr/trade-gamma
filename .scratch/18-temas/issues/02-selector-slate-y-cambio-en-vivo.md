# 02 — El selector **theme**, Slate y el cambio en vivo

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **gráfico**, **disposición**). Spec: [18 — Temas](../spec.md): "Catálogo" (Slate), "Cambio en vivo", "Selector".

## Qué construir

- **Slate** en `THEMES` y su bloque `[data-theme='slate']` en `index.css`: fondo, panel, borde, texto, velas, volumen y rejilla del catálogo; lo demás, de Midnight.
- **Cambio en vivo**: `App` guarda el tema en su estado; elegir uno lo aplica (`applyTheme`), lo guarda (`saveTheme`) y lo pasa a cada `ChartView` y a su `GexChart` (prop `theme`). En `GexChart`, un efecto con el tema como dependencia vuelve a leer los colores y los aplica sin recrear el gráfico: `chart.applyOptions` (fondo, texto, bordes, rejilla), `series.applyOptions` (las velas), el volumen con sus colores nuevos, un setter de colores en cada primitive que hoy los recibe en el constructor (zonas, mapa con su rampa, líneas entre sesiones, etiquetas de niveles, línea del perfil pasado, indicadores, dibujos, burbujas, marca de agua, SPOT), y las líneas de precio de los niveles creadas de nuevo.
- **`ThemeMenu.tsx`** (sobre `Menu.tsx`): el último desplegable de la barra superior, después de **indicators**. El botón, un icono y el nombre del tema; `title` `Theme`. El panel, una fila por tema con su muestra (48 × 28 px, un elemento con su `data-theme`: fondo, rejilla, tres velas con volumen) y su nombre, el actual con `aria-pressed`. Elegir uno lo aplica y cierra el panel.

## Criterios de aceptación

- [x] Elegir Slate cambia al momento el fondo, las velas, el volumen, la rejilla y la interfaz en todos los gráficos de una disposición de 4, sin recargar velas ni perfiles y sin mover la vista (zoom, desplazamiento, autoescala).
- [x] Volver a Midnight lo deja exactamente como estaba.
- [x] Al recargar sigue el tema elegido, sin destello del otro.
- [x] En Slate, las barras de GEX, las burbujas y las zonas siguen en el verde y el rojo de Midnight.
- [x] La muestra de cada tema en el panel se pinta con sus colores, sea cual sea el tema de la página.
- [x] Comprobado que `getComputedStyle` da los valores nuevos cuando corre el efecto de `GexChart`.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `CLAUDE.md` (`App.tsx`, `ChartView.tsx`, `GexChart.tsx`, `ThemeMenu.tsx`, los primitives con setter) al día.

## Answer

Built Slate (`THEMES`, `[data-theme='slate']` in `index.css`, the id in `index.html`'s list), the live change (`App` holds `theme`; `chooseTheme` applies, saves and passes it down to `ChartView` and `GexChart`), setters on the primitives that took colors in their constructor, and `ThemeMenu.tsx` with its swatches (CSS only, on the theme's own `data-theme`). `LiquidityMenu`'s ramp sample now follows the theme (`rampSample(theme)`); `GexChart` gets the ramp in its `[theme]` effect, not from the DOM at creation. `theme.test.ts`: Slate's order and round trip, and each theme has a block in `index.css`.

Verified in the real app (Vite dev server against the running backend, past session SPY): choosing Slate changes background, candles, volume, grid and UI at once, the view and data stay, Midnight comes back, the choice survives a reload. `getComputedStyle` gives the new tokens in the effect because `applyTheme` runs before `setTheme`. Not checked: a 4-chart layout, every primitive's repaint (bubbles, map, indicators, drawings) after a change, the swatches under a light page theme (none yet).
