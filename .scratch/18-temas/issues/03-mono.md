# 03 — Mono: velas huecas

Status: resolved
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **barras**, **burbuja**). Spec: [18 — Temas](../spec.md): "Catálogo" (Mono).

## Qué construir

- **Mono** en `THEMES` y su bloque `[data-theme='mono']` en `index.css`: fondo casi negro, panel, borde y textos del catálogo; vela alcista hueca (`--candle-up-body: transparent`, borde y mecha `#e4e4e7`), bajista rellena gris (`#6b6b73`, borde y mecha igual); volumen en blanco y gris translúcidos; sin rejilla. Lo que tiene significado, de Midnight.
- La muestra del panel, con su vela alcista hueca.

## Criterios de aceptación

- [x] En Mono las velas alcistas son huecas, con un borde limpio, y la mecha no se ve a través del cuerpo.
- [x] Las barras de GEX (VOL y OI), las burbujas, las zonas de la zero gamma y las posiciones conservan sus colores.
- [x] La vela en vivo cambia de hueca a rellena (y al revés) al cruzar su apertura.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.

## Answer

Mono is in `THEMES` (Midnight's ramp), `[data-theme='mono']` in `index.css` (the catalogue's tokens: hollow up candle with `--candle-up-body: transparent`, grey filled down candle, translucent white and grey volume, no grid, meaning colours left to Midnight) and `index.html`'s id list; `theme.test.ts` checks its order, name and tokens. The six candle tokens were enough, no change in `GexChart`: Lightweight Charts draws the wick only above and below the body (`_drawWicks`), the border as an inner border and the body with `fillRect` of the transparent colour, so a hollow body is clean; each bar's colours are chosen from its open and close, so a live candle changes between hollow and filled by itself. The swatch already drew the hollow candle (ticket 02). Checked in the running app (past session SPY, Mono): clean hollow candles, no wick through them, GEX bars, zones and levels in their colours. Not checked live: a candle crossing its open in the live view (market closed), a 4-chart layout.
