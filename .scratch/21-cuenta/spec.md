# 21 · Cuenta

Un cajón desplegable en la parte baja de la app con la cuenta de brokeraje de IB: su número, su saldo y, dentro, las tablas de las **tenencias** y las **órdenes activas**. Modelado en el tablero de trade-kit. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**cuenta**, **tenencia**, **orden activa**). Decisión: [ADR 0003](../../docs/adr/0003-account-is-read-only-and-not-recorded.md).

## Problema

Para operar con el mapa de gamma hay que mirar la cuenta en otra aplicación (trade-kit, TWS). El saldo, lo que se tiene abierto y las órdenes puestas no están a la vista junto al gráfico.

## Solución

Un cajón de toda la app, bajo la disposición y a todo su ancho. Solo lee: no cierra, cancela ni envía nada.

- **Cerrado**: una franja de una línea, `Account DUN815011 · Net Liq $2,576 · P&L +$0.00` (`--` mientras IB no mande el P&L), con el distintivo PAPER / LIVE y un botón para abrirlo; con IB o el backend caídos, el sufijo `stale`. Cerrado por defecto la primera vez.
- **Abierto**: la cabecera de la cuenta y, debajo, **Positions** y **Open orders** lado a lado.
- **⌥A / Alt+A** (`ACCOUNT`, por `event.code`, ⌥A escribe `å`) lo abre y lo cierra; nada con un diálogo abierto.
- Su altura se arrastra desde el borde superior, con tope del 50 % de la ventana, y un mínimo que deja ver la cabecera y una fila. Abierto o cerrado y la altura van a `localStorage` (`trade-gamma.account`); una altura guardada que ya no cabe se ajusta al abrir.
- Sigue visible con un gráfico maximizado (⌥Enter): es de toda la app, no de un gráfico.
- Cada tabla se desplaza sola con la cabecera fija. Números a la derecha, texto a la izquierda.
- Todo en inglés (ADR 0001), `en-US`, con los tokens del tema (`--positive` / `--negative` solo en los P&L), sin colores propios.

## Cabecera

Cuenta, modo, Net Liq, Cash, Buying Power y P&L del día (importe y % sobre el equity del inicio del día).

- La cuenta es la primera de las administradas, sin selector; con más de una, un aviso en el cajón.
- Modo `PAPER` (número con prefijo `DU`) o `LIVE`: un distintivo neutro y uno de aviso.
- Un valor que IB no manda es `--`, nunca `$0`. Los saldos salen de los tags de TWS o de Gateway (`$LEDGER-…`).
- Sin LOSS LIMIT (es una regla de riesgo de trade-kit) ni estado de IB (ya está en la barra superior).
- Importes `$2,576`; P&L con signo y dos decimales, `+$0.00 (0.00%)`.

## Tenencias (Positions)

- Symbol, Qty, Cost, Mkt Value, Unrealized (%), Realized (%), de acciones y de opciones. Las opciones, legibles: `SPY 06 Nov 26 650 C`.
- El P&L en vivo de IB, por tenencia (`reqPnLSingle`); el realizado, el del día.
- Cantidades enteras, las cortas con signo negativo. Ordenadas por valor de mercado, de mayor a menor.

## Órdenes activas (Open orders)

- Symbol, Side, Qty, Type, Price (límite y/o stop), TIF, Status.
- De todas las aplicaciones de la cuenta (`reqAllOpenOrders`), no solo las de este client id.
- Solo las vivas (`Submitted`, `PreSubmitted`, `PendingSubmit`): una cancelada o ejecutada sale de la tabla. De la más reciente a la más antigua. Sin columna de hora. Las hijas de un bracket (stop, target) son filas normales.

## Clic en una fila

Una tenencia o una orden carga su subyacente en el gráfico activo (`SPY 06 Nov 26 650 C` carga `SPY`), como elegirlo en el lanzador. Un valor que no se resuelve como ticker (un futuro) no hace nada.

## Datos

- El backend mantiene las suscripciones de cuenta (valores, P&L, tenencias, órdenes) mientras IB está conectado, solo en memoria: nada a SQLite ni a los logs más allá de avisos (ADR 0003). La conexión sigue en `readonly=True`.
- `/ws` envía un mensaje `account` (cabecera, tenencias y órdenes) a quien lo pide con `{"type": "watch_account"}` (la página, al abrir el socket, así los demás clientes no lo reciben), al momento y en cada cambio, agrupado a uno por segundo como mucho. `GET /api/account` sirve el último estado al abrir la página; sin estado todavía, un 503 `{"error"}`.
- **IB caído**: el último estado visto, marcado `stale`. Tras reiniciar el backend, vacío hasta que IB responda.
- **IB conectado sin cuentas o sin permiso**: el cajón (y la franja) dicen `Account data unavailable`, sin tablas, y el backend lo registra una vez por conexión (WARNING). Los gráficos no se ven afectados.
- Un campo suelto que IB no manda: `--`, con un WARNING una vez por conexión que nombra lo que falta.
- Con el mercado cerrado no cambia nada: la cuenta es la que IB da. IB no manda ningún P&L del día (`reqPnL`, `dailyPnL` queda `nan`) con el mercado cerrado y sin posiciones, y entonces es `--` (trade-kit lo da por 0): pendiente de decidir si una cuenta sin posiciones lo muestra como `+$0.00`.

## Fuera de alcance

- Dibujar tenencias u órdenes sobre el gráfico (líneas de entrada, stop, target): otra especificación.
- Cerrar, cancelar o enviar desde el cajón.
- Historial de saldo, P&L, tenencias u órdenes.
- Selector de cuenta; ocultar los importes.

## Implementación

- **Backend**: `account.py`, el estado en memoria y las suscripciones de ib_async a la cuenta, que `Subscriptions` reabre cuando IB vuelve (`resubscribe()`) y que se marcan `stale` al caer (`IBConnection.on_status`). `api.py`: `GET /api/account` y el mensaje `account` de `/ws` (un `dict`, como los otros mensajes; sin pydantic).
- **Frontend**: `account.ts` (el modelo y sus formatos, puro, con vitest), `tickerData.ts` / `ws.ts` (`receive` del mensaje `account`; es de la app, no de un ticker), `components/AccountDrawer.tsx`, `shortcut.ts` (`ACCOUNT`) y `components/ShortcutsHelp.tsx`.
- **Tests**: ib_async falso en `tests/conftest.py` para los valores, el P&L, las tenencias y las órdenes de varias aplicaciones; vitest de los formatos, el orden y el tope de altura.
- **Documentación**: `CLAUDE.md` (arquitectura y `npm test`), `docs/SPEC.md`, `GLOSSARY.md` (ya).
