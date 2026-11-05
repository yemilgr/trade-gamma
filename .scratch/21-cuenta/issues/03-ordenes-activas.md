# 03 — Órdenes activas

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**orden activa**). Spec: [21 — Cuenta](../spec.md): "Órdenes activas (Open orders)". Decisión: [ADR 0003](../../../docs/adr/0003-account-is-read-only-and-not-recorded.md) (las órdenes de todas las aplicaciones).

## Qué construir

La tabla **Open orders** en el cajón, con las órdenes vivas de la cuenta, vengan de la aplicación que vengan.

- **Backend**: `reqAllOpenOrders` (no solo las de este client id: las de trade-kit y TWS), dentro del mensaje `account` y de `GET /api/account`. Solo las vivas (`Submitted`, `PreSubmitted`, `PendingSubmit`); una cancelada o ejecutada sale. De la más reciente a la más antigua. Se piden de nuevo cuando IB vuelve.
- **Frontend**: la tabla a la derecha de las tenencias: Symbol, Side, Qty, Type, Price (límite y/o stop), TIF, Status. Sin hora. Las hijas de un bracket son filas normales con su tipo. Cabecera fija y desplazamiento propio; en el cajón estrecho las dos tablas se reparten el ancho.

## Criterios de aceptación

- [ ] `pytest` con el ib_async falso: una orden de otro client id aparece; una límite, una stop y una stop-limit con su Price; un bracket (padre e hijas); una cancelada y una ejecutada que salen; el orden; y IB caído y de vuelta.
- [ ] vitest: el Price de cada tipo de orden y el orden por recencia.
- [ ] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador, con IB paper: una orden puesta desde trade-kit aparece sin tocar nada aquí, y desaparece al cancelarla; sin órdenes, la tabla vacía con su cabecera.
- [ ] Documentación actualizada: `CLAUDE.md` y `docs/SPEC.md`.
