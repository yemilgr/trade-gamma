# 03 — Perfil de GEX por strike, bajo demanda

Status: ready-for-agent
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

- [ ] La cadena se obtiene de `reqSecDefOptParams`, quedándose con las entradas `SMART` de multiplicador 100. Se toman las 2 primeras fechas de vencimiento iguales o posteriores a la fecha de la sesión.
- [ ] Los contratos se califican una vez por sesión, en una banda de ±2 × la ventana, y se descartan los que IB no reconoce. Cada perfil usa los que caen dentro de ±la ventana del spot.
- [ ] Los contratos se piden en lotes de como mucho `GEX_BATCH_SIZE`, con el tick 101. Cada lote espera hasta tener los datos completos o hasta `GEX_BATCH_TIMEOUT`, y se cancela entero antes de pedir el siguiente. Nunca hay dos lotes a la vez.
- [ ] La gamma es `modelGreeks.gamma`. El volumen y el OI que no llegan cuentan como 0. Los contratos sin gamma quedan fuera de las barras.
- [ ] `GET /api/profile/{symbol}` devuelve el perfil con la forma de §7.8 y las dos métricas. Los niveles mayores y la zero gamma pueden ir vacíos o `null` hasta el ticket 04.
- [ ] El cálculo se desarrolla escribiendo primero los tests: signo (call positivo, put negativo), unidades en $ por 1% (fórmula de §7.5, usando el multiplicador del contrato) y neto por strike.
- [ ] La longitud de cada barra se normaliza con el mayor |neto| de la foto, y su grosor es más o menos el 70% del espacio entre strikes.
- [ ] Hay tests contra el IB falso que cubren el tamaño de los lotes, la cancelación entre lotes, que nunca se solapen y el timeout con datos parciales.
- [ ] Comprobación manual: en un par de strikes de SPY, la gamma, el volumen y el OI coinciden con los de la cadena de opciones en TWS.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
