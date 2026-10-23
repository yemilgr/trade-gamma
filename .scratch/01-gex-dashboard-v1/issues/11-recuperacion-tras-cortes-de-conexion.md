# 11 — Recuperación tras cortes de conexión

Status: resolved
Blocked by: 07

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.1, §7.8 (errores) y §8.4. Vocabulario: SPEC §2.

## Qué construir

- **Si se cae TWS o Gateway** (por ejemplo, en su reinicio diario), la UI pasa a "IB desconectado" y sigue mostrando la última foto. Cuando IB vuelve, el backend se reconecta y vuelve a suscribir el spot, las velas y el ciclo de los tickers activos, sin que tengas que tocar la UI.
- **Si se cae el backend**, la UI pasa a "Sin backend" y reintenta el WebSocket con esperas crecientes. Al reconectar, vuelve a enviar su `subscribe`.
- **Mientras IB está caído**, lo que el backend ya tiene (la última foto, en memoria o grabada) se sigue sirviendo, y solo responde `503` lo que necesita a IB.

## Criterios de aceptación

- [x] Tras reconectar con IB se vuelven a suscribir el spot, las velas y los tickers activos.
- [x] Mientras IB está caído, el ciclo se pausa sin provocar errores en cadena, y se reanuda al reconectar.
- [x] Mientras IB está caído, lo que necesita a IB responde `503` y la última foto se sigue sirviendo.
- [x] El cliente reintenta el WebSocket con esperas crecientes y vuelve a enviar su `subscribe` al reconectar.
- [x] Los tres estados del indicador siguen lo que pasa de verdad: activo, IB desconectado y sin backend.
- [x] Hay tests con un IB falso que se desconecta y vuelve.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (ticket 11): Hecho. Backend: al volver IB (`IBConnection.on_status`) se piden de nuevo el spot y las velas (`Stream.reopen`) y se suscriben los clientes que pidieron un ticker con IB caído; al caer se interrumpen el ciclo y las fotos en curso (`Scheduler.interrupt`, `Chain.abort`), y mientras está caído el ciclo no pide nada. Con IB caído `/api/profile` sirve la última grabación (503 si no hay) y `/api/candles` da 503. Frontend: `ws.ts` reabre el WebSocket con esperas de 1, 2, 4… hasta 30 s y reenvía el `subscribe`.
  - **Sin comprobar con IB real:** que ib_async olvide de verdad las líneas y las barras al reconectar (el IB falso lo imita en `drop()`), y el reintento del WebSocket del frontend (no hay tests de frontend: solo typecheck y eslint).
  - **Límite conocido:** tras un corte largo solo se reenvían las dos últimas velas (`catch_up`): las del hueco no se rellenan hasta volver a cargar el ticker. Tampoco se marca como antiguo el perfil grabado que se sirve con IB caído en horario regular.
