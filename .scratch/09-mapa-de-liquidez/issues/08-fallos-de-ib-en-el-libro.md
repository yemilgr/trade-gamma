# 08 — Fallos de IB en el libro

Status: resolved
Blocked by: 04, 07

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Backend: liquidez" (errores de IB), "API" (mensaje `liquidity`) y "Frontend" (avisos).

## Qué construir

Que el mapa diga por qué falta y vuelva solo cuando IB lo permite, como las burbujas en el 04. Las burbujas no se ven afectadas: siguen llegando.

- **`book` en el mensaje `liquidity`** (del 04):
  - `"ok"` con el libro pedido y admitido;
  - `"off"` cuando no se toma (fuera de horario, o un índice);
  - `"no-subscription"` si IB lo rechaza por falta de Level II: no se vuelve a pedir hasta que el flujo se abra otra vez;
  - `"limit"` si IB lo rechaza porque ya no admite más símbolos de profundidad (por ejemplo, con un BookTrader abierto en TWS): se vuelve a pedir cada minuto hasta que entre, y entonces pasa a `"ok"`.
- Un libro rechazado no da muestras, y el flujo sigue con sus operaciones.
- **Avisos** en el frontend, solo en la vista en vivo:
  - `book: "no-subscription"` → "sin libro: falta Level II";
  - `book: "limit"` → "sin libro: límite de IB".

## Criterios de aceptación

- [x] `FakeIB` rechaza el libro por falta de suscripción y por límite, con los códigos de IB.
- [x] Pruebas por la API (`/ws`, con el reloj inyectado):
  - `book: "ok"` al suscribirse a una acción con el mercado abierto;
  - un rechazo por suscripción da `"no-subscription"`, no se reintenta y los grupos siguen llegando;
  - un rechazo por límite da `"limit"`, se reintenta cada minuto y, cuando IB lo admite, pasa a `"ok"` y llegan muestras.
- [ ] Hecho 2 de la spec (códigos de error del libro sin suscripción y del límite de profundidad), comprobado con TWS si se puede (por ejemplo, abriendo tres BookTrader), con el resultado en Comments.
- [ ] Comprobado en el navegador: cada aviso con su caso, si se puede provocar.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §7.8 (los estados de `book`) y §8.2 (los avisos);
  - `CLAUDE.md`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- Hecho. `BookStream` (`backend/src/book.py`) gana `status`, la escucha de `errorEvent`, el reintento de 1 min por límite (con `sleep` inyectado; pasa a `ok` si no llega un rechazo en `ANSWER_SECONDS`) y no pide de nuevo un `no-subscription` (tampoco en `reopen`). El mensaje `liquidity` lleva ahora el `book` real: `TradesStream` y `BookStream` se pasan el estado del otro (`Subscriptions`). `FakeIB` gana `depth_rejections` y `depth_requests`. Pruebas en `backend/tests/test_book_failures.py`; frontend: `liquidityNotices` con los avisos del libro. Docs: SPEC §7.8, §7.10 y §8.2, y CLAUDE.md. Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
- Los dos criterios de TWS y navegador quedan sin marcar: pendientes.
- **Pendiente** (sin TWS): hecho 2 de la spec. `NO_SUBSCRIPTION_ERRORS = {10092}` y `LIMIT_ERRORS = {309}` en `book.py` son suposiciones; falta comprobar los códigos reales (por ejemplo abriendo tres BookTrader).
- **Pendiente** (sin navegador ni TWS): comprobar cada aviso en el navegador.
