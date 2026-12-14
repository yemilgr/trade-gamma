# 59 · El GEX en TradingView: investigación y plan

Status: ready-for-agent (fases 1 y 2 hechas, 12 dic 2026)

Llevar a los gráficos de tradingview.com el mismo indicador que `wrun/gex-profile.ts`: barras de GEX neto por strike pegadas a la escala de precios, los mayores (+/−) del 1.er y del siguiente vencimiento, el zero gamma con sus zonas y el movimiento esperado, con sus etiquetas en la escala.

TradingView no da la cadena de opciones a Pine ni a sus indicadores, así que el plan es una extensión de Chrome que trae los datos de fuera y dibuja sobre el gráfico.

## Lo investigado (12 dic 2026, probado en tradingview.com/chart como invitado)

### 1. TradingView expone su API interna del gráfico

La página de `tradingview.com/chart` deja en `window.TradingViewApi` un objeto con la misma forma que el Charting Library documentado:

- `TradingViewApi.activeChart()`, `chartsCount()` y `chart(i)`: el gráfico activo y los de un layout de varios.
- En cada gráfico: `symbol()` (`"BATS:SPY"`), `resolution()`, `onSymbolChanged()`, `onIntervalChanged()`, `onVisibleRangeChanged()`, `createShape`, `createMultipointShape`, `createPositionLine`, `createOrderLine`, `removeEntity`, `getPanes()`.
- `getPanes()[0].getMainSourcePriceScale()` tiene `getVisiblePriceRange()`, `getMode()` (lineal o log) y sobre todo **`priceToCoordinate(price)`**, que da la Y en píxeles del panel. Con eso las barras se colocan exactamente en su strike sin adivinar la escala.

Es una API interna y no documentada: puede cambiar con cualquier versión de TradingView. La extensión debe comprobar que existe y avisar cuando no.

### 2. Qué se puede dibujar y qué no

| Medio | Resultado | Notas |
|---|---|---|
| `createShape` / `createMultipointShape` (`horizontal_line`, `trend_line`) | **Falla como invitado** ("Cannot create shape") y abre el popup de registro "Unlock all drawings" | Con cuenta (gratis basta) debería funcionar; está por comprobar. Se guardaría con el layout salvo `disableSave` |
| `createPositionLine()` | **Funciona como invitado** | Línea nativa con su texto y **su etiqueta de precio coloreada en la escala**; se mueve con el gráfico sin hacer nada. Es lo que usan las líneas de posición del panel de trading |
| Overlay DOM en `.chart-gui-wrapper` | **Funciona** | Un `div` absoluto encima del canvas del panel, con `pointer-events: none`; Y por `priceToCoordinate` |

Prueba de concepto hecha en la página: tres position lines (mayor +, mayor −, zero gamma) con su etiqueta en la escala y nueve barras GEX pegadas al borde derecho del panel, a su strike. Se veía igual que el indicador de wrun.

La escala de precios es un `<canvas>` (`.price-axis`), no HTML: no se pueden leer ni modificar sus etiquetas por el DOM. Las etiquetas en la escala salen de las position lines; las barras, del overlay junto a la escala.

### 3. Las restricciones del navegador

- El script que usa `window.TradingViewApi` tiene que correr en el mundo de la página (`"world": "MAIN"` en el content script, Chrome 111+).
- Ese script **no puede pedir a `http://127.0.0.1`**: la página es https (contenido mixto) y no hay CORS en el backend. Las peticiones las hace el service worker de la extensión, que con `host_permissions` no tiene esas trabas. El camino es: mundo MAIN ⇄ content script aislado (`window.postMessage`) ⇄ service worker (`chrome.runtime.connect`).
- Solo funciona en Chrome (o Edge, Brave, Arc), **no en la app de escritorio de TradingView**, que es Electron sin extensiones.

### 4. Fuentes de la cadena de opciones

| Fuente | Coste | Datos | Encaje |
|---|---|---|---|
| **Este backend** (`GET /api/profile/{symbol}`) | Ya lo tienes | IB en tiempo real; ya calcula barras, mayores por vencimiento, zero gamma, net GEX y movimiento esperado, para VOL y OI (`gex.profile`) | **El mejor.** Los números son idénticos a los de la app. Exige el backend (o TradeGamma.app) y TWS abiertos |
| OpenMarket (lo que usa wrun) | Según tu plan | Cadena con griegas, OI y volumen | Por comprobar si tiene API HTTP pública fuera de wrun |
| Schwab Trader API | Gratis con cuenta | Cadena con griegas, OI, volumen, tiempo real | Buena fuente independiente; OAuth con refresco cada 7 días |
| Tradier | Gratis con cuenta de bróker; sandbox retrasado | Cadena con griegas (ORATS, cada hora) | Griegas poco frescas para 0DTE |
| Tastytrade | Gratis con cuenta | Griegas por streaming (DXLink) | Más trabajo (websocket propio) |
| Polygon / Massive | De pago (Starter, 15 min de retraso) | Snapshot de la cadena con griegas y OI | Fácil de usar, pero retrasado y de pago |
| CBOE delayed quotes (`cdn.cboe.com/.../options/SPY.json`) | Gratis | Era la fuente gratis habitual | **Ahora responde 403** a clientes que no son navegador: no es fiable |

