# 02 — Velas sin IB

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [10 — Velas en caché](../spec.md): "Backend: velas" (sin IB), "API" (errores) y "Frontend" (`App`, aviso). Relacionado: `docs/SPEC.md` §7.8 (errores), §8.3 (modos de vista) y §8.4 (estado de conexión).

## Qué construir

Que el gráfico se vea sin IB, con lo que haya en la caché, y que se complete solo cuando IB vuelva.

- **Backend:**
  - `/api/candles` deja de llamar a `require_ib()`;
  - sin IB (`ib.isConnected()` falso), `CandleCache.candles` sirve la caché con la clave `symbol.strip().upper()`, también con `?date=`;
  - sin ninguna vela que servir, `ConnectionError` (503 «IB is disconnected»), no 404: sin IB no se puede saber si el ticker existe;
  - si IB falla a mitad de una carga y la caché tiene velas, se sirven con un WARNING.
- **Frontend (`App`):**
  - Cada vez que el estado de `useBackendSocket` pasa a `active` desde otro, vuelve a pedir las velas de la vista y, en la vista en vivo, el perfil. La primera vez que el estado es `active` no pide nada, porque esa carga ya está en marcha.
  - Así, una primera carga que falló sin IB se completa sola, y el hueco entre la caché y las dos velas de `catch_up()` se rellena.
  - Mientras tanto se mantiene lo que hay en pantalla: nada de parpadeos ni de vaciar el gráfico.
- **Aviso:** en la vista en vivo con `ib-disconnected`, «velas guardadas · hasta 24 oct, 15:55» (el fin de la última vela, en ET), junto a «cierre» y «descartados».
- Con las velas en pantalla, el último perfil grabado (que `/api/profile` ya sirve sin IB) vuelve a verse.

## Criterios de aceptación

- [x] Pruebas por la API:
  - con IB caído (`FakeIB.drop()`), `/api/candles` de un ticker en la caché devuelve sus velas, también con `?date=`;
  - con IB caído, un ticker sin caché da 503, no 404;
  - IB falla a mitad de una carga en caliente: se sirve la caché.
- [x] Comprobado en el navegador:
  - con TWS cerrado, SPY se ve con sus velas, su volumen, el último perfil y el aviso «velas guardadas · hasta …»;
  - al abrir TWS, el gráfico se completa sin recargar y el aviso desaparece;
  - abrir el dashboard sin IB con un ticker que no está en la caché da el error de antes, y al volver IB se carga solo.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §7.8 (errores: lo que está en la caché se sirve sin IB), §8.2 (el aviso) y §8.4 (lo que se ve sin IB);
  - `CLAUDE.md`: las entradas de `api.py`, `candles.py` y `App.tsx`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-26 (ticket 02): Hecho.
  - **Backend:** `/api/candles` ya no llama a `require_ib()`. `CandleCache.candles`, con IB caído (`ib.isConnected()` falso), sirve solo la caché (clave `symbol.strip().upper()`, también con `?date=`), sin preguntar a IB por el ticker; sin velas, `ConnectionError("IB is disconnected")` (503). Un `ConnectionError` a mitad de carga (de `Contracts.underlying` o de la petición de velas, propia o compartida) sirve la caché con un WARNING, o sube si no hay nada. `FakeIB.history_error` simula lo que hace ib_async con las peticiones pendientes al caerse la conexión.
  - **Frontend:**
    - `comesBack(heard, status, failed)` en `ws.ts` (con `ws.test.ts`) decide cuándo volver a pedir: al pasar a `active` desde otro estado oído, no en la primera respuesta del backend, salvo que la primera carga haya fallado (el backend estaba caído al abrir la página). Así, abrir sin IB (primera respuesta `ib-disconnected`) y que IB vuelva sí recarga, que la lectura literal de «la primera vez que es `active`» no haría.
    - `App` vuelve a pedir entonces las velas de la vista, la última sesión (`/api/session`, que sin IB se quedaba con la suposición) y, en vivo, el perfil, sin vaciar lo que hay en pantalla.
    - El aviso «velas guardadas · hasta …» es el fin (`candlesEndET` en `time.ts`, con test) de la última vela del gráfico: la cargada o, si llegó alguna en vivo antes de la caída, esa. Va delante de los demás avisos, también del de «cargando perfil de GEX…».
  - **Pruebas, escritas primero:** 4 por la API (caché servida tras `FakeIB.drop()`, también con `?date=`; 503 y no 404 sin caché y con un ticker desconocido; IB falla a mitad de una carga en caliente, con caché y sin ella), 6 de `comesBack` y 2 de `candlesEndET`.
  - **En el navegador** (backend del worktree en el 8023, con una copia de la base y clientId 43, y Vite en el 5193; sin IB con `IB_HOST=127.0.0.2`):
    - SPY 5m, con TWS «cerrado», se ve con sus velas, su volumen, el último perfil y «velas guardadas · hasta 23 oct, 16:00».
    - AAPL, que no estaba en la caché, da «no se pudieron cargar las velas (IB is disconnected)». Al volver el backend con IB, AAPL se cargó sola, con su perfil, y el aviso desapareció.
  - **Sin comprobar en el navegador (por eso la casilla sigue abierta):** IB que se cae y vuelve con el backend en marcha, cerrando y abriendo TWS de verdad. Lo cubren `comesBack` y las pruebas de la API, y la vuelta del backend lo ejercita por el mismo camino, pero falta verlo con TWS.

> *This was generated by AI during triage.*

Triage (2026-12-03): built in `6adf9e3` (candles served from the cache without IB); the API tests, docs and suites are ticked. What is left is the unticked "Comprobado en el navegador" check: open the app with TWS closed and see the cached candles, then that they complete when IB comes back. A human check, so `ready-for-human`.

- 2026-12-15: **Cerrado por el usuario**, que lo da por bueno sin detalle de cada comprobación; la casilla del navegador se marca por eso.
