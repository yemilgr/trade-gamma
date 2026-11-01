# 18 — Temas

Fecha: 2026-11-01 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**tema**, nuevo, y los de siempre: **gráfico**, **disposición**, **capas**, **barras**, **burbuja**, **mapa de liquidez**, **muro**, **dibujo**). Sin ADR nueva: guardar el tema en `localStorage` aplica el criterio de la [ADR 0002](../../docs/adr/0002-drawings-in-the-backend.md) (preferencias de vista en el navegador). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar (§8). Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)).

## Problema

La app tiene un solo aspecto: el oscuro de `docs/reference.png`, con velas verdes y rojas rellenas y sin rejilla. Para un trader que se pasa la sesión mirando el gráfico, el aspecto es cuestión de gusto y de cansancio visual: unos prefieren velas huecas, otros un fondo menos negro o una rejilla de referencia, y con mucha luz en la habitación, un fondo claro. Hoy cambiar algo de eso es editar `index.css`.

## Solución

Un desplegable **theme** en la barra superior elige uno de los **temas** preconfigurados: Midnight (el de hoy, por defecto), Slate, Mono, Daylight, Sora y Pastel (tickets 05 y 06, añadidos tras el cierre). Un tema viste toda la app: el fondo, las velas (color y forma de dibujarlas: rellenas o huecas, borde y mecha), el volumen, la rejilla, lo que se dibuja encima y la interfaz alrededor. Se aplica al momento a todos los gráficos, sin recargar, y se recuerda en el navegador.

## Historias de usuario

1. Como trader, quiero elegir entre varios temas preconfigurados desde la barra superior, para cambiar el aspecto de la app sin tocar código.
2. Como trader, quiero que el tema cambie el fondo, las velas y el volumen, para tener el gráfico a mi gusto.
3. Como trader, quiero un tema con velas alcistas huecas, para distinguir la dirección por la forma y no solo por el color.
4. Como trader, quiero un tema claro, para trabajar con mucha luz.
5. Como trader, quiero ver en el desplegable una muestra de cada tema (su fondo y unas velas con su volumen), para elegir sin probarlos uno a uno.
6. Como trader, quiero que el tema se aplique al momento a todos los gráficos de la disposición, sin recargar ni perder lo que tengo en pantalla.
7. Como trader, quiero que el tema elegido siga al recargar o al abrir la app, para no elegirlo cada día.
8. Como trader, quiero que lo que tiene significado (las barras del GEX, las burbujas, las zonas de la zero gamma, las posiciones) siga en verde y rojo en todos los temas, para leerlo igual con cualquiera.
9. Como trader, quiero que al abrir la página no se vea un instante el tema por defecto antes del mío.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| El tema viste toda la app | Solo el área del gráfico | El fondo del gráfico y el de la página son el mismo token; un gráfico blanco en una barra oscura se ve roto |
| Uno global, guardado aparte | Uno por gráfico, en su `ChartConfig` | Cuatro gráficos con fondos distintos se leen mal; cambiar de disposición no debe cambiar el tema |
| Un tema claro | Solo temas oscuros | Se pidió; el coste es dar a cada tema todos sus tokens, no solo los del gráfico |
| El tema cambia colores y forma de las velas (huecas, borde, mecha) y la rejilla | Solo los colores | "El diseño de las velas" va más allá del color; Lightweight Charts lo permite con las opciones de la serie |
| Lo que tiene significado conserva su color (verde y rojo, azul y naranja del OI), con el tono ajustado al fondo | Que siga a las velas | En Mono, unas barras de GEX grises perderían el signo |
| Cada tema tiene su rampa del mapa de liquidez | Una sola | La de hoy acaba en blanco opaco: en Daylight los muros más fuertes desaparecerían |
| En `localStorage` (`trade-gamma.theme`), Midnight por defecto | Seguir el modo claro u oscuro del sistema | Es una preferencia de vista (ADR 0002); seguir al sistema cambiaría el gráfico a media sesión sin pedirlo |
| Aplicado antes de pintar, con un script en `index.html` | Aplicarlo al montar React | Sin él se ve un destello de Midnight en cada carga |
| La pantalla de arranque de la app de escritorio, siempre oscura | Que siga al tema | La pinta `desktop.py` antes del frontend, sin acceso al `localStorage`; con Daylight se ve un destello oscuro al abrir, aceptado |
| Una pestaña no se entera del cambio de otra hasta recargar | Escuchar el evento `storage` | Como la disposición; la app de escritorio tiene una sola ventana |
| Sin atajo de teclado | Un atajo para ir pasando de tema | Se cambia de tema rara vez |

