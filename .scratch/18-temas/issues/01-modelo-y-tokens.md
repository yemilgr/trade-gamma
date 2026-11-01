# 01 — `theme.ts` y los tokens

Status: ready-for-agent

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **mapa de liquidez**). Spec: [18 — Temas](../spec.md): "Tokens", "Modelo", "Antes de pintar".

## Qué construir

La base de los temas, con Midnight como único tema y sin cambios visibles.

- **Tokens** (`index.css`): el bloque de hoy pasa a `:root, [data-theme='midnight']`. Las velas, con sus propios tokens (`--candle-up-body`, `--candle-up-border`, `--candle-up-wick` y los tres `--candle-down-…`), con los valores de hoy (`--positive` / `--negative`); `--grid` (`transparent`); las sombras y el `#fff` sueltos, a tokens. `GexChart` lee las velas y la rejilla de esos tokens (`borderVisible: true`, el borde del color del cuerpo).
- **`theme.ts`**: `ThemeId`, `THEMES` (solo `midnight` por ahora, con su `name` y su `ramp`, la de hoy), `DEFAULT_THEME`, `themeOf`, `loadTheme` / `saveTheme` (`trade-gamma.theme`, en `try/catch`) y `applyTheme`.
- **Rampa como parámetro**: `heatColor(intensity, ramp)` en `liquidity.ts`; `HeatmapPrimitive` la recibe (`setRamp`), y `GexChart` le da la del tema.
- **`index.html`**: el script en línea que pone `data-theme` en `<html>` antes de pintar, con la lista de ids.
- `App` aplica el tema guardado al empezar (`applyTheme(loadTheme())`).

## Criterios de aceptación

- [ ] La app se ve exactamente como antes (velas, volumen, mapa, interfaz).
- [ ] vitest: `theme.test.ts` (`themeOf`, `loadTheme` / `saveTheme` con un `localStorage` que lanza, los ids de `index.html` iguales a los de `THEMES`, cada rampa de cuatro paradas con la última opaca) y `heatColor` con una rampa dada en `liquidity.test.ts`.
- [ ] Comprobado que la rejilla acepta `transparent` (o, si no, `visible: false`), y que el script en línea está en el build (`npm run build`).
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] `CLAUDE.md` (`theme.ts`, `index.html`, `heatColor`, `HeatmapPrimitive`, la lista de `npm test`) al día.
