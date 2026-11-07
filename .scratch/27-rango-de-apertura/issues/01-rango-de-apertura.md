# 01 — Opening range: ORH / ORL de los primeros 5, 15 o 30 minutos

Status: ready-for-agent

Spec: [`../spec.md`](../spec.md). Un solo ticket, de punta a punta, en frontend.

## Qué hay que hacer

TDD sobre la función pura y luego lo visible, en este orden:

1. `openingRange(candles, minutes, interval)` en `indicators.ts` y sus casos en `indicators.test.ts` (ver "Decisiones de pruebas" del spec), rojo primero.
2. El indicador `openingRange` en `INDICATORS` con sus avisos, `lower`, resumen `OR 15` y `IndicatorLayers`.
3. `ChartConfig.orMinutes` (`orMinutesOf`, por defecto 15, en `SYNC_FIELDS.indicators`) con sus pruebas en `layout.test.ts`.
4. Dibujo en `IndicatorsPrimitive` (líneas `[6, 4]`, etiquetas del eje) y paso de la duración desde `GexChart`.
5. Fila del menú con el selector `5 15 30`.
6. `--indicator-or` en todos los temas, con el contraste revisado en los claros.
7. `CLAUDE.md` y, si lista los indicadores, `docs/SPEC.md`.

## Hecho cuando

- Las 17 historias del spec se cumplen; `npm test`, `npm run typecheck` y `npm run lint` pasan.
- Comprobado a mano con `/run`: en vivo y en una sesión pasada, con velas de 5 min (N = 15 y 30), con un intervalo que no divide y en SPX.
