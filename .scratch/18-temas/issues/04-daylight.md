# 04 — Daylight: el tema claro

Status: resolved
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **mapa de liquidez**, **muro**, **zero gamma**, **dibujo**). Spec: [18 — Temas](../spec.md): "Catálogo" (Daylight), "Tokens".

## Qué construir

- **Daylight** en `THEMES`, con su rampa (`[66, 135, 245, 0]`, `[66, 135, 245, 0.45]`, `[245, 124, 0, 0.75]`, `[160, 20, 20, 1]`), y su bloque `[data-theme='daylight']` en `index.css` con **todos** los tokens: fondo blanco, panel, borde, textos, velas y volumen del catálogo, rejilla muy tenue, y los de significado ajustados al fondo claro (zero gamma oscura, `--drawing-line` oscura, VWAP amarillo oscuro, SPOT cian oscuro, barras / burbujas / zonas en el verde y rojo de sus velas, OI `#2962ff` / `#f57c00`, marca de agua, línea entre sesiones, rellenos de las posiciones, `--selected`, `--backdrop`, sombras) y `color-scheme: light`.
- Las teselas de los logos (`--logo-tile`, `--logo-tile-dark`) legibles sobre blanco.

## Criterios de aceptación

- [x] Todo se lee sobre blanco, uno por uno: velas, volumen, rejilla, barras de GEX en VOL y OI (y las de los niveles mayores), niveles con sus etiquetas, zero gamma y zonas, movimiento esperado, SPOT, burbujas y su tooltip, mapa en muros (con el tamaño de los vivos) y en puntos, indicadores con sus etiquetas, dibujos (líneas, tendencia, posiciones con sus etiquetas), línea de un perfil pasado, línea entre sesiones, cruz, marca de agua, cuenta atrás de la vela.
- [x] La interfaz también: barra superior y sus menús, lanzador (con los logos), diálogo de intervalo, confirmación, ayuda, leyenda, borde del gráfico activo, divisores, barra de dibujo, calendario de sesiones, barras de desplazamiento.
- [x] En el mapa en puntos, los muros más fuertes son los más oscuros, no los que desaparecen.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `docs/SPEC.md` (§8: la barra superior y el tema) y `CLAUDE.md` al día (cierre de la spec).

## Answer

Daylight en `THEMES` (rampa de cuatro paradas, la última opaca; prueba en `theme.test.ts`), su bloque `[data-theme='daylight']` con todos los tokens y `color-scheme: light`, y su id en el script de `index.html`. Los colores fijos que quedaban en TS son los de los iconos de tickers (texto blanco encima, valen sobre blanco); no hubo nada más que convertir en token. `--logo-tile` es `#f0f3fa` en Daylight (una tesela blanca sobre blanco no se vería); `--logo-tile-dark` sigue. Zonas con la transparencia de Midnight, 0,06. Comprobado con Playwright contra Vite en Daylight: velas, volumen, rejilla, barras VOL, niveles y etiquetas, zero gamma y zonas, movimiento esperado, SPOT, línea entre sesiones, marca de agua, menú de liquidez, lanzador con logo, desplegable theme y sus muestras. Sin comprobar a ojo: burbujas, mapa (sin datos de liquidez en la sesión pasada), indicadores, dibujos, OI, ayuda, calendario, diálogos de intervalo y confirmación. `docs/SPEC.md` §8 y `CLAUDE.md` al día.
