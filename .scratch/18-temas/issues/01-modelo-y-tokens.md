# 01 — `theme.ts` y los tokens

Status: resolved

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tema**, **mapa de liquidez**). Spec: [18 — Temas](../spec.md): "Tokens", "Modelo", "Antes de pintar".

## Qué construir

La base de los temas, con Midnight como único tema y sin cambios visibles.

- **Tokens** (`index.css`): el bloque de hoy pasa a `:root, [data-theme='midnight']`. Las velas, con sus propios tokens (`--candle-up-body`, `--candle-up-border`, `--candle-up-wick` y los tres `--candle-down-…`), con los valores de hoy (`--positive` / `--negative`); `--grid` (`transparent`); las sombras y el `#fff` sueltos, a tokens. `GexChart` lee las velas y la rejilla de esos tokens (`borderVisible: true`, el borde del color del cuerpo).
- **`theme.ts`**: `ThemeId`, `THEMES` (solo `midnight` por ahora, con su `name` y su `ramp`, la de hoy), `DEFAULT_THEME`, `themeOf`, `loadTheme` / `saveTheme` (`trade-gamma.theme`, en `try/catch`) y `applyTheme`.
- **Rampa como parámetro**: `heatColor(intensity, ramp)` en `liquidity.ts`; `HeatmapPrimitive` la recibe (`setRamp`), y `GexChart` le da la del tema.
- **`index.html`**: el script en línea que pone `data-theme` en `<html>` antes de pintar, con la lista de ids.
- `App` aplica el tema guardado al empezar (`applyTheme(loadTheme())`).

## Criterios de aceptación

- [x] La app se ve exactamente como antes (velas, volumen, mapa, interfaz).
- [x] vitest: `theme.test.ts` (`themeOf`, `loadTheme` / `saveTheme` con un `localStorage` que lanza, los ids de `index.html` iguales a los de `THEMES`, cada rampa de cuatro paradas con la última opaca) y `heatColor` con una rampa dada en `liquidity.test.ts`.
- [x] Comprobado que la rejilla acepta `transparent` (o, si no, `visible: false`), y que el script en línea está en el build (`npm run build`).
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] `CLAUDE.md` (`theme.ts`, `index.html`, `heatColor`, `HeatmapPrimitive`, la lista de `npm test`) al día.

## Answer

Built `theme.ts` (Midnight only, with `themeOf`, `loadTheme` / `saveTheme`, `applyTheme`), the candle, `--grid`, shadow and `--icon-text` tokens in `index.css` (Midnight under `:root, [data-theme='midnight']`), `heatColor(intensity, ramp)` with `HeatmapPrimitive.setRamp` (`GexChart` gives it the applied theme's), the inline script in `index.html` and `applyTheme(loadTheme())` in `App`. Tests: `theme.test.ts` (the ids of `index.html` read with Vite's `?raw`), `heatColor` with a given ramp.

Verified: Lightweight Charts 5.2.1 treats `'transparent'` as a color (its `applyAlpha` special-cases it, and canvas accepts it), so `--grid: transparent` needs no `visible: false`; `npm run build` leaves the inline script in `dist/index.html`; typecheck, lint and tests pass. `LiquidityMenu`'s sample ramp uses the default theme's for now (ticket 02 makes it follow the theme).
