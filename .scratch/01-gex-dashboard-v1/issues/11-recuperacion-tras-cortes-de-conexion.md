# 11 — Recuperación tras cortes de conexión

Status: ready-for-agent
Blocked by: 07

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.1, §7.8 (errores) y §8.4. Vocabulario: SPEC §2.

## Qué construir

- **Si se cae TWS o Gateway** (por ejemplo, en su reinicio diario), la UI pasa a "IB desconectado" y sigue mostrando la última foto. Cuando IB vuelve, el backend se reconecta y vuelve a suscribir el spot, las velas y el ciclo de los tickers activos, sin que tengas que tocar la UI.
- **Si se cae el backend**, la UI pasa a "Sin backend" y reintenta el WebSocket con esperas crecientes. Al reconectar, vuelve a enviar su `subscribe`.
- **Mientras IB está caído**, lo que el backend ya tiene (la última foto, en memoria o grabada) se sigue sirviendo, y solo responde `503` lo que necesita a IB.

## Criterios de aceptación

- [ ] Tras reconectar con IB se vuelven a suscribir el spot, las velas y los tickers activos.
- [ ] Mientras IB está caído, el ciclo se pausa sin provocar errores en cadena, y se reanuda al reconectar.
- [ ] Mientras IB está caído, lo que necesita a IB responde `503` y la última foto se sigue sirviendo.
- [ ] El cliente reintenta el WebSocket con esperas crecientes y vuelve a enviar su `subscribe` al reconectar.
- [ ] Los tres estados del indicador siguen lo que pasa de verdad: activo, IB desconectado y sin backend.
- [ ] Hay tests con un IB falso que se desconecta y vuelve.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
