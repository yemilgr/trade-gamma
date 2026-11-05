# 02 — Tenencias

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tenencia**). Spec: [21 — Cuenta](../spec.md): "Tenencias (Positions)".

## Qué construir

La tabla **Positions** en el cajón, con las tenencias de la cuenta.

- **Backend**: las tenencias de acciones y opciones (portfolio) con su P&L en vivo por tenencia (`reqPnLSingle`, con el realizado del día), dentro del mensaje `account` y de `GET /api/account`. Cuidado con los campos que IB no ha rellenado (valores `1.8e308`): no pisan lo que ya había. Se reabren con IB, y con IB caído se quedan `stale`.
- **Frontend**: la tabla a la izquierda del cajón: Symbol, Qty, Cost, Mkt Value, Unrealized (%), Realized (%). Las opciones legibles (`SPY 06 Nov 26 650 C`), cantidades enteras con las cortas en negativo, ordenadas por valor de mercado de mayor a menor, `--` en lo que falte, verde y rojo solo en los P&L, cabecera fija y desplazamiento propio, números a la derecha.

## Criterios de aceptación

- [ ] `pytest`: acciones y opciones, una corta, el P&L de una tenencia que llega después de la tenencia, un `1.8e308` que no pisa el valor, una tenencia que se cierra y sale, y IB caído y de vuelta.
- [ ] vitest: el nombre legible de una opción, el orden por valor de mercado, el formato de los P&L con signo y de una cantidad corta.
- [ ] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador, con IB paper: una tenencia de acciones y una de opciones se ven con sus P&L en vivo; una cerrada desde TWS desaparece; sin tenencias, la tabla vacía con su cabecera.
- [ ] Documentación actualizada: `CLAUDE.md` y `docs/SPEC.md`.
