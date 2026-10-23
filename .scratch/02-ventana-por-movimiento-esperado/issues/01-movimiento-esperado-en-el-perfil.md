# 01 — Movimiento esperado en el perfil

Status: resolved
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

- [x] Tests escritos primero (TDD) en `gex`:
  - un valor conocido de `S · IV · √T`;
  - la IV_ATM se interpola entre los dos strikes que rodean al spot, y la de cada strike es la media de su call, su put y sus trading classes;
  - si uno de los dos strikes no tiene IV, se usa la del otro; si no la tiene ninguno, o el vencimiento no tiene filas, el resultado es `null`;
  - T mínima de 6,5 h: un 0DTE a las 15:30 ET da el mismo EM que a las 09:30 con la misma IV;
  - T llega a las 16:00 ET del día del vencimiento, también si el vencimiento tiene una serie AM.
- [x] El perfil trae `expected_move` en cada vencimiento, también al leer una foto grabada (test de `api` o `store`).
- [x] `frontend/src/types.ts` tiene el campo nuevo.
- [x] Documentación actualizada:
  - `docs/SPEC.md` §7.5 (movimiento esperado) y §7.8 (el JSON del perfil);
  - la línea de `gex.py` en `CLAUDE.md`.
- [x] En `## Comments` se anota el EM que da una foto real de SPY, junto al precio del straddle ATM de ese momento como referencia (el straddle ≈ 0,8 EM).
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (ticket 01): Hecho. `gex.expected_move(snapshot, expiration)` calcula `S × IV_ATM × √T` (§7.5), y `gex.profile` lo pone como `expected_move` en cada entrada de `expirations`; como se calcula al leer, las fotos ya grabadas también lo traen (test en `test_store.py`). Si el spot cae fuera de los strikes del vencimiento (todos por encima o por debajo), se usa la IV del único strike que lo rodea. `frontend/src/types.ts`, `docs/SPEC.md` §7.5 y §7.8 y `CLAUDE.md` actualizados. Pasan `uv run pytest` (193), `npm run typecheck` y eslint.
  - **EM de una foto real de SPY** (id 6, 23 oct 09:30:19 ET, spot 760,01, live): 0DTE ±3,92 (IV ATM 18,9 %) y 3DTE ±9,95 (13,8 %), igual que en el §2 de la spec. Straddle 760 de referencia, punto medio de la vela de 1 min de las 09:30 ET pedida a TWS después (las fotos no graban precios): 0DTE 4,68 y 3DTE ≈ 8,06.
  - **El 3DTE cuadra:** 8,06 ≈ 0,81 EM.
  - **El 0DTE no:** 4,68 ≈ 1,19 EM, no 0,8. La IV que da IB para un 0DTE en la apertura parece contar T hasta la medianoche: con 14,5 h (09:30 → 24:00), `0,8 × S × IV × √T` da 4,675, justo el straddle. Con nuestra T de 6,5 h, el EM del 0DTE en la apertura sale ≈ 0,67 veces el que descuenta el straddle. Habría que tenerlo en cuenta en el 02 (la ventana del 0DTE puede quedar estrecha) o en la spec. No lo he cambiado aquí: la spec fija T hasta las 16:00 ET.
  - **Sin comprobar con IB real en horario regular:** el `expected_move` de los mensajes `profile` de un ciclo en vivo. Sale del mismo `gex.profile`, pero con el mercado cerrado no lo he visto llegar.