Recomendación: **empezar con este backend**, con la fuente detrás de una interfaz, para poder añadir Schwab u otra después si se quiere el GEX sin TWS abierto.

### 5. Lo que el backend ya da y lo que falta

- `GET /api/profile/{symbol}`: `spot`, `expirations[]` (`dte`, `expected_move`), y por métrica (`VOL`, `OI`) `bars` (net, call y put por strike, 1.er vencimiento), `majors[]` (uno por vencimiento), `zero_gamma` y `net_gex`. Todo lo que dibuja wrun.
- Si el GEX del ticker no está cargado devuelve 404 `not_loaded`; se carga con `PUT /api/loaded/{symbol}/gex` (spec 26), que hace que el ciclo lo tome cada periodo.
- El ciclo del scheduler ya empuja `{"type":"profile"}` por `/ws` a quien se suscribe al ticker: la extensión puede escuchar ahí en vez de sondear.
- Nada que cambiar en el backend para la v1. Opcional: CORS solo si algún día se pide desde la página; con el service worker no hace falta.

## Diseño

```
tradingview.com (pestaña)                     extensión                         local
┌──────────────────────────────┐   postMessage   ┌───────────────┐   fetch / ws   ┌──────────────────┐
│ main.js (world MAIN)         │ ◄─────────────► │ bridge.js     │ ◄────────────► │ backend :8000    │
│  · TradingViewApi            │                 │ (aislado)     │  runtime port  │ /api/profile     │
│  · position lines (niveles)  │                 └───────────────┘ ◄──► sw.js ──► │ /api/loaded      │
│  · overlay DOM (barras, zonas)│                                                 │ /ws (profile)    │
└──────────────────────────────┘                                                  └──────────────────┘
```

- **Símbolo**: de `chart.symbol()` al ticker del backend: quitar el exchange (`BATS:SPY` → `SPY`), y una tabla para índices (`CBOE:SPX`, `TVC:SPX`, `SP:SPX` → `SPX`; `NDX`, `RUT`). Los futuros no se perfilan: en un futuro la pastilla dice que no hay GEX.
- **Niveles** con `createPositionLine()`: mayores del 1.er vencimiento discontinuos, del siguiente punteados, zero gamma y movimiento esperado; textos como en wrun (`VOL+ 0DTE 710`, `ZG VOL · 704.30`, `EM 0DTE +3.21`) y sus colores (verde/rojo para VOL, azul/naranja para OI). Si con cuenta funciona `createShape`, comparar y quedarse con lo que se vea mejor.
- **Barras** en un overlay dentro de `.chart-gui-wrapper`, ancladas a la derecha y del 25 % del ancho, con grosor 4 px (7 px los mayores). Tooltip `Net · C / P` al pasar por encima.
- **Zonas** de gamma positiva y negativa: dos `div` del overlay por encima y por debajo del zero gamma, con el 6 % de opacidad.
- **Redibujar** el overlay cuando cambie el rango de precios visible, el alto del panel o el modo de escala: un bucle `requestAnimationFrame` que compara `getVisiblePriceRange()` y el tamaño del wrapper y solo repinta si cambian (la API no da evento de cambio de escala vertical).
- **Datos**: el service worker mantiene un websocket a `/ws` mientras haya una pestaña conectada (lo mantiene vivo en Chrome 116+), se suscribe al ticker y reenvía cada `profile`; al cambiar de símbolo pide `GET /api/profile` al instante y, si es `not_loaded`, ofrece cargarlo.
- **Popup** de la extensión: métrica VOL/OI, los mismos interruptores que los params de wrun (barras, mayores 1.º, mayores siguiente, zero gamma, zonas, movimiento esperado), y la URL del backend (`http://127.0.0.1:8000`). En `chrome.storage.local`.
- **Estado** visible: una pastilla en la esquina del panel con `GEX · SPY · 15:44:12 ET` o el motivo de que no haya datos (backend apagado, IB desconectado, ticker sin opciones, API de TradingView no encontrada).
- **Idioma**: la UI en inglés (ADR 0001), como el resto.

## Dónde vive

