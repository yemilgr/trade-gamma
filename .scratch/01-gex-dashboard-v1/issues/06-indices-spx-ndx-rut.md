# 06 — Índices: SPX, NDX y RUT

Status: resolved
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.2 (resolución del ticker, cadena, vencimientos) y §11 (puntos 1, 3 y 6). Vocabulario: SPEC §2.

## Qué construir

SPX, NDX y RUT se cargan igual que una acción: velas, spot y perfil.

- **Trading classes.** Para cada fecha de vencimiento se fusionan las trading classes de ese índice: SPX con SPXW, NDX con NDXP, RUT con RUTW.
- **Mensuales AM-settled.** El día en que vence uno, esa serie se excluye y la fecha se queda solo con la serie PM.
- **Permisos de datos.** Si la cuenta no tiene permisos para los datos del índice, la UI lo dice claramente.

## Criterios de aceptación

- [x] `SPX` se resuelve como índice de CBOE, `NDX` de NASDAQ y `RUT` de RUSSELL. Cualquier otro ticker sigue siendo una acción o un ETF.
- [x] Las trading classes se fusionan por fecha de vencimiento.
- [x] La serie AM se excluye el día de su vencimiento. Se deja anotado en el ticket, bajo `## Comments`, cómo indica IB el último día de negociación (§11.3).
- [x] Sin permisos de datos del índice se muestra un error claro (§11.1).
- [ ] Las velas y el horario regular de los índices funcionan (§11.6).
- [x] Hay tests de la resolución, la fusión de trading classes y la exclusión de la serie AM.
- [ ] Comprobación manual: SPX carga y sus barras cuadran con la cadena de opciones en TWS.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Hecho. `SPX`, `NDX` y `RUT` se resuelven como `Index` en CBOE, NASDAQ y RUSSELL, y todo lo demás sigue siendo `Stock`. Por cada vencimiento se fusionan las dos trading classes del índice, y la serie AM se excluye el día en que vence. Si IB rechaza el precio del índice por falta de permisos, el perfil responde 403 y la UI dice "la cuenta no tiene permisos de datos de IB para este ticker", con el mensaje de IB.
  - **Cómo indica IB el último día de negociación (§11.3).** Con la fecha misma. `reqSecDefOptParams` lista los mensuales AM de SPX, NDX y RUT el jueves anterior al 3.er viernes en que vencen: `20261119` para el del 20 de noviembre, `20261217`, `20270114`… Las series PM (SPXW, NDXP, RUTW) se listan cada día en que vencen. No se pudo ver el `realExpirationDate` ni el `lastTradeTime` de los `ContractDetails` (ver más abajo).
    - Por eso, el vencimiento de una serie AM es el día siguiente a la fecha de IB (`contracts.expiration_of`). Una serie cuenta mientras se negocia, es decir, mientras la fecha de IB no es anterior a la sesión.
    - El jueves, el 0DTE es solo SPXW, y el mensual entra en el vencimiento del viernes junto al SPXW de ese día. Black-Scholes lo hace vencer a las 09:30 del viernes.
    - El viernes, el mensual ya no se negocia y el vencimiento se queda solo con SPXW.
    - Con la fecha de IB tal cual, el jueves el 0DTE llevaría el OI del mensual, y Black-Scholes lo daría por vencido desde las 09:30.
  - **Trading classes.** En un índice entran solo sus dos. SPX también lista `SPXO` en SMART, con multiplicador 100, 2 fechas y un solo strike, y se deja fuera. En las acciones y los ETFs entran todas, como antes (el `2SPY` del ticket 03 sigue igual).
  - **Permisos (§11.1).** Esta cuenta (TWS paper) no tiene datos de ningún índice: la foto del precio de SPX, NDX y RUT recibe "Error 354: Requested market data is not subscribed … Delayed market data is available. SPX S&P 500 Stock Index/TOP/ALL" y ningún precio. `spot.current_spot` lanza `NotSubscribed` ante los errores 354, 10089, 10090, 10091 y 10168 cuando no llega precio, y la API lo convierte en un 403. En la barra superior, un error largo se corta con "…" y se lee entero al pasar el ratón. Comprobado en el navegador (Playwright), con el 403 simulado y el mensaje real de IB.
  - **Velas y horario (§11.6).** Las velas históricas de SPX sí llegan sin la suscripción: 78 velas de 5 min, de 09:30 a 15:55 ET (22 oct). El `liquidHours` no se pudo ver.
  - **Tests escritos primero**, en las costuras acordadas con el usuario:
    - `Contracts.underlying`: SPX, NDX y RUT como índices.
    - `Contracts.options`: el jueves, el mensual va con la serie PM del viernes (SPX, NDX y RUT); el viernes, solo SPXW; `SPXO` se deja fuera. El del viernes pasó sin cambiar código, porque el filtro por la fecha de IB ya lo hacía. Se comprobó que falla si se filtra por el vencimiento.
    - `Chain.snapshot`: un mensual sin gamma de IB recibe la de Black-Scholes hasta las 09:30 del día siguiente a la fecha de IB (ATM, 20%, un año: 0,0198476), y un ticker sin permisos lanza `NotSubscribed` sin pedir opciones.
    - API: el 403 con el mensaje de IB.
  - **El IB falso** da a cada opción un símbolo local por trading class, como IB (SPX y SPXW comparten fechas y strikes), y puede rechazar la foto de un símbolo con el error 354.

  **No se pudo comprobar con datos reales.** El 23 oct a las 05:00 ET, TWS no respondía a ningún `reqContractDetails` de un índice ni de sus opciones: SPX, NDX, RUT, VIX y las opciones SPX, SPXW, NDX y RUT. No daba error ni datos, ni en 30 s, con todas las granjas de datos OK. Las acciones y las opciones de SPY sí respondían. Mientras pase, `/api/candles/SPX` y `/api/profile/SPX` se quedan esperando (`qualifyContracts` no tiene timeout). Además, sin la suscripción de datos del índice, el perfil de SPX acaba en el 403. Quedan pendientes la comprobación de las barras contra TWS y el `liquidHours`.

  Decisiones de la revisión de código:
  - **Corregido:**
    - El test de la fusión cubre también NDX con NDXP y RUT con RUTW, no solo SPX.
    - El comentario de `NOT_SUBSCRIBED` dice qué es cada código. Solo se ha visto el 354 (índices) y el 10089 (SPY antes de la apertura, ticket 10).
    - Nombres y estilo: docstring en `_Index`, `unqualified` en vez de `typed`, `am=` por nombre en Black-Scholes, una sola `refusal` con `nonlocal` como en `chain._batch`, `reason(error)` en el 403 como en los demás errores, y los helpers de los tests arriba del archivo.
    - El estado del ticket pasa a `ready-for-human`, no `resolved`: falta la carga de punta a punta con datos reales, que es el objetivo del ticket.
  - **No se cambia:**
    - El 403 vale para cualquier ticker, no solo para los índices. Un SPY sin permisos (el 10089 del ticket 10) también da un error claro, en vez de "IB sent no price".
    - "Ni acción ni ETF" en el 404 sigue siendo cierto: un ticker que no es SPX, NDX ni RUT solo se busca como acción.
    - `expiration_of` y `am_settled` reciben un `Contract`, que es lo que tiene la cadena. `_expiration` y `_am_settled` reciben el símbolo y la trading class, que es lo que lista `reqSecDefOptParams`.
    - El `SpotStream` de un índice sin permisos no envía nada, así que no sale la línea SPOT. El error del perfil ya explica por qué.
  - **Queda por comprobar con datos reales**, cuando TWS responda a los `ContractDetails` de los índices y la cuenta tenga sus datos:
    - Que el `lastTradeDateOrContractMonth` de los contratos de un mensual sea el jueves, como en `reqSecDefOptParams`. Si fuera el viernes, sus filas caerían en el sábado y no entrarían en el perfil.
    - Que SPX cargue y sus barras cuadren con TWS.
    - El `liquidHours` de SPX (§11.6), que usará el ticket 07.
  - **Para `/domain-modeling`:** el código y SPEC §7.2 usan "serie AM / PM", "mensual" y "trading class", que no están en el glosario (SPEC §2).
- 2026-12-15: **Cerrado por el usuario.** No dio detalle de las comprobaciones, así que las dos casillas abiertas quedan sin marcar. No consta en este ticket que se hayan visto con datos reales:
  - que las barras de SPX cuadren con la cadena de TWS;
  - el `liquidHours` de SPX (§11.6);
  - que el `lastTradeDateOrContractMonth` de los contratos de un mensual AM sea el jueves. Si fuera el viernes, sus filas caerían en el sábado y faltarían en el perfil: es lo primero que mirar si un mensual de SPX, NDX o RUT sale corto.
