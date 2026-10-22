# 05 — Tooltip y calidad de datos

Status: ready-for-agent
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.3 (paso 4), §7.5 (Black-Scholes), §7.8 (`strikes`, `discarded`) y §8.2 (tooltip y avisos). Vocabulario: SPEC §2.

## Qué construir

- **Tooltip.** Al pasar el ratón por una barra aparece un tooltip con:
  - el strike;
  - el GEX neto, el de calls y el de puts, en $M;
  - el volumen y el OI de la call y de la put;
  - la IV de la call y de la put.
- **Gamma con Black-Scholes.** Los contratos sin gamma de IB pero con IV entran en el perfil con la gamma calculada por Black-Scholes.
- **Descartados.** Los contratos que no tienen ni gamma ni IV se descartan, y la UI muestra "descartados: N".

## Criterios de aceptación

- [ ] La IV sale de `modelGreeks.impliedVol`; si no hay, de la media de `bidGreeks` y `askGreeks`.
- [ ] Black-Scholes, con los tests escritos primero:
  - coincide con un valor conocido;
  - T tiene un mínimo de 1 minuto;
  - el vencimiento es a las 16:00 ET en las series PM y a las 09:30 ET en las AM.
- [ ] Cada contrato lleva `gamma_source` (`ib` o `bs`).
- [ ] El perfil incluye `strikes` (volumen, OI e IV de la call y de la put) y `discarded`.
- [ ] El tooltip muestra los importes en $M.
- [ ] El aviso de descartados solo aparece si N > 0.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