### Catálogo

Cuatro temas, en este orden en el desplegable. Los colores son el punto de partida y se ajustan al verlos en la app.

| Tema (id) | Fondo `--bg` | Vela alcista | Vela bajista | Volumen | Rejilla |
| --- | --- | --- | --- | --- | --- |
| **Midnight** (`midnight`, por defecto) | `#131722` | rellena `#3fb68b`, mecha igual | rellena `#e05561`, mecha igual | su color al 40 % | no |
| **Slate** (`slate`) | `#1e222d` | rellena `#26a69a`, mecha igual | rellena `#ef5350`, mecha igual | su color al 35 % | `#2a2e39` |
| **Mono** (`mono`) | `#0b0b0c` | hueca: cuerpo transparente, borde y mecha `#e4e4e7` | rellena `#6b6b73`, borde y mecha igual | `rgba(228, 228, 231, 0.25)` / `rgba(107, 107, 115, 0.35)` | no |
| **Daylight** (`daylight`) | `#ffffff` | rellena `#089981`, mecha igual | rellena `#f23645`, mecha igual | su color al 35 % | `#f0f3fa` |

- **Midnight** es exactamente lo de hoy: nada cambia para quien no elija otro.
- **Slate** y **Mono** son oscuros: además del gráfico, cambian `--bg`, `--panel`, `--border`, `--text` y `--text-muted` de la interfaz (Slate: `#232733`, `#363a45`, `#d1d4dc`, `#8f96a8`; Mono: `#121214`, `#26262a`, `#e4e4e7`, `#8b8b93`). Lo que tiene significado se queda con los valores de Midnight, y la rampa del mapa también.
- **Daylight** da todos los tokens, porque los de Midnight están pensados para fondo oscuro y sobre blanco desaparecen: la zero gamma (`#e8eaed`, que pasa a oscura, `#131722`), el blanco de los dibujos (`--drawing-line`, a `#3b4252`), el amarillo del VWAP (a uno más oscuro, `#c99a00`), el cian del SPOT (`#0b8fb3`), la marca de agua, la línea entre sesiones, las burbujas, las zonas, los rellenos de las posiciones, `--selected`, `--backdrop` y las sombras. El verde y el rojo de las barras de GEX, las burbujas y las zonas toman los de sus velas (`#089981`, `#f23645`) con la misma transparencia de hoy; el azul y naranja del OI, `#2962ff` y `#f57c00`. Su rampa del mapa oscurece con la intensidad: azul claro transparente, azul, naranja, rojo oscuro opaco (`[66, 135, 245, 0]`, `[66, 135, 245, 0.45]`, `[245, 124, 0, 0.75]`, `[160, 20, 20, 1]`). `color-scheme: light`, para las barras de desplazamiento y los controles nativos.

### Tokens (`index.css`)

- Cada tema es un bloque de variables CSS: Midnight en `:root, [data-theme='midnight']`, los demás en `[data-theme='slate']`… El selector vale en cualquier elemento, no solo en `<html>`, así que la muestra de un tema en el desplegable se pinta con sus propios tokens dentro de la página de otro.
- Las velas dejan de usar `--positive` / `--negative` (que siguen siendo los del significado: el estado, las barras, el botón **Remove**…) y pasan a tokens propios: `--candle-up-body`, `--candle-up-border`, `--candle-up-wick`, `--candle-down-body`, `--candle-down-border`, `--candle-down-wick`. Hueca es `--candle-up-body: transparent`. El volumen sigue en `--volume-positive` / `--volume-negative`.
- La rejilla es `--grid`, `transparent` sin rejilla.
- Los colores fijos que quedan fuera de los tokens en `index.css` (las sombras `rgba(0, 0, 0, …)` y el `#fff` de un texto) pasan a tokens (`--shadow`…), para que Daylight los ajuste.
- `--logo-tile` y `--logo-tile-dark` (las teselas de los logos) se revisan en Daylight: una tesela blanca sobre fondo blanco necesita un borde (`--border`) o un gris muy claro.

