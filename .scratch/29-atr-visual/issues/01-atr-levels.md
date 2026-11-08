# 01 — ATR levels: cierre anterior y niveles de ATR en la última sesión

Status: ready-for-agent

Spec: [`../spec.md`](../spec.md). Un solo ticket, de punta a punta, en frontend.

## Qué hay que hacer

TDD sobre las funciones puras y luego lo visible, en este orden:

1. `dailyBars`, `atr`, `atrLevels`, `atrLabel` y `atrVsExpectedMove` en `indicators.ts`, con sus casos en `indicators.test.ts` (ver "Decisiones de pruebas" del spec), rojo primero.
2. El indicador `atr` en `INDICATORS` con su aviso `needs 15 sessions`, resumen `ATR` e `IndicatorLayers`.
3. `ChartConfig.atrPercents` (`atrPercentsOf`, los cuatro por defecto, en `SYNC_FIELDS.indicators`) con sus pruebas en `layout.test.ts`.
4. Dibujo en `IndicatorsPrimitive` (`PC` continua, niveles punteados, etiquetas del eje) y paso de los porcentajes desde `GexChart`.
5. Fila del menú con los botones `25 50 75 100`.
6. Chip `ATR … · EM … (…% of ATR)` en `Legend.tsx`, con el ATR de `GexChart` y el EM del perfil en `ChartView`.
7. `--indicator-atr` en todos los temas, con el contraste revisado en los claros.
8. `CLAUDE.md`, `docs/SPEC.md` si lista los indicadores, y el punto de `TODO.md`.

## Hecho cuando

- Las 16 historias del spec se cumplen; `npm test`, `npm run typecheck` y `npm run lint` pasan.
- Comprobado a mano con `/run`: en vivo y en una sesión pasada, en 5 m y en 1 h (mismos niveles), con menos de 15 sesiones cargadas (ajuste de historial bajo), en SPX y con el chip junto a las líneas del EM.
