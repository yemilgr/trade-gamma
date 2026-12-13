# 01: El GEX en la app de escritorio de TradingView

**Status:** ready-for-agent (aplazado: se implementa más adelante, 13 dic 2026)

La extensión de Chrome muestra el GEX en tradingview.com, pero no en TradingView Desktop: es una app Electron, Chromium sin soporte de extensiones, así que nunca lee el `manifest.json` ni corre `main.js`, `bridge.js` ni `sw.js`.

El plan es inyectar el mismo `main.js` por el puerto de depuración de Chromium (Chrome DevTools Protocol, CDP), con un programa local que haga de `bridge.js` y `sw.js`.

## Lo comprobado (13 dic 2026)

- TradingView Desktop 3.5.1 (Electron 45.2.1, Chrome 156) acepta el flag:

  ```bash
  open -a TradingView --args --remote-debugging-port=9222
  ```

  Solo cuenta si TradingView estaba cerrado: si ya está abierto, `open -a` lo trae al frente y no abre el puerto.
- `GET http://127.0.0.1:9222/json/list` da las páginas de la app. Las del gráfico son `type: page` con URL `https://www.tradingview.com/chart/<id>/` (salieron dos con la misma URL para un solo gráfico; las demás son `file:///Applications/TradingView.app/Contents/Resources/app.asar/...`, de la propia app).
- Por el websocket de esa página, `Runtime.evaluate` ve `window.TradingViewApi` (un `object`), `activeChart()` funciona y `activeChart().symbol()` devolvió `NASDAQ:NVDA`. Es lo que usa `tv.ts`, así que `main.js` debería funcionar sin cambios.

## Diseño

```
TradingView Desktop (página del gráfico)           inyector (local)                 backend :8000
┌──────────────────────────────────┐   CDP (ws)   ┌──────────────────────┐   fetch   ┌──────────────┐
│ shim: postMessage → binding      │ ───────────► │ Runtime.bindingCalled│ ────────► │ /api/profile │
│ main.js (igual que en Chrome)    │ ◄─────────── │ Runtime.evaluate     │ ◄──────── │ /api/loaded  │
└──────────────────────────────────┘  postMessage └──────────────────────┘           └──────────────┘
```

- **Encontrar las páginas**: conectarse al websocket del navegador (`/json/version` → `webSocketDebuggerUrl`) con `Target.setDiscoverTargets` y quedarse con las `page` cuya URL case con `https://*.tradingview.com/chart/*` (o sondear `/json/list` cada pocos segundos). Una conexión por página; inyectar en todas las que casen, porque `main.js` no hace nada donde no hay gráfico. Si el puerto no responde (TradingView cerrado o abierto sin el flag), reintentar con calma.
- **Inyectar**: `Runtime.addBinding({ name })`, y luego el shim y `main.js` con `Runtime.evaluate` para la página ya cargada y con `Page.addScriptToEvaluateOnNewDocument` para cada recarga o gráfico nuevo. `addScriptToEvaluateOnNewDocument` corre antes de que exista `TradingViewApi`: comprobar que `main.js` lo espera (en Chrome corre en `document_idle`). Si la CSP de la página molestara, `Page.setBypassCSP`.
- **El shim** sustituye a `bridge.js` dentro de la página: escucha los `PageMessage` (`source: 'tradegamma-gex'`, `to: 'extension'`, de `protocol.ts`) y los pasa a la binding como JSON. El inyector contesta con `Runtime.evaluate` de un `window.postMessage(ExtensionMessage)`, con el mismo `id` en las respuestas. Así `main.js` y `protocol.ts` no cambian.
- **Las peticiones** (`state`, `load`) las responde el inyector con `gexState` / `loadGex` de `backend.ts`, que solo usan `fetch` y sirven tal cual en Node. La página no puede pedirlas ella misma: es https y el backend es http sin CORS (por eso existe `sw.js`).
- **Los ajustes** (`get-settings`, `save-settings`): sin `chrome.storage` ni popup. Guardarlos en el estado guardado del backend (ADR 0013) o en un JSON local, y al guardarlos mandar `settings` a todas las páginas, como hace hoy `chrome.storage.onChanged`. La pastilla ya cambia VOL/OI; para los demás interruptores (barras, mayores, zero gamma, movimiento esperado, tema) hace falta otro sitio (ver preguntas).
- **Arrancar TradingView con el flag**: un script que, si TradingView está abierto sin el puerto, ofrezca cerrarlo y lo abra con `--remote-debugging-port=9222`.

## Preguntas abiertas

- **¿Dónde corre el inyector?** Un programa Node en `tradingview/` (sin dependencias: Node 22 ya trae `WebSocket` y `fetch`, y reutiliza `backend.ts`), arrancado por `app.sh`; o dentro del backend en Python, que ya está corriendo siempre, con el bundle de `main.js` copiado. Lo primero reutiliza el TS; lo segundo no añade un proceso, pero obliga a portar el shim y las respuestas a Python, y a incluir `tradingview/dist/` en `TradeGamma.spec`.
- **¿Dónde se cambian los ajustes** sin el popup? Un menú en la pastilla (sirve también en Chrome), o una sección en TradeGamma.
- ¿Por qué hay dos páginas con la misma URL del gráfico? Mirar si una es una ventana oculta o de precarga, y si inyectar en las dos dibuja dos veces.

## Riesgos

- Con el puerto abierto, cualquier proceso de este Mac puede controlar la sesión de TradingView (la cuenta Pro, el bróker si está conectado). El puerto solo escucha en `127.0.0.1`, pero conviene saberlo y no dejarlo abierto si no se usa.
- Una actualización de TradingView puede desactivar el flag (un fuse de Electron o un filtro de argumentos). Comprobado que funciona en la 3.5.1.
- `TradingViewApi` es interno, como en Chrome (ver los riesgos de `plan.md`).

## Hecho cuando

- Con TradingView Desktop abierto con el flag y el backend corriendo, el gráfico activo muestra las mismas barras, líneas de nivel y pastilla que en Chrome, y siguen al cambiar de símbolo, de intervalo y al recargar.
- Funciona con varias ventanas o pestañas de gráficos abiertas.
- Si TradingView está cerrado o sin el flag, el inyector espera sin errores ruidosos y se engancha cuando aparece.
- El shim y la traducción de mensajes tienen tests de vitest; `docs/ARCHITECTURE.md` y el `CLAUDE.md` describen cómo arrancarlo.

## Comments
