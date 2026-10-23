# 10 — Fuera de horario

Status: ready-for-agent
Blocked by: 08

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §6, §7.1 (`reqMarketDataType(2)`), §7.4 y §11 (punto 2). Vocabulario: SPEC §2.

## Qué construir

Fuera del horario regular, en fines de semana y en festivos:

- **Con grabación.** Al abrir un ticker ves su última foto grabada y las velas de la última sesión, sin pedir opciones a IB.
- **Sin grabación.** Si el ticker nunca se ha grabado, se hace una carga única con los datos al cierre que da IB. Se graba como `frozen` y la UI muestra el aviso "cierre".
- **Cambio de vencimiento.** El 1.er vencimiento pasa al siguiente en la apertura de la sesión siguiente, no a las 16:00.

## Criterios de aceptación

- [ ] Fuera de horario no se piden opciones a IB si el ticker ya tiene alguna grabación.
- [ ] La carga única usa `reqMarketDataType(2)` y graba la foto con `data_mode = frozen`. Al terminar vuelve al tipo 1.
- [x] La UI muestra el aviso "cierre" cuando el perfil es `frozen`.
- [ ] Las velas muestran la última sesión.
- [ ] El 1.er vencimiento cambia en la apertura siguiente.
- [x] Se deja anotado en `## Comments` si el tipo 2 trae volumen, OI y greeks de las opciones (§11.2). Si no los trae, la UI muestra "sin datos" en vez de un perfil vacío.
- [ ] Hay tests con un reloj controlado que cubren: dentro y fuera de horario, el ticker con grabación y sin ella, y el cambio de vencimiento.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (debug del ticket 03): Ya hecho, porque sin ello fuera de horario no salía ninguna barra:
  - Cada lote de opciones pide `reqMarketDataType(2)` y vuelve al tipo 1 al terminar, siempre, no solo en la carga "cierre". En horario regular el tipo 2 da los datos en vivo. La foto es `frozen` si IB marca alguna línea como congelada (`Ticker.marketDataType`), así que no hace falta el horario para eso.
  - La UI muestra "cierre" y "sin datos de VOL" (u OI).
  - **§11.2:** el tipo 2 trae greeks y volumen, pero no el OI (en 8 s no llegó el de ningún contrato). Las líneas en vivo traen el OI y ningún greek. Fuera de horario, las barras OI salen vacías.
  - **Falta:** no pedir opciones si hay una grabación (08); grabar la foto `frozen`; el cambio del 1.er vencimiento en la apertura. Después de medianoche ET la sesión ya es el día siguiente: el 0DTE pasa a ser el vencimiento de mañana, con los datos al cierre de hoy.
- 2026-10-23 (ticket 05): A las 04:21 ET, ya en el pre-market, `GET /api/profile/SPY` respondió 503: la foto del spot (`reqTickers`, tipo 1) recibió "Error 10089 … requires additional subscription for API … ARCA/TOP/ALL" y ningún precio. A las 03:44 sí había funcionado (ticket 04). Entre las 04:00 y la apertura, el spot de la carga "cierre" quizá también deba pedirse con el tipo 2.
