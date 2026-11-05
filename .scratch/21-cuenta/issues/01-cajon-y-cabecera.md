# 01 — Cajón y cabecera de la cuenta

Status: resolved

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**cuenta**). Spec: [21 — Cuenta](../spec.md): "Solución", "Cabecera" y "Datos". Decisión: [ADR 0003](../../../docs/adr/0003-account-is-read-only-and-not-recorded.md).

## Qué construir

El cajón de la cuenta con su cabecera, de punta a punta: el backend que lee la cuenta de IB y el cajón que la muestra. Aún sin tablas.

- **Backend** (`account.py`, `models.py`, `api.py`): la cuenta (la primera de las administradas), su modo (`DU…` es paper), Net Liq, Cash, Buying Power y el P&L del día con su %, de `accountValues` (tags de TWS y de Gateway) y `reqPnL`, solo en memoria. `GET /api/account` (503 `{"error"}` sin estado) y el mensaje `account` por `/ws`, al conectar y en cada cambio, a uno por segundo como mucho. `Subscriptions.resubscribe()` la reabre cuando IB vuelve; con IB caído, el último estado con `stale`.
- **Estados sin datos**: IB conectado sin cuentas o sin permiso, `Account data unavailable`; un campo que IB no manda, `--` y un WARNING por conexión que lo nombra; con más de una cuenta, un aviso.
- **Frontend**: `account.ts` (modelo y formatos), el mensaje `account` en `ws.ts` / `App`, `components/AccountDrawer.tsx` bajo la disposición, a todo su ancho: franja cerrada de una línea y abierta con la cabecera; también visible con un gráfico maximizado. Cerrado la primera vez.
- **Altura y memoria**: arrastrable desde el borde superior, con tope del 50 % de la ventana y un mínimo; abierto o cerrado y la altura en `localStorage` (`trade-gamma.account`), ajustada al abrir si ya no cabe.
- **Teclado**: `ACCOUNT` (⌥A, por `event.code`) en `SHORTCUTS` y en la ayuda.

## Criterios de aceptación

- [x] `pytest` con el ib_async falso: la cuenta, el modo paper y live, los tags de Gateway, un valor ausente (`--` y un solo WARNING por conexión), sin cuentas, con dos cuentas, IB caído (`stale`) y de vuelta, y que nada se escribe en SQLite.
- [x] `pytest` de la API: `GET /api/account` con y sin estado (503), y el mensaje `account` al conectar y en un cambio, sin pasar de uno por segundo.
- [x] vitest de los formatos (`$2,576`, `+$0.00 (0.00%)`, `--`), del tope de altura y de la altura guardada que ya no cabe, y de `ACCOUNT` por `event.code`.
- [x] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [x] Comprobado en el navegador, con IB paper:
  - cerrado y abierto con el botón y con ⌥A; ⌥A no hace nada con un diálogo abierto;
  - la altura se arrastra, topa en la mitad de la ventana y sobrevive a una recarga;
  - con un gráfico maximizado el cajón sigue visible;
  - con IB parado, el último estado marcado `stale`; al volver, se actualiza;
  - los seis temas legibles.
- [x] Documentación actualizada: `CLAUDE.md` (arquitectura, `npm test`) y `docs/SPEC.md`.

## Comments

Implementado en la rama `spec-21-01-cajon-y-cabecera` (2026-11-05), con TDD en los seams acordados: `AccountStream` (`test_account.py`, 15 tests, con el `FakeIB` ampliado), la API (`test_api.py`, 5 tests), `account.ts` y `ACCOUNT` (vitest). Pasan los 387 tests de pytest y los 504 de vitest, con `typecheck` y `lint` limpios.

- **`watch_account`:** el cliente pide la cuenta con un mensaje propio al abrir `/ws`, en vez de recibirla siempre al conectar: así los clientes que no la quieren, y los tests de `/ws` que ya había, no reciben mensajes `account`. La página lo manda en `onopen`.
- **`models.py`:** no hizo falta un pydantic: el mensaje es un `dict` como los otros de `/ws`, y `AccountMessage` vive en `frontend/src/types.ts`.
- **P&L del día:** con el mercado cerrado y sin posiciones IB no manda ningún `pnlEvent` (comprobado con una sonda contra TWS paper: `dailyPnL=nan`), así que es `--` y no `+$0.00` como en trade-kit. Pendiente de decidir (ver la spec).
- **Un solo punto de entrada:** `AccountStream.start()` se llama cada vez que IB está conectado, también al volver (no hay `reopen`).
- **Revisión de código** (estándares y spec): una cuenta que IB no contesta en `ANSWER_SECONDS` o rechaza (sin permiso) es `Account data unavailable` con un WARNING, en vez de dejar la tarea colgada o con la excepción sin tratar (2 tests más); `BUYING_POWER_TAGS` y `_balance` quitan el duplicado de la lectura; `AccountStream.last()`; `receive_requests` en vez de `receive_subscriptions`; `toggleDrawer` y `PnlTone` en el frontend. Se dejan como están el prefijo `D` del modo paper (la convención de trade-kit: `DU…` y `DF…`), la moneda `USD` del mensaje y de Buying Power (Net Liq y Cash, en la moneda base), y que `interrupt()` envíe sin esperar al segundo.
- El cajón abierto solo tiene la cabecera: las tablas son las tareas 02 y 03.

Comprobado en el navegador (Playwright, backend y Vite de la app, contra TWS paper `DUN815011`): la franja cerrada (`Account DUN815011 · Net Liq $2,576 · P&L --` con PAPER) y el cajón abierto con ⌥A, que no hace nada con la ayuda abierta; la altura se arrastra (148 → 248), topa en 450 con la ventana de 900 y en 132, y sobrevive a una recarga; con la ventana a 400 de alto se ajusta a 200 sin reescribir lo guardado (432); con un gráfico maximizado el cajón sigue visible; con el backend parado dice `stale` y, al volver, se recupera; los seis temas dan color y fondo propios (visto Daylight). IB no se paró: la caída de IB con el backend vivo está en `pytest`.
