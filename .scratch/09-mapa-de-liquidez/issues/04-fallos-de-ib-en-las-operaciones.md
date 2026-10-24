# 04 — Fallos de IB en las operaciones

Status: ready-for-agent
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Datos de IB" (límites, regla de los 15 s), "Backend: liquidez" (errores de IB, IB caído), "API" (mensaje `liquidity`) y "Frontend" (avisos).

## Qué construir

Que las burbujas digan por qué faltan y vuelvan solas cuando IB lo permite.

- **Mensaje** `{"type": "liquidity", "symbol", "book", "trades"}`, cada campo `"ok"`, `"off"`, `"no-subscription"` o `"limit"`.
  - `book` va siempre `"off"` hasta el ticket 07.
  - `trades` es `"off"` cuando no se toman: fuera de horario, o en un índice.
  - Se envía al suscribirse un cliente (como mensaje de puesta al día) y cada vez que cambia.
- **Operaciones rechazadas:**
  - Por falta de suscripción: `trades: "no-subscription"`. No se vuelven a pedir hasta que el flujo se abra otra vez.
  - Por el límite de suscripciones tick a tick: `trades: "limit"`. Se vuelven a pedir cada minuto hasta que entren, y entonces pasa a `"ok"`.
- **IB caído:** el flujo cierra los grupos que tenía y deja de esperar operaciones. Al volver IB, pide otra vez las operaciones (la reconexión de ib_async las olvida), como el `reopen` de las demás suscripciones. No cancela nada que tuviera la conexión caída.
- **Regla de los 15 s:** IB no admite dos peticiones tick a tick del mismo instrumento en menos de 15 s. Si un ticker se deja y se vuelve a pedir antes (SPY → QQQ → SPY), o IB vuelve enseguida, la petición espera lo que falte.
- **Avisos** en el frontend, junto a "cierre" y "descartados", solo en la vista en vivo:
  - `trades: "no-subscription"` → "sin burbujas: falta Level 1";
  - `trades: "limit"` → "sin burbujas: límite de IB".
  - `"off"` no da aviso.

## Criterios de aceptación

- [ ] `FakeIB` rechaza una petición tick a tick por falta de suscripción y por límite, con los códigos de IB, y guarda la hora de cada petición.
- [ ] Pruebas por la API (`/ws`):
  - un cliente recibe el `liquidity` al suscribirse: `trades: "ok"` en una acción con el mercado abierto, `"off"` en un índice o con el mercado cerrado;
  - un rechazo por suscripción da `"no-subscription"` y no se reintenta;
  - un rechazo por límite da `"limit"`, se reintenta cada minuto (con el reloj inyectado) y, cuando IB lo admite, pasa a `"ok"` y llegan grupos;
  - al volver IB se piden otra vez las operaciones, sin cancelar nada de la conexión caída;
  - una petición repetida antes de 15 s espera, y se hace al cumplirse.
- [ ] Hechos 2 (códigos de error tick a tick) y 5 (si las suscripciones tick a tick cuentan como líneas) de la spec, comprobados con TWS si se puede, con el resultado en Comments.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: el mensaje `liquidity` en §7.8 y los avisos en §8.2;
  - `CLAUDE.md`.
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