Una carpeta nueva `tradingview/` en la raíz, como `wrun/`: TypeScript, construido con Vite o esbuild a `tradingview/dist/` y cargado con "Load unpacked" (sin pasar por la Chrome Web Store). Los cálculos puros (mapear el símbolo, del perfil a niveles y barras, el texto de cada etiqueta, qué repintar) en módulos sin DOM con tests de vitest, como el frontend. El render, contra la página real.

## Fases

1. **Esqueleto** (½ día): manifest MV3 con `content_scripts` MAIN y aislado, service worker, `host_permissions` para `https://www.tradingview.com/*` y `http://127.0.0.1:8000/*`. Detectar `TradingViewApi`, leer el símbolo y sus cambios, pastilla de estado.
2. **Datos** (½–1 día): service worker → `GET /api/profile/{symbol}` y `PUT /api/loaded/{symbol}/gex`; luego el push por `/ws`. Mapeo de símbolos con tests.

   Hecho así (fases 1 y 2): sin `/ws`, porque suscribirse a un ticker abre en IB su línea de precio y su stream de velas. En su lugar, cada 10 s con la pestaña visible, `GET /api/health`, `GET /api/loaded` (nuevo en el backend) y `GET /api/profile/{symbol}?snapshot=latest`, que lee la última grabación sin pedir nada a IB (sin `snapshot`, el endpoint toma una instantánea nueva en horario regular: caro). El ciclo del backend graba cada periodo los tickers cargados. Cargar no es automático: la pastilla ofrece **Load**, porque cada ticker cargado pide su cadena a IB en cada ciclo.
3. **Niveles** (1 día): position lines de mayores, zero gamma y movimiento esperado, actualizadas en sitio (`setPrice`/`setText`) en vez de borrar y crear; quitarlas todas al cambiar de símbolo o descargar la extensión.

   Hecho (12 dic 2026) con position lines, que funcionan sin cuenta; `createShape` no hizo falta. Texto a la izquierda del gráfico y precio en la escala; los mayores del 1.er vencimiento se crean los últimos para que su etiqueta quede encima; un mayor del siguiente vencimiento en el mismo strike y signo que el del 1.º es una sola línea (`VOL− 0DTE·3DTE 700`).
4. **Barras y zonas** (1 día): overlay, repintado por cambio de escala, tooltip, colores por métrica.

   Barras hechas (12 dic 2026), antes que la fase 3, a petición: `bars.ts` y `overlay.ts`, repintadas en cada frame solo si cambia el rango de precios, el modo de escala, el tamaño del panel o el perfil. También se dibujan las de la última grabación de un ticker sin cargar, la que resume la pastilla. Quedan las zonas.
5. **Ajustes y pulido** (½ día): popup, layouts de varios gráficos (`chartsCount()`), escala logarítmica, tema claro/oscuro de TradingView.

   Hecho en parte (13 dic 2026): el popup (botón de la extensión en la barra de Chrome) elige la métrica VOL/OI y muestra u oculta las barras, los mayores del 1.er vencimiento, los del siguiente, el zero gamma y el movimiento esperado (`settings.ts`, en `chrome.storage.local`, para todas las pestañas); la pastilla tiene un chip VOL/OI para cambiar la métrica sin abrir el popup. Y los temas claro y oscuro (`theme.ts`): en Auto se elige por el color de fondo del gráfico (`_chartWidget.model().model().backgroundColor()`, privado, con `backgroundBasedTheme()` y la clase `theme-dark` como respaldo); el popup puede forzar Light o Dark. En claro las etiquetas van rellenas de su color con texto blanco y los colores son más oscuros, porque el verde de VOL no se leía sobre blanco. Quedan la URL del backend, los layouts de varios gráficos y la escala logarítmica (y el interruptor de las zonas, cuando se dibujen). El popup elige además en qué temporalidades se muestra todo, como la pestaña Visibility de los dibujos de TradingView (`intervals.ts`, 14 dic 2026). Los layouts de varios gráficos están hechos (ajuste **Charts: All / Active only**, `layer.ts` y `tickers.ts`); falta probarlos con la cuenta Pro. Y las barras compuestas VOL + OI, como las de la app (spec 60).
6. **Opcional**: una segunda fuente (Schwab) detrás de la misma interfaz, con el cálculo de `gex.py` portado a TS (wrun ya es casi ese port), para usarlo sin TWS.

## Riesgos

- `TradingViewApi` es interno: una actualización de TradingView puede romperlo. Mitigación: todo el acceso en un único módulo adaptador, detección de lo que falte y aviso claro.
- Términos de uso de TradingView: modificar su página con una extensión propia para uso personal es habitual, pero no está contemplado; no publicarla.
- Position lines: forman parte del módulo de trading; si TradingView las limita a usuarios con bróker conectado, el plan B es `createShape` con cuenta, o dibujar también los niveles en el overlay (perdiendo la etiqueta en la escala).
- Solo en Chrome, no en la app de escritorio de TradingView ni en el móvil. Para la app de escritorio (Electron, sin extensiones) se comprobó el 13 dic 2026 que el mismo `main.js` se puede inyectar por su puerto de depuración (`--remote-debugging-port`): plan en `issues/01-app-de-escritorio.md`, aplazado. Para el móvil, la alternativa es un Pine Script con los niveles escritos (actualizado por el conector de TradingView desde el backend), estático entre actualizaciones.

