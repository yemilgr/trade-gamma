# 02 — Frontend: franja, ajuste y shortcut del premarket

Status: ready-for-agent
Spec: [`../spec.md`](../spec.md) (sección Frontend y Decisiones de pruebas)

`premarket.ts` + `premarket.test.ts`, `PremarketPrimitive` y `--premarket-bg` en `theme.ts`, entrada del ajuste en `settings.ts`, `PREMARKET` (Alt+Shift+E) en `shortcut.ts`, indicadores sobre `regularCandles`, volumen sin RVOL, y el aviso de `X-Premarket-Error` en `Legend`. Se puede construir contra el contrato sin esperar al backend. Actualizar `docs/ARCHITECTURE.md` y `TODO.md`.

Blocked by: none (la prueba manual necesita el 01)
