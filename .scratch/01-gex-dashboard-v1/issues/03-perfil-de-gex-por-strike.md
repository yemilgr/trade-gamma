# 03 — Perfil de GEX por strike, bajo demanda

Status: resolved
Blocked by: 02

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.2 (cadena, vencimientos, strikes), §7.3, §7.5 (GEX, neto por strike, barras), §7.8 (forma del perfil) y §8.2 (perfil de GEX). Vocabulario: SPEC §2.

## Qué construir

Al cargar un ticker, además de las velas aparece el perfil de GEX del 1.er vencimiento:

- Hay una barra por strike dentro de la ventana de ±`GEX_STRIKE_WINDOW_PCT` alrededor del spot.
- Las barras salen del eje vertical fijo en el centro: las positivas son verdes y van a la derecha; las negativas son rojas y van a la izquierda, por encima de las velas.
- Cada barra queda alineada con su strike en el eje de precios, también al hacer zoom o desplazarte.

El selector **barras** (VOL / OI) cambia la métrica sin pedir nada al servidor. Se piden los datos de los dos primeros vencimientos, aunque las barras solo muestren el 1.º; el 2.º lo usa el ticket 04.

El perfil se calcula una sola vez, al cargar el ticker. El refresco continuo es del ticket 07, y la gamma calculada con Black-Scholes y el contador de descartados son del ticket 05.

## Criterios de aceptación

- [x] La cadena se obtiene de `reqSecDefOptParams`, quedándose con las entradas `SMART` de multiplicador 100. Se toman las 2 primeras fechas de vencimiento iguales o posteriores a la fecha de la sesión.
- [x] Los contratos se califican una vez por sesión, en una banda de ±2 × la ventana, y se descartan los que IB no reconoce. Cada perfil usa los que caen dentro de ±la ventana del spot.
- [x] Los contratos se piden en lotes de como mucho `GEX_BATCH_SIZE`, con el tick 101. Cada lote espera hasta tener los datos completos o hasta `GEX_BATCH_TIMEOUT`, y se cancela entero antes de pedir el siguiente. Nunca hay dos lotes a la vez.
- [x] La gamma es `modelGreeks.gamma`. El volumen y el OI que no llegan cuentan como 0. Los contratos sin gamma quedan fuera de las barras.
- [x] `GET /api/profile/{symbol}` devuelve el perfil con la forma de §7.8 y las dos métricas. Los niveles mayores y la zero gamma pueden ir vacíos o `null` hasta el ticket 04.
- [x] El cálculo se desarrolla escribiendo primero los tests: signo (call positivo, put negativo), unidades en $ por 1% (fórmula de §7.5, usando el multiplicador del contrato) y neto por strike.
- [x] La longitud de cada barra se normaliza con el mayor |neto| de la foto, y su grosor es más o menos el 70% del espacio entre strikes.
- [x] Hay tests contra el IB falso que cubren el tamaño de los lotes, la cancelación entre lotes, que nunca se solapen y el timeout con datos parciales.
- [ ] Comprobación manual: en un par de strikes de SPY, la gamma, el volumen y el OI coinciden con los de la cadena de opciones en TWS.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Probado contra TWS paper (puerto 7497), con el mercado ya cerrado:
  - `GET /api/profile/SPY` trae el 0DTE y el 1DTE: unos 180 contratos en 3 lotes. La primera carga de la sesión tarda unos 15 s en el mejor caso (5 s de ContractDetails más los lotes). Fuera de horario llega a unos 30 s, porque los lotes esperan greeks que no llegan.
  - Fuera de horario IB envía el volumen y el OI, pero casi ningún greek, así que las barras salen casi vacías. Con el tipo 2, el 0DTE ya vencido trae gamma 0 y el 1DTE apenas nada. Es un dato para §11.2 y el ticket 10.
  - El gráfico se comprobó con un perfil sintético con la forma de la referencia:
    - cada barra queda alineada con su strike;
    - las positivas van a la derecha y las negativas a la izquierda, sobre las velas;
    - el grosor es de un 70% del espacio entre strikes;
    - VOL/OI cambia las barras sin pedir nada al servidor;
    - al cambiar de ticker, las barras del anterior desaparecen hasta que llega el perfil nuevo.

  **Queda por ver en horario regular:** la comprobación manual, que la gamma, el volumen y el OI de un par de strikes de SPY coincidan con la cadena de opciones de TWS. Fuera de horario IB no envía greeks.

  Decisiones tomadas al implementar, con el usuario:
  - Los contratos se califican con un `reqContractDetails` por vencimiento y trading class, en vez de uno por contrato. En SPY son unos 5 s frente a unos 9 s, y sin un "Error 200" por cada strike que no existe en ese vencimiento. SPEC §7.2 actualizada.
  - `GEX_BATCH_TIMEOUT` se cuenta desde el último dato nuevo de cualquier contrato del lote (gamma, volumen u OI), no desde la petición. `ib_async` envía como mucho 45 mensajes por segundo: contando desde la petición, en los lotes 2.º y 3.º solo 1 de los 90 contratos del 1DTE tuvo volumen y OI, y contando 6 s los tuvieron los 90. Responde a §11.5; SPEC §5, §7.3 y §11.5 actualizadas.
  - El spot del perfil sale de una foto (`reqTickers`) y no de una línea en streaming. `ib_async` guarda un solo reqId por ticker, así que una segunda línea sobre el subyacente le quitaría la suya al `SpotStream`.

  Decisiones de la revisión de código:
  - **Corregido:**
    - Los vencimientos del perfil son los de la cadena, no los que aparecen en las filas. Antes, si el 1.º no tenía ningún strike en la ventana, se mostraban las barras del 2.º como si fueran del 1.º. La `Snapshot` lleva sus `expirations`: SPEC §7.3 y tabla `snapshot` de §7.6.
    - Si IB responde con un error a los ContractDetails de un vencimiento, la banda no se guarda para la sesión y se vuelve a pedir la próxima vez. `ib_async` devuelve ese error como una lista vacía.
    - Dos fotos del mismo ticker pedidas a la vez comparten las peticiones a IB. Pasa con dos clientes, y en desarrollo porque React monta la app dos veces.
    - Unos greeks sin gamma (IB envía −2) no cuentan como dato recibido.
    - Nombres (`_fields_sent`, `_or_zero`, y `row` en los tests de `gex`), un solo `_env_number`, `_near` para filtrar strikes, el tipo `DataMode` en el frontend y algunos docstrings.
  - **No se cambia:**
    - `gex.profile` devuelve el JSON de §7.8, igual que `candles.candle` devuelve el de una vela.
    - `iso_utc` se queda en `models.py`, porque lo usan `gex` y `spot`.
    - La clase `Chain` conserva el nombre del módulo de SPEC §4.
  - **Añadido sin que el ticket lo pidiera:**
    - La escala de precios abarca todos los strikes del perfil, como en la referencia: 738–774, con las velas entre 761 y 768.
    - "cargando perfil de GEX…" mientras llega el perfil.
    - Si IB no da precio del subyacente (`NoSpot`), el perfil responde 503 `{"error"}`.
    - Un ticker sin opciones da 404 en el perfil, y la UI dice "sin opciones en IB".
  - **Para más adelante:**
    - Ticket 06: se fusionan todas las trading classes SMART de multiplicador 100. SPY también tiene `2SPY`, opciones ajustadas con multiplicador 100 en otras fechas: el día que coincida con uno de los dos primeros vencimientos, entraría en las barras.
    - Ticket 08: guardar las `expirations` en la tabla `snapshot`.
    - Un ticker abandonado a medio cargar sigue pidiendo sus lotes hasta terminar, y retrasa el siguiente.