## Preguntas abiertas

- ~~¿Usas tradingview.com en Chrome o la app de escritorio?~~ Resuelta (12 dic 2026): en Chrome. La extensión sirve.
- ~~¿Con cuenta de TradingView?~~ Resuelta: cuenta Pro. `createShape` debería funcionar; en la fase 3 se prueba en su Chrome y se elige entre `horizontal_line` (con `disableSave`, para que no se guarde en el layout) y las position lines.
- ~~¿Llamar a TWS directamente desde la extensión, sin el backend?~~ Resuelta: no se puede; el backend es la fuente (ver "TWS sin el backend").
- ~~¿Futuros?~~ Resuelta: no, fuera de esta versión. Lo investigado queda en "Futuros (fuera de esta versión)".

## TWS sin el backend

La API de TWS es un protocolo binario sobre un socket TCP (7497/7496). Una extensión de Chrome solo puede hablar HTTP y WebSocket (`chrome.sockets` era de las Chrome Apps, ya retiradas), así que **no puede conectarse a TWS directamente**. Las vías posibles:

| Vía | Cómo | Contra |
|---|---|---|
| Native Messaging | Chrome arranca un programa local (Python con ib_async) registrado con un manifiesto en `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`; la extensión le habla por stdin/stdout | Ese programa tiene que pedir la cadena a IB con su ritmo (45 peticiones/s, `answers.answered` de 30 s, un `Ticker` por contrato, las líneas de datos de mercado). Es rehacer `chain.py`, `answers.py` y `PriorityClient`: la parte difícil del backend. Y competiría con TradeGamma por las mismas líneas de TWS si los dos están abiertos |
| Client Portal Web API de IBKR | Su gateway Java en `localhost:5000` habla HTTP, que la extensión sí puede llamar | Es otra sesión con el mismo usuario: IBKR permite una por usuario, así que **echa a TWS** (o pide un segundo usuario). Además certificado autofirmado, re-login diario y límite de 10 peticiones/s |
| **El backend, sin ventana** | El mismo backend arrancado al iniciar sesión (agente `launchd`, o `./app.sh start --no-open`); la extensión no necesita la UI | Hay que tenerlo corriendo, pero ya resuelve todo lo de IB y da los mismos números que la app |

Calcular los niveles en la extensión sí es fácil (wrun ya es el port de `gex.py` a TS), pero solo tiene sentido con una fuente que no sea el backend, que ya los calcula.

Recomendación: **el backend sin ventana**. Si se quiere independencia de TWS, la vía es otra fuente (Schwab) con el cálculo en la extensión, no TWS directo.

## Futuros (fuera de esta versión)

Descartado el 12 dic 2026; queda como nota por si se retoma. El backend perfila SPX, NDX y RUT (`contracts.INDICES`), no opciones sobre futuros. Lo habitual sería dibujar el GEX del índice sobre su futuro, trasladado por la base:

| En TradingView | GEX de | Base |
|---|---|---|
| `ES1!`, `ESZ2026`, `MES1!` | SPX | ES − SPX |
| `NQ1!`, `MNQ1!` | NDX | NQ − NDX |
| `RTY1!`, `M2K1!` | RUT | RTY − RUT |

- Cada nivel y cada barra se dibuja en `strike + base`; las etiquetas muestran el strike del índice y el precio en el futuro (`VOL+ 0DTE 6850 → 6881.25`).
- El precio del futuro lo da el propio gráfico: `getSeries().data().last().value` es `[t, o, h, l, c, v]` (comprobado). El del índice, el `spot` del perfil.
- **En horario regular**, la base es en vivo: el cierre de la última vela del futuro menos el `spot` del perfil, suavizada (media de los últimos minutos) para que los niveles no tiemblen.
- **Fuera de horario** el índice no se mueve y la base en vivo sería falsa: se congela la del cierre de las 16:00 ET (la vela del futuro a esa hora, `bars().searchByTime`, menos el cierre del índice).
- Si el futuro en TradingView va con retraso (CME sin suscripción de datos en tiempo real), la base en vivo estaría mal: se detecta y se usa la del cierre, avisándolo en la pastilla de estado.
- Opciones sobre el futuro (ES FOP) directamente: fuera de esta versión; exigiría que el backend perfilase FOP y la suscripción a CME en IB.
