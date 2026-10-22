# 06 — Índices: SPX, NDX y RUT

Status: ready-for-agent
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.2 (resolución del ticker, cadena, vencimientos) y §11 (puntos 1, 3 y 6). Vocabulario: SPEC §2.

## Qué construir

SPX, NDX y RUT se cargan igual que una acción: velas, spot y perfil.

- **Trading classes.** Para cada fecha de vencimiento se fusionan las trading classes de ese índice: SPX con SPXW, NDX con NDXP, RUT con RUTW.
- **Mensuales AM-settled.** El día en que vence uno, esa serie se excluye y la fecha se queda solo con la serie PM.
- **Permisos de datos.** Si la cuenta no tiene permisos para los datos del índice, la UI lo dice claramente.

## Criterios de aceptación

- [ ] `SPX` se resuelve como índice de CBOE, `NDX` de NASDAQ y `RUT` de RUSSELL. Cualquier otro ticker sigue siendo una acción o un ETF.
- [ ] Las trading classes se fusionan por fecha de vencimiento.
- [ ] La serie AM se excluye el día de su vencimiento. Se deja anotado en el ticket, bajo `## Comments`, cómo indica IB el último día de negociación (§11.3).
- [ ] Sin permisos de datos del índice se muestra un error claro (§11.1).
- [ ] Las velas y el horario regular de los índices funcionan (§11.6).
- [ ] Hay tests de la resolución, la fusión de trading classes y la exclusión de la serie AM.
- [ ] Comprobación manual: SPX carga y sus barras cuadran con la cadena de opciones en TWS.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
