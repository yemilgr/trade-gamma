# 01 — Línea de Level 1 compartida por ticker

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md), "Datos de IB" (bid/ask). Es una preparación: no cambia nada visible.

## Qué construir

Hoy la línea de Level 1 de un ticker (`reqMktData` sobre el subyacente) es del `SpotStream` de `Subscriptions`. Se abre con el primer cliente del ticker y se cancela con el último. La liquidez necesitará el bid/ask de esa misma línea (el NBBO), para clasificar el lado de cada operación (ticket 02), y a veces sin ningún cliente: la watchlist de liquidez (ticket 06). No se puede abrir una segunda línea sobre el mismo contrato, porque ib_async guarda un solo `Ticker` y un solo request id por contrato: la segunda le quitaría el request id a la primera, que ya no se podría cancelar.

- **Una sola línea por ticker:** la abre el primero que la necesita y la cancela el último que la suelta. Hoy el único que la necesita es el spot de los clientes. Después, también el flujo de liquidez.
- **El spot no cambia:** mismo mensaje `spot`, misma puesta al día (el spot actual) para un cliente nuevo, y solo cuando cambia el precio.
- **"Ticker activo" no cambia:** `active()` y `on_inactive` siguen contando solo los tickers con al menos un cliente, aunque la línea siga abierta por otro motivo. El ciclo del GEX no se entera de quién más usa la línea.
- **IB caído y de vuelta:** al volver IB, la línea se pide otra vez una sola vez, la usen uno o varios. Soltarla con la conexión caída no cancela nada, como hoy.
- El bid/ask de la línea se puede leer desde fuera del spot (lo leerá el flujo de liquidez), sin abrir nada más.

## Criterios de aceptación

- [x] Hay un solo punto que pide y cancela la línea de Level 1 de un ticker, y se puede mantener abierta desde fuera del spot.
- [x] Pasan sin cambios todas las pruebas actuales del backend: spot, suscripciones, API y scheduler.
- [x] `active()` sigue siendo la lista de tickers con al menos un cliente.
- [x] `CLAUDE.md` actualizado (la entrada de `subscriptions.py`: quién es dueño de la línea).
- [x] Pasa `uv run pytest`.

## Comments

Hecho: `backend/src/level1.py` (`Level1Lines`, con cuenta de quienes la sostienen) y `Subscriptions.hold_level_1` / `release_level_1` / `level_1`; `SpotStream` es un holder más. Pruebas nuevas en `test_subscriptions.py`; `uv run pytest` pasa (251). Pendiente: nada que requiera TWS.
