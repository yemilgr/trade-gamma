# 02 — El selector **theme**, Slate y el cambio en vivo

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **gráfico**, **disposición**). Spec: [18 — Temas](../spec.md): "Catálogo" (Slate), "Cambio en vivo", "Selector".

## Qué construir

- **Slate** en `THEMES` y su bloque `[data-theme='slate']` en `index.css`: fondo, panel, borde, texto, velas, volumen y rejilla del catálogo; lo demás, de Midnight.
- **Cambio en vivo**: `App` guarda el tema en su estado; elegir uno lo aplica (`applyTheme`), lo guarda (`saveTheme`) y lo pasa a cada `ChartView` y a su `GexChart` (prop `theme`). En `GexChart`, un efecto con el tema como dependencia vuelve a leer los colores y los aplica sin recrear el gráfico: `chart.applyOptions` (fondo, texto, bordes, rejilla), `series.applyOptions` (las velas), el volumen con sus colores nuevos, un setter de colores en cada primitive que hoy los recibe en el constructor (zonas, mapa con su rampa, líneas entre sesiones, etiquetas de niveles, línea del perfil pasado, indicadores, dibujos, burbujas, marca de agua, SPOT), y las líneas de precio de los niveles creadas de nuevo.
- **`ThemeMenu.tsx`** (sobre `Menu.tsx`): el último desplegable de la barra superior, después de **indicators**. El botón, un icono y el nombre del tema; `title` `Theme`. El panel, una fila por tema con su muestra (48 × 28 px, un elemento con su `data-theme`: fondo, rejilla, tres velas con volumen) y su nombre, el actual con `aria-pressed`. Elegir uno lo aplica y cierra el panel.

## Criterios de aceptación

- [ ] Elegir Slate cambia al momento el fondo, las velas, el volumen, la rejilla y la interfaz en todos los gráficos de una disposición de 4, sin recargar velas ni perfiles y sin mover la vista (zoom, desplazamiento, autoescala).
- [ ] Volver a Midnight lo deja exactamente como estaba.
- [ ] Al recargar sigue el tema elegido, sin destello del otro.
- [ ] En Slate, las barras de GEX, las burbujas y las zonas siguen en el verde y el rojo de Midnight.
- [ ] La muestra de cada tema en el panel se pinta con sus colores, sea cual sea el tema de la página.
- [ ] Comprobado que `getComputedStyle` da los valores nuevos cuando corre el efecto de `GexChart`.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] `CLAUDE.md` (`App.tsx`, `ChartView.tsx`, `GexChart.tsx`, `ThemeMenu.tsx`, los primitives con setter) al día.
