# 01 — Cajón y cabecera de la cuenta

Status: ready-for-agent

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**cuenta**). Spec: [21 — Cuenta](../spec.md): "Solución", "Cabecera" y "Datos". Decisión: [ADR 0003](../../../docs/adr/0003-account-is-read-only-and-not-recorded.md).

## Qué construir

El cajón de la cuenta con su cabecera, de punta a punta: el backend que lee la cuenta de IB y el cajón que la muestra. Aún sin tablas.

- **Backend** (`account.py`, `models.py`, `api.py`): la cuenta (la primera de las administradas), su modo (`DU…` es paper), Net Liq, Cash, Buying Power y el P&L del día con su %, de `accountValues` (tags de TWS y de Gateway) y `reqPnL`, solo en memoria. `GET /api/account` (503 `{"error"}` sin estado) y el mensaje `account` por `/ws`, al conectar y en cada cambio, a uno por segundo como mucho. `Subscriptions.resubscribe()` la reabre cuando IB vuelve; con IB caído, el último estado con `stale`.
- **Estados sin datos**: IB conectado sin cuentas o sin permiso, `Account data unavailable`; un campo que IB no manda, `--` y un WARNING por conexión que lo nombra; con más de una cuenta, un aviso.
- **Frontend**: `account.ts` (modelo y formatos), el mensaje `account` en `ws.ts` / `App`, `components/AccountDrawer.tsx` bajo la disposición, a todo su ancho: franja cerrada de una línea y abierta con la cabecera; también visible con un gráfico maximizado. Cerrado la primera vez.
- **Altura y memoria**: arrastrable desde el borde superior, con tope del 50 % de la ventana y un mínimo; abierto o cerrado y la altura en `localStorage` (`trade-gamma.account`), ajustada al abrir si ya no cabe.
- **Teclado**: `ACCOUNT` (⌥A, por `event.code`) en `SHORTCUTS` y en la ayuda.

## Criterios de aceptación

- [ ] `pytest` con el ib_async falso: la cuenta, el modo paper y live, los tags de Gateway, un valor ausente (`--` y un solo WARNING por conexión), sin cuentas, con dos cuentas, IB caído (`stale`) y de vuelta, y que nada se escribe en SQLite.
- [ ] `pytest` de la API: `GET /api/account` con y sin estado (503), y el mensaje `account` al conectar y en un cambio, sin pasar de uno por segundo.
- [ ] vitest de los formatos (`$2,576`, `+$0.00 (0.00%)`, `--`), del tope de altura y de la altura guardada que ya no cabe, y de `ACCOUNT` por `event.code`.
- [ ] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador, con IB paper:
  - cerrado y abierto con el botón y con ⌥A; ⌥A no hace nada con un diálogo abierto;
  - la altura se arrastra, topa en la mitad de la ventana y sobrevive a una recarga;
  - con un gráfico maximizado el cajón sigue visible;
  - con IB parado, el último estado marcado `stale`; al volver, se actualiza;
  - los seis temas legibles.
- [ ] Documentación actualizada: `CLAUDE.md` (arquitectura, `npm test`) y `docs/SPEC.md`.