### Modelo (`theme.ts`, puro salvo guardar y aplicar)

- `ThemeId` (`'midnight' | 'slate' | 'mono' | 'daylight'`), `THEMES` en el orden del desplegable, cada uno con su `id`, su `name` (`Midnight`…) y su `ramp` (la rampa del mapa de liquidez); `DEFAULT_THEME` (`midnight`).
- `themeOf(value)`: el tema de un valor leído, Midnight si no es ninguno.
- `loadTheme()` / `saveTheme(id)`: `localStorage` `trade-gamma.theme`, en `try/catch` (Midnight si no se puede leer; nada si no se puede escribir).
- `applyTheme(id)`: pone `data-theme` en `document.documentElement`.
- `heatColor(intensity, ramp)` (`liquidity.ts`) recibe la rampa del tema en vez de la fija `RAMP`; `HeatmapPrimitive` la recibe con un `setRamp`.

### Antes de pintar (`index.html`)

Un `<script>` en línea en el `<head>`, antes de los estilos de la app, lee `trade-gamma.theme` (en `try/catch`) y, si es uno de los ids, pone `data-theme` en `<html>`. La lista de ids está duplicada ahí; una prueba comprueba que coincide con `THEMES`.

### Cambio en vivo

- `App` guarda el tema en su estado (`loadTheme` al empezar), y al elegir uno lo aplica (`applyTheme`), lo guarda (`saveTheme`) y se lo pasa a cada `ChartView`, que se lo pasa a `GexChart` (prop `theme`).
- `GexChart` lee hoy los colores una sola vez, al crear el gráfico (`cssColor`). Con el tema como dependencia, un efecto los vuelve a leer y los aplica sin recrear el gráfico:
  - `chart.applyOptions`: el fondo, el texto, los bordes de las escalas y la rejilla (`grid.vertLines` / `horzLines`, con `--grid`);
  - `series.applyOptions`: los seis colores de la vela y `borderVisible: true` (el borde es del color del cuerpo salvo en una vela hueca);
  - el volumen, que toma el color de cada barra al convertir la vela (`volumeBar`): se vuelve a poner con sus colores nuevos;
  - cada primitive que recibe colores en su constructor (`GammaZonesPrimitive`, `HeatmapPrimitive`, `SessionLinesPrimitive`, `LevelLabelsPrimitive`, `SnapshotLinePrimitive`, `IndicatorsPrimitive`, `DrawingsPrimitive`, las burbujas, la marca de agua, el SPOT) los recibe de nuevo con un setter, y se repinta;
  - las líneas de precio de los niveles (que guardan su color al crearse) se vuelven a crear.
- Nada se vuelve a pedir al backend y la vista (zoom, desplazamiento, autoescala) se queda como estaba.
- Lo que la interfaz pinta con `var(--…)` (la barra superior, los menús, los diálogos, la leyenda, los tooltips, las muestras de línea de los indicadores) cambia solo con el `data-theme`.

### Selector (`components/ThemeMenu.tsx`, sobre `Menu.tsx`)

- El desplegable **theme**, el último de la barra superior, después de **indicators**. Como los demás, sin etiqueta: su botón lleva un icono (`components/icons.tsx`, una paleta o un círculo partido) y el nombre del tema actual; su nombre, `Theme`, en el `title` y oculto para lectores de pantalla.
- El panel, una fila por tema, en el orden de `THEMES`: una muestra de 48 × 28 px (un elemento con `data-theme` del tema: su fondo, su rejilla si la tiene y tres velas con su volumen debajo, en CSS) y su nombre; el actual marcado (`aria-pressed`).
- Elegir uno lo aplica y cierra el panel. Sin vista previa al pasar el ratón.

