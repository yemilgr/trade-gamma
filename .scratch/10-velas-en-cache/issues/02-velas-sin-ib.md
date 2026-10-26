# 02 — Velas sin IB

Status: ready-for-agent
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

- [ ] Pruebas por la API:
  - con IB caído (`FakeIB.drop()`), `/api/candles` de un ticker en la caché devuelve sus velas, también con `?date=`;
  - con IB caído, un ticker sin caché da 503, no 404;
  - IB falla a mitad de una carga en caliente: se sirve la caché.
- [ ] Comprobado en el navegador:
  - con TWS cerrado, SPY se ve con sus velas, su volumen, el último perfil y el aviso «velas guardadas · hasta …»;
  - al abrir TWS, el gráfico se completa sin recargar y el aviso desaparece;
  - abrir el dashboard sin IB con un ticker que no está en la caché da el error de antes, y al volver IB se carga solo.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: §7.8 (errores: lo que está en la caché se sirve sin IB), §8.2 (el aviso) y §8.4 (lo que se ve sin IB);
  - `CLAUDE.md`: las entradas de `api.py`, `candles.py` y `App.tsx`.
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
