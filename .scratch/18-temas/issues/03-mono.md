# 03 — Mono: velas huecas

Status: ready-for-agent
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **barras**, **burbuja**). Spec: [18 — Temas](../spec.md): "Catálogo" (Mono).

## Qué construir

- **Mono** en `THEMES` y su bloque `[data-theme='mono']` en `index.css`: fondo casi negro, panel, borde y textos del catálogo; vela alcista hueca (`--candle-up-body: transparent`, borde y mecha `#e4e4e7`), bajista rellena gris (`#6b6b73`, borde y mecha igual); volumen en blanco y gris translúcidos; sin rejilla. Lo que tiene significado, de Midnight.
- La muestra del panel, con su vela alcista hueca.

## Criterios de aceptación

- [ ] En Mono las velas alcistas son huecas, con un borde limpio, y la mecha no se ve a través del cuerpo.
- [ ] Las barras de GEX (VOL y OI), las burbujas, las zonas de la zero gamma y las posiciones conservan sus colores.
- [ ] La vela en vivo cambia de hueca a rellena (y al revés) al cruzar su apertura.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
