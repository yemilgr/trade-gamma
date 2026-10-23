# 07 — Ciclo continuo en vivo

Status: resolved
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §6, §7.2 (horario y recalificación de strikes), §7.4 y §7.8 (mensaje `profile` y `market` en `/api/health` y en `status`). Vocabulario: SPEC §2.

## Qué construir

- **Refresco automático.** Mientras tienes un ticker abierto (un ticker activo), su perfil se refresca solo cada `GEX_CYCLE_SECONDS` durante el horario regular. Llega por WebSocket sin recargar la página, y se actualizan las barras, los niveles y la zero gamma.
- **Fuera de horario**, el ciclo no corre.
- **Recalificación.** Si el spot se acerca al borde de la banda de strikes ya calificados, se vuelven a calificar.
- **Estado del mercado.** `/api/health` y el mensaje `status` indican si el mercado está abierto.

La watchlist y la grabación son del ticket 08.

## Criterios de aceptación

- [x] El horario regular se obtiene del `liquidHours` del subyacente, así que tiene en cuenta festivos y medias sesiones.
- [x] Un ticker es activo mientras tenga al menos un cliente WebSocket suscrito, y sale del ciclo cuando no le queda ninguno.
- [x] Los tickers del ciclo se procesan uno detrás de otro. Si un ciclo dura más que su periodo, el siguiente empieza en cuanto termina y se registra un WARNING.
- [x] Después de cada foto se envía un mensaje `profile` a los suscriptores de ese ticker.
- [x] Los strikes se recalifican cuando el spot se acerca al borde de la banda.
- [x] `market` (`open` / `closed`) aparece en `/api/health` y en el mensaje `status`.
- [x] Hay tests con el IB falso y un reloj controlado que cubren el periodo del ciclo, el caso en que un ciclo se alarga, el horario regular y la entrada y salida de tickers activos.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Hecho. Mientras un ticker tiene un cliente WebSocket, en su horario regular su perfil llega solo cada `GEX_CYCLE_SECONDS` como mensaje `profile`, y la UI cambia las barras, los niveles y la zero gamma sin recargar. `/api/health` y el mensaje `status` llevan `market`.
  - **Horario regular.** Sale del `liquidHours` de los `ContractDetails` del subyacente (`Contracts.in_regular_hours`), pedidos una vez por sesión. IB lo escribe así para SPY: `20261022:0930-20261022:1600;20261023:0930-20261023:1600;20261024:CLOSED;…`, unos 6 días alrededor de hoy, en `US/Eastern`, y `ContractDetails.liquidSessions()` de `ib_async` ya lo convierte en sesiones con zona horaria. El de los índices sigue sin poderse ver: TWS no responde a sus `ContractDetails` (ticket 06).
  - **El ciclo** (`scheduler.py`) arranca y para con la app.
    - Cada ticker activo pasa uno detrás de otro, y solo en su horario regular.
    - Si un ciclo se alarga más que su periodo, el siguiente empieza en cuanto termina y se registra un WARNING.
    - Si IB falla con un ticker (sin precio, sin permisos, desconectado), se registra un WARNING y siguen los demás.
  - **Un ticker que se queda sin clientes no retiene el ciclo** (decidido con el usuario). El ciclo espera su foto mientras tenga algún cliente; si se va el último, deja de esperarla y sigue. La foto sigue para quien más la haya pedido. Pasaría con SPX hoy: TWS no responde, y al cambiar a SPY el ciclo seguiría colgado.
  - **Mercado** (decidido con el usuario): `market` es el horario regular de SPY. Todos los tickers que se perfilan tienen el de NYSE. Se comprueba al arrancar y al empezar cada ciclo, así que cambia como mucho `GEX_CYCLE_SECONDS` después de la apertura o el cierre, y cada cambio se envía en un `status`. Si IB no puede decirlo (desconectado), se queda como estaba.
  - **Recalificación.** En cuanto la ventana del spot se sale de la banda de strikes ya calificados, se pide una banda nueva alrededor del spot. Antes, la ventana se cortaba en el borde de la banda; el test que lo fijaba ahora mueve el spot dentro de la banda.
  - **Tests escritos primero**, en las costuras acordadas con el usuario:
    - `Contracts`: el horario (antes de abrir, la apertura, el último minuto, el cierre, media sesión y un día `CLOSED`), una petición por sesión, y la recalificación.
    - `Scheduler`, con un reloj controlado (`Clock` en `conftest.py`): el perfil a los suscriptores de cada ticker, nada fuera de horario, la entrada y salida de tickers activos, dejar de esperar a uno que se queda sin clientes, el periodo, el ciclo que se alarga y un ticker con el que falla IB. La entrada y salida pasó sin cambiar código, porque los activos salen de las suscripciones.
    - API: `market` en `/api/health` y en el `status`, el `status` nuevo al cerrar el mercado, y el `profile` hasta un cliente de `/ws`. Este último pasó sin cambiar código, porque el cableado ya estaba hecho.
  - **El IB falso** responde a los `ContractDetails` de un subyacente con el `liquidHours` que pone el test, y puede no responder nunca sobre los contratos de un símbolo, como TWS con los índices.
  - **Comprobado en el navegador** (Playwright), con `/ws` simulado porque el mercado estaba cerrado: un mensaje `profile` cambia los niveles de `765 / 760` (el del REST) a `770 / 758` sin recargar.

  **No se pudo ver en horario regular:** a las 05:40 ET el mercado estaba cerrado, así que el ciclo no corrió contra TWS.

  **Para más adelante:** una vez, con la ventana del navegador a 1280×1352, las velas pasaron del eje central. A 1280×720 salieron bien. Parece lo mismo que el ticket 05 no pudo reproducir: no tiene que ver con el perfil en vivo.