- 2026-10-23 (debug): "Las barras de GEX nunca salen en el gráfico." Todas las pruebas fueron después de las 16:00 ET, y entonces el perfil salía sin ninguna barra (no "casi vacío"): `GET /api/profile/SPY` daba 0 barras en VOL y en OI.
  - **Causa:** con el tipo 1, fuera de horario IB envía el volumen y el OI de las opciones pero ningún greek. Ningún contrato tenía gamma, ni del 0DTE ni del 1DTE, y `gex.profile` deja fuera los que no la tienen. El gráfico dibuja bien las barras en cuanto el perfil las trae (comprobado con Playwright con un perfil real).
  - **Corregido**, adelantando una parte del ticket 10:
    - Cada lote pide sus líneas con `reqMarketDataType(2)` y vuelve al tipo 1 al cancelarlas. En horario regular el tipo 2 da los datos en vivo, y fuera de él los del cierre. La foto es `frozen` si IB marca alguna línea como congelada (`Ticker.marketDataType` 2), sin calcular el horario. `_forget` también limpia ese campo, porque `ib_async` reutiliza el `Ticker`.
    - La UI muestra "cierre" con un perfil `frozen`, y "sin datos de VOL" (u OI) cuando la métrica no tiene ninguna barra.
    - Resultado ahora, fuera de horario: 45 barras en VOL, `data_mode: frozen`.
  - **Corrige el comentario anterior:** con el tipo 2 sí llegan la gamma (los 184 contratos, 0DTE y 1DTE) y el volumen, pero nunca el OI. Las barras OI salen vacías fuera de horario. SPEC §7.1, §7.3, §8.2 y §11.2 actualizadas.
  - Sigue pendiente la comprobación manual en horario regular, que también confirma que el tipo 2 da datos en vivo (lo dice la documentación de IB, pero no se ha podido ver).
