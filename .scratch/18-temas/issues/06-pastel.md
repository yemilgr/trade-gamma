# 06 — Pastel: velas azul y rosa sobre blanco

Status: resolved
Blocked by: 05

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **mapa de liquidez**, **dibujo**). Spec: [18 — Temas](../spec.md): "Catálogo", "Tokens".

## Qué construir

- **Pastel** en `THEMES`, tras Sora, con `LIGHT_RAMP`, y su bloque `[data-theme='pastel']` en `index.css` con **todos** los tokens y `color-scheme: light`.
- De una captura de TradingView (XLE, 1D), colores tomados de sus píxeles: fondo `#ffffff`, sin rejilla, vela alcista `#89b8f5` y bajista `#ec87a8`, rellenas, mechas y bordes `#414141`, marca de agua `#eaeaea` (negro al 8 %).
- Volumen y posiciones en el azul y rosa de las velas, como Daylight con su verde y rojo. Las barras del GEX y el resto de lo que tiene significado, los de Daylight: una barra VOL azul se confundiría con las de OI (`#2962ff`).

## Criterios de aceptación

- [x] Pastel en el desplegable **theme**, con su muestra.
- [x] Su id en el script de `index.html` (se aplica antes de pintar).
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `docs/SPEC.md` (§8) y `CLAUDE.md` al día.

## Answer

Pastel en `THEMES` con `LIGHT_RAMP`, su bloque en `index.css` y su id en `index.html`; prueba en `theme.test.ts` (orden, nombre, rampa, fondo, cuerpos y mechas y bordes `#414141`). Comprobado con Playwright contra Vite: `data-theme` puesto antes de pintar, fondo blanco, velas azul y rosa con mecha y borde oscuros, volumen, barras de OI, niveles y etiquetas, movimiento esperado, SPOT, VWAP y SMA 200, una línea de tendencia y una posición (objetivo azul, stop rosa), marca de agua, barra superior y la muestra del desplegable. Sin comprobar a ojo: burbujas, mapa, VOL, diálogos.
