# 01 — Plazo de respuesta de IB

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**foto**, **ciclo**, **1.er / 2.º vencimiento**). Spec: [14 — Plazo de respuesta de IB](../spec.md): "Plazo", "Contratos" y "Spot de la foto". Relacionado: `docs/SPEC.md` §7.2, §7.3, §7.4, §7.8 y §11.

## Qué construir

Un plazo de 30 s en cada petición a IB que `ib_async` espera sin él, para que ninguna foto, ni el ciclo, ni una petición a la API se queden esperando para siempre.

- **`answers.py`** (nuevo): `ANSWER_SECONDS`, `NoAnswer(ConnectionError)` y `answered(request, what)`.
- **`contracts.py`:**
  - el ticker, el horario y la cadena con `answered`;
  - los contratos de cada vencimiento con su plazo: sin respuesta, ninguno, con un WARNING;
  - la banda con `retry_at`: ahora con un error, dentro de `RELIST_SECONDS` (600) sin respuesta;
  - `now` inyectado.
- **`spot.py`:** `current_spot` con `answered`.
- **`api.py`:** pasa `now` a `Contracts`.

## Criterios de aceptación

- [x] Tests en pytest:
  - un vencimiento sin respuesta: la ventana tiene los dos vencimientos y solo los contratos del otro, y un WARNING;
  - no se vuelve a pedir antes de 10 minutos, sí después, y entonces entra;
  - ticker, horario, cadena y precio sin respuesta: `NoAnswer`;
  - el ciclo con SPY y QQQ en la watchlist, y un vencimiento de QQQ sin respuesta, graba los dos perfiles;
  - la API responde 503 a un perfil cuyo precio IB no responde.
- [x] `uv run pytest` pasa.
- [x] Comprobado con TWS: con el backend reiniciado, `/api/profile/QQQ` responde con el 1.er vencimiento, el log tiene el WARNING del 2.º, y el ciclo vuelve a grabar fotos de SPY y QQQ.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §7.2, §7.3, §7.4, §7.8 y un hecho nuevo en §11;
  - `CLAUDE.md`: `answers.py`, `contracts.py`, `chain.py`, `scheduler.py` y `api.py`.

## Comments

Implementado en la rama `spec-14-plazo-de-respuesta-de-ib` (2026-10-30), con TDD contra el IB falso, que aprende a no responder nunca a los contratos de un vencimiento (`unanswered_expirations`), a la cadena (`unanswered_chains`) y a la foto del precio (`unanswered_snapshots`). El fixture `quick_answers` baja el plazo a 0,05 s. Pasan los 324 tests de pytest.

Comprobado con TWS (10:33 ET, backend reiniciado con `app.sh restart`):
- `/api/profile/QQQ` responde en 47 s (30 s de plazo del 2 nov, 11 s del precio, y los lotes), con el 30 oct (EM 6,63) y el 2 nov sin contratos (`expected_move` `null`), y 42 barras;
- el log tiene `WARNING src.contracts: IB didn't answer the QQQ options of 20261102 in 30 s; asked again in 10 min` (el texto de entonces decía "the contracts of QQQ's QQQ options", ya corregido);
- el ciclo vuelve a grabar fotos de SPY y QQQ (hasta entonces, una sola de SPY en todo el día);
- el siguiente `/api/profile/QQQ`, antes de los 10 minutos, responde en 15 s: el 2 nov no se vuelve a pedir.