## Plan de entrega

Issues en `issues/`, en este orden. Cada uno deja la app funcionando.

1. [`theme.ts` y los tokens](issues/01-modelo-y-tokens.md): el modelo, los tokens de las velas, la rejilla y las sombras separados, el script de `index.html`, la rampa como parámetro. Solo Midnight, sin cambios visibles.
2. [El selector **theme**, Slate y el cambio en vivo](issues/02-selector-slate-y-cambio-en-vivo.md).
3. [Mono: velas huecas](issues/03-mono.md).
4. [Daylight: el tema claro](issues/04-daylight.md).

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: la salida de las funciones puras y lo que se guarda. Nada de espiar el DOM ni el canvas.
- **`theme.test.ts`** (vitest):
  - `themeOf`: un id válido es ese, cualquier otra cosa (un id que ya no existe, `null`, un número) es Midnight;
  - `loadTheme` / `saveTheme`: lo guardado se lee, un `localStorage` que lanza da Midnight y no rompe;
  - los ids del script de `index.html` coinciden con los de `THEMES`;
  - cada tema tiene su rampa, de cuatro paradas con la última opaca.
- **`liquidity.test.ts`**: `heatColor` con una rampa dada, sus extremos y un punto medio.
- El resto se comprueba a mano en la app, en cada tema: las velas (huecas en Mono), el volumen, la rejilla, las barras de GEX en VOL y OI, los niveles con sus etiquetas, la zero gamma y sus zonas, el movimiento esperado, el SPOT, las burbujas y su tooltip, el mapa en muros y en puntos, los indicadores con sus etiquetas, los dibujos (líneas, tendencia, posiciones con sus etiquetas), la línea de un perfil pasado, la línea entre sesiones, la cruz, la marca de agua, la barra superior y sus menús, el lanzador, el diálogo de intervalo, la confirmación, la ayuda, la leyenda y el borde del gráfico activo. Que cambiar de tema con cuatro gráficos no recarga nada ni mueve la vista, y que al recargar no hay destello.

## Fuera de alcance

- Temas personalizados o editar los colores de un tema.
- Un tema por gráfico.
- Seguir el modo claro u oscuro del sistema.
- Un tema para daltónicos (azul y naranja chocarían con el OI, que tendría que cambiar de colores en ese tema).
- Otros tipos de vela (barras OHLC, línea, Heikin Ashi): un tema cambia el aspecto, no lo que se dibuja.
- La pantalla de arranque y el color nativo de la ventana de la app de escritorio (`desktop.py`, `BACKGROUND`), que siguen en Midnight.
- Sincronizar el tema entre pestañas abiertas.

## Hechos que hay que comprobar al implementar

- Que la rejilla de Lightweight Charts acepta `transparent` como color (si no, `visible: false` cuando `--grid` lo sea).
- Que `upColor: 'transparent'` con `borderVisible: true` y `borderUpColor` da una vela hueca limpia, y que la mecha no se ve a través del cuerpo hueco (Lightweight Charts la dibuja hasta el cuerpo, no a través; comprobarlo).
- Que `chart.applyOptions({ layout: { background } })` repinta también el fondo bajo la escala de precios y la de tiempo, y que el texto del eje cambia sin recrear el gráfico.
- Que `getComputedStyle` ya devuelve los valores nuevos justo después de cambiar `data-theme` (en el mismo tick, antes del efecto de `GexChart`).
- Que los colores de Daylight se leen bien sobre blanco, uno por uno (la lista de "lo demás" de las pruebas), y que las etiquetas sobre `--bg` (niveles, indicadores, dibujos, muros vivos) siguen contrastando.
- Que el script en línea de `index.html` llega igual al build (`npm run build`) que sirve la app de escritorio.

## Notas

- Al terminar: actualizar `docs/SPEC.md` (§8: la barra superior y el tema) y el `CLAUDE.md` (`index.html`, el nuevo `theme.ts`, `ThemeMenu.tsx`, `GexChart.tsx` y los tokens, `heatColor` en `liquidity.ts`, `HeatmapPrimitive`, y la lista de `npm test`).
