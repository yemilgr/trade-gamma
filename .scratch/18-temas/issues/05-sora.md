# 05 — Sora: un tema claro de una paleta de TradingView

Status: resolved
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **mapa de liquidez**, **dibujo**). Spec: [18 — Temas](../spec.md): "Catálogo", "Tokens".

## Qué construir

- **Sora** en `THEMES`, tras Daylight, con la rampa de Daylight (ahora `LIGHT_RAMP`, compartida), y su bloque `[data-theme='sora']` en `index.css` con **todos** los tokens y `color-scheme: light`.
- De la paleta: fondo `#f1f1f1`, vela alcista `#d0d4de` al 71 %, bajista `#616e8d` al 71 %, mechas y bordes `#000000`, objetivo de las posiciones `#5575be` al 19 %, stop `#596685` al 17 %. Sin rejilla.
- Lo que la paleta no da: panel, borde y textos sobre el gris; volumen en pizarra (como el monocromo de Mono); `--drawing-line` oscura; `--selected` un tinte del azul del objetivo; el resto de lo que tiene significado (barras, burbujas, zonas, SPOT, zero gamma, indicadores) el de Daylight.

## Criterios de aceptación

- [x] Sora en el desplegable **theme**, con su muestra (velas claras y pizarra con borde negro).
- [x] Se aplica antes de pintar tras recargar (su id en el script de `index.html`).
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `docs/SPEC.md` (§8) y `CLAUDE.md` al día.

## Answer

Sora en `THEMES` con `LIGHT_RAMP` (la de Daylight, sacada a una constante), su bloque en `index.css` y su id en `index.html`; prueba en `theme.test.ts` (nombre, rampa, fondo, cuerpos al 71 % y mechas y bordes negros). Las posiciones toman el azul y el pizarra de la paleta en vez del verde y rojo: TP y SL ya los distinguen sus etiquetas. Comprobado con Playwright contra Vite: fondo, velas, volumen, barras de OI, niveles y etiquetas, movimiento esperado, SPOT, VWAP y SMA 200, línea entre sesiones, marca de agua, barra superior y la muestra del desplegable. Sin comprobar a ojo: posiciones (dibujar una la guarda en el `Store`), burbujas, mapa, VOL, diálogos.
