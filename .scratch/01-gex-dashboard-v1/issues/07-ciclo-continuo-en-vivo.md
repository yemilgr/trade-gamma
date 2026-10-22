# 07 — Ciclo continuo en vivo

Status: ready-for-agent
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §6, §7.2 (horario y recalificación de strikes), §7.4 y §7.8 (mensaje `profile` y `market` en `/api/health` y en `status`). Vocabulario: SPEC §2.

## Qué construir

- **Refresco automático.** Mientras tienes un ticker abierto (un ticker activo), su perfil se refresca solo cada `GEX_CYCLE_SECONDS` durante el horario regular. Llega por WebSocket sin recargar la página, y se actualizan las barras, los niveles y la zero gamma.
- **Fuera de horario**, el ciclo no corre.
- **Recalificación.** Si el spot se acerca al borde de la banda de strikes ya calificados, se vuelven a calificar.
- **Estado del mercado.** `/api/health` y el mensaje `status` indican si el mercado está abierto.

La watchlist y la grabación son del ticket 08.

## Criterios de aceptación

- [ ] El horario regular se obtiene del `liquidHours` del subyacente, así que tiene en cuenta festivos y medias sesiones.
- [ ] Un ticker es activo mientras tenga al menos un cliente WebSocket suscrito, y sale del ciclo cuando no le queda ninguno.
- [ ] Los tickers del ciclo se procesan uno detrás de otro. Si un ciclo dura más que su periodo, el siguiente empieza en cuanto termina y se registra un WARNING.
- [ ] Después de cada foto se envía un mensaje `profile` a los suscriptores de ese ticker.
- [ ] Los strikes se recalifican cuando el spot se acerca al borde de la banda.
- [ ] `market` (`open` / `closed`) aparece en `/api/health` y en el mensaje `status`.
- [ ] Hay tests con el IB falso y un reloj controlado que cubren el periodo del ciclo, el caso en que un ciclo se alarga, el horario regular y la entrada y salida de tickers activos.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
