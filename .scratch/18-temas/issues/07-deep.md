# 07 — Deep: velas verde neón y moradas sobre casi negro

Status: resolved
Blocked by: 06

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **mapa de liquidez**). Spec: [18 — Temas](../spec.md): "Catálogo", "Tokens".

## Qué construir

- **Deep** en `THEMES`, tras Pastel, con `DARK_RAMP`, y su bloque `[data-theme='deep']` en `index.css`.
- De la paleta DeepCharts de TradingView: fondo `#0d0d0d`, vela alcista `#03d600` y bajista `#5c2698`, mechas y bordes `#808080`, texto de escalas `#b2b5be`, sin rejilla. Volumen en los colores de las velas; lo que tiene significado, el de Midnight.
- Sin token de cruz (crosshair): no lo hay en el código.

## Criterios de aceptación

- [x] Deep en el desplegable **theme**, con su muestra.
- [x] Su id en el script de `index.html`.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `docs/SPEC.md` (§8), `docs/ARCHITECTURE.md` y `README.md` al día.
