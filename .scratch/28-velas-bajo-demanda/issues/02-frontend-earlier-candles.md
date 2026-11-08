# 02 — Frontend: cargar velas anteriores al llegar al borde

Status: ready-for-agent
Spec: [`../spec.md`](../spec.md) (sección Frontend y Decisiones de pruebas)

`earlier.ts` + `earlier.test.ts`, `fetchCandles` con `before` y fin (contrato del ticket 01: 200 + `X-Candles-End`), `ChartView`, `GexChart`, `Legend`. Se puede construir contra el contrato sin esperar al backend. Actualizar `CLAUDE.md` (`ChartView`, `GexChart`, `Legend`, `earlier.ts`), `docs/SPEC.md` si habla de la historia, y quitar la entrada de `TODO.md`.

Blocked by: none (la prueba manual necesita el 01)
