# 01 — Movimiento esperado en el perfil

Status: ready-for-agent
Blocked by: —

Spec: [spec.md](../spec.md), §4.1 (cálculo) y §4.3 (perfil). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

Se calcula el movimiento esperado (EM) de cada vencimiento de una foto, y el perfil lo lleva:

- **Cálculo.** `EM = S × IV_ATM × √T`, puro, en `gex`:
  - la IV_ATM se interpola entre los dos strikes que rodean al spot;
  - la IV de cada strike es la media de las de sus contratos;
  - T va hasta las 16:00 ET del día del vencimiento, y nunca es menor que 6,5 h.
- **Perfil.** Cada entrada de `expirations` de `GET /api/profile/{symbol}` y de los mensajes `profile` trae `expected_move`, en dólares, o `null` si no hay IV ATM.
- **Fotos grabadas.** Como se calcula al leer, también las ya grabadas traen su EM.

Este ticket todavía no cambia qué strikes se piden: eso es el 02. Tampoco dibuja nada: eso es el 03.

## Criterios de aceptación

- [ ] Tests escritos primero (TDD) en `gex`:
  - un valor conocido de `S · IV · √T`;
  - la IV_ATM se interpola entre los dos strikes que rodean al spot, y la de cada strike es la media de su call, su put y sus trading classes;
  - si uno de los dos strikes no tiene IV, se usa la del otro; si no la tiene ninguno, o el vencimiento no tiene filas, el resultado es `null`;
  - T mínima de 6,5 h: un 0DTE a las 15:30 ET da el mismo EM que a las 09:30 con la misma IV;
  - T llega a las 16:00 ET del día del vencimiento, también si el vencimiento tiene una serie AM.
- [ ] El perfil trae `expected_move` en cada vencimiento, también al leer una foto grabada (test de `api` o `store`).
- [ ] `frontend/src/types.ts` tiene el campo nuevo.
- [ ] Documentación actualizada:
  - `docs/SPEC.md` §7.5 (movimiento esperado) y §7.8 (el JSON del perfil);
  - la línea de `gex.py` en `CLAUDE.md`.
- [ ] En `## Comments` se anota el EM que da una foto real de SPY, junto al precio del straddle ATM de ese momento como referencia (el straddle ≈ 0,8 EM).
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments
