# TradeGamma — Spec v1

Fecha: 2026-10-22 · Estado: aprobado en sesión de diseño

> Desde el 2026-10-30 la interfaz está en inglés (`docs/adr/0001-ui-in-english.md`): los textos de la interfaz que cita este documento son los antiguos en español; los vigentes están en el código y en `CLAUDE.md`.

Dashboard local para ver el mapa de gamma exposure (GEX) de cualquier ticker con opciones en Interactive Brokers (ETFs como SPY y QQQ, acciones como AAPL y TSLA, índices como SPX, NDX y RUT) sobre su gráfico de velas, con los niveles clave y actualización en vivo.

Referencia visual: [`reference.png`](reference.png) (GEXState FLOW, SPY 5m, 22 oct 2026).

## 1. Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Velas + perfil horizontal de GEX por strike sobre el mismo eje de precios | Heatmap strike × vencimiento | Es lo que muestra la referencia |
| Herramienta local, un usuario, `127.0.0.1`, sin auth | Servicio multiusuario | Corre junto a TWS/Gateway; los datos de IB no se pueden redistribuir |
| Acciones, ETFs e índices (`Index`) desde la v1 | Solo `Stock` | "Cualquier ticker"; SPX es el mercado de gamma más relevante |
| Métrica seleccionable VOL / OI, VOL por defecto | Solo OI | La referencia usa volumen ("FLOW"); el OI no se mueve en todo el día |
| Solo los 2 primeros vencimientos; strikes a ±2 movimientos esperados de cada uno (como mucho ±3% del spot) | Muchos vencimientos agregados; ±3% fijo | Unos 110 contratos en SPY, frente a 180 con ±3%: carga en segundos, no en minutos, y la escala de precios se ajusta a los strikes que importan |
| Grabar cada foto en SQLite desde la v1 | Solo en vivo | IB no da históricos de opciones vencidas: lo que no se graba se pierde |
| Gamma de IB, con Black-Scholes propio solo si falta | Black-Scholes siempre | Coincide con lo que muestra TWS |
| Zero gamma por cruce entre strikes | Barrido de spot ("gamma flip") | Coincide con la referencia (§7.5) |
| Refresco por lotes de 80 contratos cada 60 s | Streaming permanente | Las 100 líneas de datos de IB se reparten con TWS y trade-kit |
| FastAPI + uvicorn | Flask | `ib_async` es asyncio; con Flask haría falta un hilo puente |
| React + Vite + TypeScript + Lightweight Charts v5 | ECharts, D3 | Velas y líneas de precio de serie; el perfil va como plugin propio |
| Proyecto independiente que copia el patrón de conexión de trade-kit | Depender de trade-kit | trade-kit es un TUI; aquí solo hace falta la conexión |

## 2. Glosario

Está en [`GLOSSARY.md`](../GLOSSARY.md), en la raíz del repo.

## 3. Arquitectura

```
TWS / IB Gateway (localhost, puerto autodetectado)
        │  ib_async (asyncio)
┌───────▼──────────────────────────────────────────┐
│ backend: FastAPI + uvicorn en 127.0.0.1:8000     │
│   ib_conn → contracts → chain → gex (puro)       │
│   scheduler · store (SQLite) · candles · api     │
└───────┬───────────────────────────┬──────────────┘
        │ REST + WebSocket          │
┌───────▼───────────────────┐   data/tradegamma.sqlite
│ frontend: Vite dev server │
│ React + TS + Lightweight  │
│ Charts v5                 │
└───────────────────────────┘
```

Un solo bucle asyncio, el de uvicorn. La conexión a IB se abre en el `lifespan` de FastAPI. No usar `util.patchAsyncio()` ni `nest_asyncio`.

## 4. Estructura del repo

```
trade-gamma/
├── backend/
│   ├── pyproject.toml        # uv, Python ≥ 3.12
│   ├── .env.example
│   ├── main.py               # entrada: arranca uvicorn
│   ├── src/
│   │   ├── config.py         # Config.from_env()
│   │   ├── models.py         # dataclasses puras: Snapshot, ContractRow, Profile…
│   │   ├── ib_conn.py        # conexión, descubrimiento de puerto, reconexión, estado
│   │   ├── contracts.py      # ticker → subyacente, cadena, vencimientos, strikes, horario
│   │   ├── spot.py           # streaming del spot del subyacente
│   │   ├── level1.py         # la línea de Level 1 de cada ticker, compartida
│   │   ├── liquidity.py      # operaciones del ticker → grupos (burbujas)
│   │   ├── book.py           # libro del ticker → muestras (mapa de liquidez)
│   │   ├── chain.py          # ciclo por lotes → Snapshot
│   │   ├── gex.py            # cálculo puro: GEX, mayores, ZG, Black-Scholes
│   │   ├── store.py          # SQLite
│   │   ├── candles.py        # velas históricas + keepUpToDate
│   │   ├── search.py         # búsqueda de tickers en IB (reqMatchingSymbols)
│   │   ├── streams.py        # suscripción de IB compartida entre clientes WebSocket
│   │   ├── subscriptions.py  # a qué está suscrito cada cliente WebSocket
│   │   ├── scheduler.py      # ciclos, watchlist + activos, horario regular
│   │   └── api.py            # rutas REST + WebSocket; su lifespan conecta IB (y arranca el scheduler)
│   └── tests/
├── frontend/
│   ├── package.json
│   ├── vite.config.ts        # proxy /api y /ws → 127.0.0.1:API_PORT (leído de backend/.env)
│   └── src/
│       ├── App.tsx
│       ├── api.ts · ws.ts · types.ts · time.ts (horas en ET)
│       ├── launcher.ts       # modelo del lanzador (§8.5), con launcher.test.ts; recents.ts
│       ├── liquidity.ts      # modelo de las burbujas y del mapa de liquidez (§8.2), con liquidity.test.ts
│       ├── shortcut.ts       # los atajos de teclado (§8.6), con shortcut.test.ts
│       ├── account.ts        # el modelo del cajón de la cuenta (§8.7), con account.test.ts
│       ├── indicators.ts     # los indicadores (§8.2), con indicators.test.ts; indicatorLayers.ts
│       ├── components/       # TopBar, IndicatorsMenu, SessionPicker, TickerLauncher, TickerIcon, IntervalDialog, ShortcutsHelp, AccountDrawer, Legend, StatusBadge, Tooltip, ProfileTime
│       └── chart/            # GexChart, gexProfilePrimitive, levelLabelsPrimitive, bubblesPrimitive, heatmapPrimitive, indicatorsPrimitive
└── docs/
    ├── SPEC.md
    └── reference.png
```

Como en trade-kit, `main.py` queda en la raíz de `backend/` y los módulos de `src/` usan imports relativos.

Arranque: `cd backend && uv run main.py`, y en otra terminal `cd frontend && npm run dev`.

## 5. Configuración (`backend/.env`)

| Variable | Default | Descripción |
| --- | --- | --- |
| `IB_HOST` | `127.0.0.1` | Host de TWS/Gateway |
| `IB_CLIENT_ID` | `11` | Debe ser distinto del de trade-kit (`1`) para poder correr los dos a la vez |
| `GEX_CYCLE_SECONDS` | `60` | Periodo del ciclo |
| `GEX_BATCH_SIZE` | `80` | Contratos por lote (las 100 líneas de IB se comparten) |
| `GEX_BATCH_TIMEOUT` | `3` | Espera por lote desde el último dato que llegó, en segundos |
| `GEX_EM_MULTIPLE` | `2` | Ventana de strikes de cada vencimiento: ±este múltiplo de su movimiento esperado |
| `GEX_STRIKE_WINDOW_PCT` | `3` | Tope de la ventana de strikes (±% alrededor del spot), y la ventana cuando no hay EM |
| `DB_PATH` | `data/tradegamma.sqlite` | Base de datos de grabaciones y de la caché de velas |
| `CANDLE_HISTORY_SESSIONS` | `20` | Sesiones de velas de cada carga (la historia), la última incluida, en todos los intervalos; también las de cada tramo anterior bajo demanda (spec 28) |
| `PREMARKET_CANDLES` | `false` | Trae también las velas del premarket (4:00 a 9:30 ET) de 1m, 2m, 3m, 5m, 10m, 15m y 30m, con una franja de fondo distinta (spec 30); Alt+Shift+E lo alterna |
| `LIQ_DEPTH_ROWS` | `50` | Filas del libro por lado que se piden a IB (el máximo que dé sin cortar: §11.14) |
| `LIQ_SAMPLE_SECONDS` | `2` | Cada cuánto se toma una muestra del libro (§7.10) |
| `API_PORT` | `8000` | Puerto del backend (siempre en `127.0.0.1`) |
| `LOG_LEVEL` | `INFO` | DEBUG, INFO, WARNING, ERROR |

No hay `IB_PORT`: se prueban 7497 y 7496 (TWS) y luego 4002 y 4001 (Gateway), igual que `IBClient._discover_port` en trade-kit. Como aquí solo se leen datos, da igual que la cuenta sea paper o live.

## 6. Comportamiento

- **En horario regular** (según el `liquidHours` del subyacente, que ya cuenta festivos y medias sesiones), cada `GEX_CYCLE_SECONDS` se refrescan la watchlist y los tickers activos, se graba cada foto y se envía por WebSocket.
- **Fuera de horario**, en fines de semana y en festivos no se pide nada a IB. La vista muestra la última foto grabada. Si un ticker no tiene ninguna grabación, se hace una carga única con `reqMarketDataType(2)`, marcada como `frozen` ("cierre" en la UI).
- **El 1.er vencimiento cambia en la apertura** de la sesión siguiente, no a las 16:00. Después del cierre se sigue viendo la última foto del día, con su 0DTE.
- **El backend se arranca a mano.** No hay servicio de arranque automático en la v1: mientras no está en marcha, no se graba nada.

## 7. Backend

### 7.1 Conexión (`ib_conn`)

- Descubrimiento de puerto copiado de trade-kit (`port_listening`, `_discover_port`).
- Las líneas de las opciones de cada foto se piden con `reqMarketDataType(2)`: en horario regular IB da con él los datos en vivo, y fuera de él los últimos al cierre, porque entonces las líneas en vivo no traen greeks (§11.2). Después de cada lote se vuelve al tipo 1, el del spot.
- Reconexión automática cuando IB se desconecta, con esperas de 1, 2, 4… hasta 60 s. TWS y Gateway se reinician solos una vez al día. Al reconectar se vuelven a suscribir el spot y las velas activas.
- El estado (`connected` / `disconnected`) se publica por WebSocket.

### 7.2 Ticker, cadena y horario (`contracts`)

- **Resolución del ticker.** Los índices conocidos van con `Index`: `SPX` en CBOE, `NDX` en NASDAQ y `RUT` en RUSSELL. Todo lo demás va con `Stock(symbol, 'SMART', 'USD')`, que cubre acciones y ETFs. Si `qualifyContracts` no lo reconoce, la API responde 404.
- **Cadena.** Se pide con `reqSecDefOptParams(symbol, '', secType, conId)`. Se quedan las entradas con `exchange == 'SMART'` y `multiplier == '100'`, y se fusionan sus trading classes por fecha de vencimiento. En una acción o un ETF entran todas. En un índice, solo sus dos: SPX con SPXW, NDX con NDXP, RUT con RUTW (SPX también lista `SPXO`, con un solo strike, que se deja fuera).
- **Vencimientos.** Las 2 primeras fechas que sean iguales o posteriores a la fecha de la sesión y tengan contratos que aún se negocian. Las series AM-settled (los mensuales de SPX, NDX y RUT, cuya trading class se llama como el índice) dejan de negociarse el día antes de su vencimiento. IB las lista con ese último día de negociación (§11.3), así que su vencimiento es el día siguiente a la fecha de IB:
  - el jueves de antes, el mensual entra en el vencimiento del viernes, fusionado con la serie PM de ese día; el 0DTE del jueves es solo la serie PM;
  - el viernes ya no se negocia: se excluye y la fecha se queda solo con la serie PM.
- **Strikes.**
  - Una vez por sesión se califican los contratos call y put de los dos vencimientos en una banda de ±2 × `GEX_STRIKE_WINDOW_PCT`. Se piden los `ContractDetails` de cada vencimiento (una petición por vencimiento y trading class) y se quedan los de la banda, así que los strikes que IB no tiene en ese vencimiento ya no aparecen: la lista de `reqSecDefOptParams` es la unión de todos los vencimientos. En SPY son unos 5 s, frente a unos 9 s calificando cada contrato, y sin un "Error 200" por cada strike que no existe.
  - En cada foto se usan los de esa caché que estén en la ventana de strikes de su vencimiento, alrededor del spot actual:
    - **Ancho:** ±`GEX_EM_MULTIPLE` × el EM de ese vencimiento (§7.5) en la foto anterior del mismo ticker. Se guarda como fracción del spot (EM / S) y se aplica al spot actual. Así no hace falta un lote previo, y la IV apenas cambia en un ciclo.
    - **Sin EM anterior** se usa ±`GEX_STRIKE_WINDOW_PCT`: en la primera foto tras arrancar el backend, en un vencimiento que no estaba en la foto anterior (el 2.º de la sesión siguiente), después de una foto `frozen` (la carga "cierre") y después de una foto sin IV ATM en ese vencimiento.
    - **Tope:** nunca más ancha que ±`GEX_STRIKE_WINDOW_PCT`, así que nunca cuesta más que antes.
    - **Mínimo:** siempre entran los 2 strikes más cercanos por debajo del spot (o en él) y los 2 más cercanos por encima, de los que IB tiene en ese vencimiento.
    - En SPY, con k = 2, son unos 110 contratos (2 lotes) en vez de 180 (3 lotes). Las fotos grabadas antes se quedan con su ±3%.
  - Si el spot se acerca al borde de la banda, se recalifica: en cuanto ±`GEX_STRIKE_WINDOW_PCT` se sale de la banda, se piden los de una banda nueva alrededor del spot actual. La ventana por EM nunca la supera, así que no hace que se recalifique.
  - **Un vencimiento que IB no lista** se queda en la foto, sin contratos: las barras y los niveles salen del otro. Si IB respondió con un error, se vuelve a pedir la banda en la foto siguiente. Si no respondió en el plazo (abajo), se registra un WARNING y se vuelve a pedir pasados 10 minutos (`RELIST_SECONDS`), no en cada foto, porque cada intento cuesta el plazo entero (§11.16). Los contratos que llegaron de una lista sin terminar no se usan: vienen con huecos, y una lista a medias daría un GEX falso sin decirlo.
- **Horario.** Sale del `liquidHours` de los `ContractDetails` del subyacente, que se piden una vez por sesión. IB escribe los días en que abre (`20261022:0930-20261022:1600`) y los que no (`20261024:CLOSED`), unos 6 días alrededor de hoy, en la zona del `timeZoneId` (`US/Eastern`).
- **Spot.** Streaming continuo del subyacente (1 línea): `last`, si no el punto medio, y si no `close`.
- **Plazo de respuesta** (`answers`, spec 14). IB puede dejar una petición sin responder: ni la termina ni da un error (§11.6, §11.16), y `ib_async` la espera para siempre. Por eso cada petición de la que depende una foto tiene un plazo de 30 s (`ANSWER_SECONDS`): calificar el ticker, su horario, su cadena, los contratos de cada vencimiento (las de una banda van a la vez, así que todas juntas tardan como mucho un plazo) y la foto del precio (§7.3). Pasado el plazo, los contratos de un vencimiento se tratan como arriba, y lo demás falla con `NoAnswer`, un `ConnectionError`: la API responde `503` (§7.8), y el ciclo registra un WARNING y sigue (§7.4). Las velas (60 s) y la búsqueda (4 s) ya tienen el suyo en `ib_async`.

### 7.3 Ciclo por lotes (`chain`)

Para un ticker:

1. Se toma el spot actual (una foto de mercado del subyacente, `reqTickers`, con el plazo de §7.2) y se seleccionan los contratos de los dos vencimientos dentro de la ventana de strikes de cada uno (§7.2), con el EM de la foto anterior del ticker. Al terminar la foto se guarda su EM por vencimiento, como fracción del spot, para la siguiente.
2. Los contratos se piden en lotes de como mucho `GEX_BATCH_SIZE`. Para cada uno: `reqMktData(c, genericTickList='101', snapshot=False)`. El tick 101 trae el OI, que no está disponible en modo snapshot.
3. Se espera a que cada contrato del lote tenga `modelGreeks`, volumen y OI, o a que pasen `GEX_BATCH_TIMEOUT` segundos sin que llegue ninguno de esos datos de ningún contrato. La espera se cuenta desde el último dato y no desde la petición, porque `ib_async` envía como mucho 45 mensajes por segundo: las peticiones de un lote de 80 tardan casi 2 s en salir, y detrás de las cancelaciones del lote anterior. Después se leen los datos y se cancelan todas las suscripciones (`cancelMktData`).
4. Por contrato:
   - **gamma** = `modelGreeks.gamma` (`gamma_source = 'ib'`).
   - **Si falta la gamma pero hay IV**, se calcula con Black-Scholes (`gamma_source = 'bs'`). La IV sale de `modelGreeks.impliedVol`; si no, de la media de las de `bidGreeks` y `askGreeks` que IB haya calculado (si solo hay una, esa). Una IV de 0 cuenta como que no hay.
   - **Si no hay ni gamma ni IV**, el contrato se descarta (gamma `NULL`).
   - **Volumen y OI que no llegan** cuentan como 0. El OI de una call se lee en `callOpenInterest` y el de una put en `putOpenInterest`.
   - **OI de la sesión.** El OI es el del cierre anterior y no cambia en toda la sesión, así que un contrato con OI 0 (que llegó así o no llegó) toma el último OI mayor que 0 que IB envió de él en una foto anterior de la misma sesión, si lo hay. Se recuerda en memoria, por ticker y sesión: una sesión nueva, o reiniciar el backend, empieza sin ninguno. Sin esto, un OI que no llegaba a tiempo hacía desaparecer la barra de OI de su strike durante una foto.
5. El resultado es una `Snapshot(symbol, session_date, ts, spot, data_mode, expirations, rows)`. Lleva sus dos vencimientos aunque alguno no tenga contratos en la ventana: las barras son siempre del 1.º. Su modo de datos es `frozen` si IB marca alguna de sus líneas como congelada (`marketDataType` 2), y si no `live`.

Solo hay un lote en curso a la vez entre todos los tickers (un `asyncio.Lock` global). `ib_async` ya limita por su cuenta el ritmo de peticiones.

### 7.4 Planificador (`scheduler`)

- Los tickers del ciclo son la watchlist más los activos. Un ticker activo que no está en la watchlist también se graba.
- Los tickers del ciclo se procesan uno detrás de otro, cada uno en su horario regular; fuera de él, solo un ticker sin ninguna grabación, con una carga única `frozen`. Si un ciclo dura más que `GEX_CYCLE_SECONDS`, el siguiente empieza en cuanto termina y se registra un WARNING.
- Un ticker activo deja de serlo cuando se va su último cliente. Si estaba esperando su foto, el ciclo deja de esperarla y sigue con el siguiente; la foto sigue para quien más la haya pedido. Así, un ticker al que IB tarda en responder, o no responde, no retiene a los demás.
- Si IB falla con un ticker (sin precio, sin permisos, desconectado, sin responder en el plazo de §7.2), se registra un WARNING y el ciclo sigue con los demás. Así, un ticker de la watchlist al que IB no responde (que no tiene clientes que se vayan) no atasca el ciclo.
- Cada foto se graba, se convierte en perfil y se envía a los suscriptores de ese ticker.
- **Caché de velas de la watchlist.** Después de las fotos de todos los tickers, para que no retrase el perfil, el ciclo pone al día la caché de velas (§7.7) de cada ticker de la watchlist en 1m, 5m y 15m (`WATCHLIST_INTERVALS`, no todos los intervalos), aunque no tenga clientes. Los demás intervalos se guardan en la caché al mirarlos: todos serían 12 peticiones de 20 sesiones por ticker tras cada cierre, con el límite de peticiones históricas de IB. Va de un (ticker, intervalo) en otro, con la misma `CandleCache` que la API, así que comparte con ella la petición en curso.
  - Solo fuera del horario regular (mirado una vez por ticker), y `CandleCache.update` solo pide algo si la cobertura no llega al cierre de la última sesión: el fin de la última sesión cerrada según el `liquidHours` (antes en un día de media sesión), o las 16:00 ET del último día entre semana si hoy no ha cerrado ninguna. Así se pide una vez tras cada cierre, y nada hasta el siguiente.
  - En horario regular no pide nada: un ticker con clientes guarda sus velas en vivo, y uno sin clientes se pone al día al cierre.
  - Si IB falla con uno, WARNING, y sigue con los demás. `interrupt()` (IB caído) cancela también la puesta al día en curso.
- **Mercado.** `market` es `open` durante el horario regular de SPY: todos los tickers que se perfilan (acciones, ETFs e índices de EE. UU.) tienen el de NYSE. Se comprueba al arrancar y al empezar cada ciclo, y cada cambio se envía en un mensaje `status`.

### 7.5 Cálculo (`gex`, puro, sin IB)

- **GEX por contrato**, con métrica m ∈ {VOL, OI}:
  `gex = signo × Γ × N_m × multiplier × S² × 0.01`
  - signo = +1 en calls y −1 en puts (supuesto clásico: dealers largos en calls y cortos en puts);
  - N_VOL = volumen, N_OI = OI;
  - S = spot de la foto.
- **GEX neto por strike**, para cada vencimiento: la suma de la call y la put.
- **Barras**: el GEX neto por strike del 1.er vencimiento.
- **Niveles mayores**, para cada vencimiento: el strike con el neto máximo > 0 y el strike con el neto mínimo < 0. Si no hay ninguno, el nivel no se muestra.
- **Zero gamma**, sobre el 1.er vencimiento y con la métrica correspondiente:
  - Se ordenan los strikes y se ignoran los de neto = 0.
  - En cada par de strikes consecutivos con signo opuesto se interpola: `zg = k_a + |n_a| / (|n_a| + |n_b|) × (k_b − k_a)`.
  - Si hay varios cruces, se elige el más cercano al spot. Si no hay ninguno, vale `null`.
  - Comprobado con la referencia: 763 (≈ −3 px) y 764 (≈ +132 px) dan 763,02, y la referencia muestra `ZG VOL · 763.04`.
- **Black-Scholes** (solo cuando falta la gamma):
  - `Γ = φ(d1) / (S σ √T)`, con `d1 = (ln(S/K) + σ²T/2) / (σ√T)` y r = q = 0, que es despreciable a estos plazos.
  - `T = max(minutos hasta el vencimiento, 1) / 525600`.
  - El vencimiento es a las 16:00 ET en las series PM y a las 09:30 ET en las AM.
- **DTE**: días naturales entre la sesión y el vencimiento.
- **Movimiento esperado (EM)**, para cada vencimiento: `EM = S × IV_ATM × √T`, a 1σ y en dólares.
  - S = spot de la foto.
  - La IV de un strike es la media de las IV de sus contratos que la tengan (call y put, y todas sus trading classes).
  - IV_ATM: se interpola linealmente entre los dos strikes del vencimiento que rodean al spot. Si uno de los dos no tiene IV, se usa la del otro. Si no la tiene ninguno, o el vencimiento no tiene filas, no hay EM (`null`).
  - `T = max(minutos hasta las 16:00 ET del día del vencimiento, 390) / 525600`: va hasta el cierre también si el vencimiento tiene una serie AM, y nunca es menor que una sesión regular (6,5 h), para que el EM de un 0DTE no se hunda hacia el cierre.
  - Solo usa datos grabados, así que también lo tienen las fotos grabadas antes de que existiera.

### 7.6 Persistencia (`store`)

SQLite con el `sqlite3` de la librería estándar. Las escrituras van por `asyncio.to_thread` para no bloquear el bucle.

```sql
CREATE TABLE IF NOT EXISTS snapshot (
  id           INTEGER PRIMARY KEY,
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,   -- YYYY-MM-DD (ET)
  ts           TEXT NOT NULL,   -- ISO-8601 UTC
  spot         REAL NOT NULL,
  data_mode    TEXT NOT NULL,   -- 'live' | 'frozen'
  expirations  TEXT NOT NULL    -- 'YYYY-MM-DD,YYYY-MM-DD': los dos vencimientos
);
CREATE INDEX IF NOT EXISTS snapshot_lookup ON snapshot (symbol, session_date, ts);

CREATE TABLE IF NOT EXISTS contract_row (
  snapshot_id   INTEGER NOT NULL REFERENCES snapshot (id),
  expiration    TEXT NOT NULL,  -- YYYY-MM-DD
  strike        REAL NOT NULL,
  opt_right     TEXT NOT NULL,  -- 'C' | 'P'
  trading_class TEXT NOT NULL,
  multiplier    INTEGER NOT NULL,
  gamma         REAL,           -- NULL = descartado
  gamma_source  TEXT,           -- 'ib' | 'bs' | NULL
  iv            REAL,
  volume        REAL NOT NULL,
  oi            REAL NOT NULL
);
-- Grupos de operaciones (§7.10), una fila por grupo; solo en horario regular
CREATE TABLE IF NOT EXISTS trade_group (
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,   -- YYYY-MM-DD (ET)
  time         INTEGER NOT NULL, -- segundo, Unix
  side         TEXT,            -- 'buy' | 'sell' | 'mid' | NULL (fuera de bolsa)
  venue        TEXT NOT NULL,   -- 'exchange' | 'off'
  price        REAL NOT NULL,   -- medio ponderado por volumen
  volume       REAL NOT NULL,   -- acciones
  prints       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_group_session ON trade_group (symbol, session_date, time);
-- Muestras del libro (§7.10), una fila por muestra; solo en horario regular
CREATE TABLE IF NOT EXISTS book_sample (
  symbol       TEXT NOT NULL,
  session_date TEXT NOT NULL,   -- YYYY-MM-DD (ET)
  time         INTEGER NOT NULL, -- Unix, segundos
  levels       BLOB NOT NULL    -- {"bids": [[precio, tamaño], …], "asks": […]} en JSON, comprimido con zlib
);
CREATE INDEX IF NOT EXISTS book_sample_session ON book_sample (symbol, session_date, time);
```

Tamaño de `book_sample` (estimación **sintética**, no de un día real: 11.700 muestras, 50 niveles por lado, precios que se mueven un céntimo y tamaños al azar): unos 5 MB al día por ticker en la base de datos. La medida con un día real de SPY queda pendiente.

- Se guardan los datos crudos y el perfil se calcula al leer. Así, si cambia la fórmula, el cambio se aplica también a todo lo grabado.
- Son unos 72.000 registros al día por ticker, pocos MB.
- La lista de perfiles de una sesión es "último" más, por cada marca de :00, :15, :30 y :45, la última foto anterior o igual a esa hora.

La **caché de velas** (§7.7) va en dos tablas más de la misma base:

```sql
CREATE TABLE IF NOT EXISTS candle (
  symbol       TEXT NOT NULL,
  interval     TEXT NOT NULL,     -- '1m' | '2m' | … | '30m' | '1h' | … | '4h' (§7.7)
  time         INTEGER NOT NULL,  -- inicio de la vela, Unix s
  session_date TEXT NOT NULL,     -- YYYY-MM-DD (ET)
  open         REAL NOT NULL,
  high         REAL NOT NULL,
  low          REAL NOT NULL,
  close        REAL NOT NULL,
  volume       REAL,              -- NULL = sin volumen (§7.7)
  PRIMARY KEY (symbol, interval, time)
);
CREATE INDEX IF NOT EXISTS candle_session ON candle (symbol, interval, session_date);

CREATE TABLE IF NOT EXISTS candle_cover (
  symbol   TEXT NOT NULL,
  interval TEXT NOT NULL,
  through  TEXT NOT NULL,         -- ISO-8601 UTC: hasta aquí, sin huecos
  PRIMARY KEY (symbol, interval)
);
```

- Las velas se escriben con upsert por `(symbol, interval, time)`: una vela que se guardó en curso la sobrescribe la siguiente carga.
- La **cobertura** es el instante (`through`) hasta el que la caché de un ticker e intervalo está completa, sin huecos, desde su primera vela. Después de una petición a IB, es el momento de la petición, o el cierre de la sesión pedida si es pasada. Después de guardar una vela en vivo (§7.7), su fin, siempre que la cobertura ya llegara a su inicio. Nunca retrocede.
- No se purga: son unas 500 filas por sesión y ticker en 1m, 5m y 15m, los de la watchlist; los demás intervalos, menos.

Los **dibujos** del usuario (spec 15, ADR 0002) van en otra tabla de la misma base, sin IB:

```sql
CREATE TABLE IF NOT EXISTS drawing (
  symbol TEXT NOT NULL,
  id     TEXT NOT NULL,  -- UUID que da el navegador
  kind   TEXT NOT NULL,  -- 'hline', 'trend', 'long', 'short'
  data   TEXT NOT NULL,  -- JSON del dibujo sin id ni kind: {"price": 763.53}, {"points": [{"time": 1793368838, "price": 696.74}, …]}, {"entry": 763.53, "stop": 762.33, "target": 765.93, "start": 1793368838, "end": 1793370038}
  PRIMARY KEY (symbol, id)
);
```

- `drawings(symbol)` da los del ticker en el orden en que se crearon (por `rowid`); `save_drawing(symbol, drawing)` hace upsert por `(symbol, id)` sin cambiar su `rowid`, así que uno reemplazado no cambia de sitio, y el mismo id en otro ticker es otro dibujo, nunca uno que se mueve de ticker; `delete_drawing(symbol, id)` borra uno del ticker (el de otro ticker con ese id, no) y `delete_drawings(symbol)` todos los del ticker.

### 7.7 Velas (`candles`)

- **Intervalos** (`INTERVALS`): los tamaños de barra de IB de minutos y horas, menos 8 h (más larga que una sesión). En este orden, el intervalo y su `barSizeSetting`: `1m` `1 min`, `2m` `2 mins`, `3m` `3 mins`, `5m` `5 mins`, `10m` `10 mins`, `15m` `15 mins`, `20m` `20 mins`, `30m` `30 mins`, `1h` `1 hour`, `2h` `2 hours`, `3h` `3 hours`, `4h` `4 hours`. El intervalo es lo que viaja por la API y el WebSocket y la clave de la caché. La caché de la watchlist (§7.4) solo se pone al día en 1m, 5m y 15m (`WATCHLIST_INTERVALS`).
- **Sesión en curso:** `reqHistoricalData(subyacente, endDateTime='', durationStr='1 D', barSizeSetting=<el del intervalo>, whatToShow='TRADES', useRTH=True, keepUpToDate=True)`.
  - Hay una sola suscripción por (ticker, intervalo), compartida entre todos los clientes WebSocket, y se cancela cuando no queda ninguno.
  - Cada actualización se envía como mensaje `candle`.
  - Solo da las actualizaciones y las dos últimas velas para ponerse al día; la historia llega por REST.
  - Cuando llega una vela nueva, la que acaba de cerrar (`bars[-2]`) se guarda en la caché de velas (§7.6). La cobertura avanza hasta su fin solo si ya llegaba a su inicio, así que nunca tapa un hueco: la siguiente carga se lo pide a IB. Así, si IB cae a media sesión, la caché llega hasta la caída.
  - La vela en curso no se guarda en cada actualización: se pierde como mucho una. Un fallo al escribir (`OSError`, `sqlite3.Error`) es un WARNING, y el stream sigue enviando velas. Al cancelar la suscripción se cancela también lo que quede por escribir.
- **Volumen:** cada vela lleva el de su barra (`BarData.volume`), en acciones. Un volumen de 0 o menos se envía como `null`: IB da 0 en las velas de los índices (SPX, NDX, RUT), que no tienen volumen.
- **Historia:** cada carga (`/api/candles`, §7.8) trae las últimas `CANDLE_HISTORY_SESSIONS` (20) sesiones, la última incluida: las que acaban en la sesión en curso (o la última), o en la sesión pasada pedida. Salen de la **caché de velas** (§7.6), y a IB solo se le pide lo que falta en ella, sin `keepUpToDate` (`CandleCache`):
  - **En frío** (la caché no tiene la historia entera): `durationStr='20 D'`, con `endDateTime` vacío (hasta ahora) o al cierre de la sesión pasada. Con `useRTH=True`, «N D» cuenta sesiones (§11.9).
  - **En caliente:** desde la sesión en que acaba la cobertura hasta ahora (o hasta la sesión pedida), esa incluida. Se piden tantas sesiones como días entre semana hay en ese tramo, porque los festivos no se saben de antemano: alguna de más, sin riesgo, porque la caché se escribe con upsert.
  - Una historia que acaba antes de la primera vela de la caché se pide hasta esa vela, para que la caché no tenga huecos. Una sesión pasada que ya está en la caché, con su historia, no le pide nada a IB.
  - Una petición en curso por (ticker, intervalo) la comparten todos los que la piden. Una carga de la sesión en curso con la cobertura de hace menos de 15 s no pide nada: IB no admite dos peticiones idénticas en menos de 15 s. Tampoco una fuera del horario regular con la cobertura ya en el último cierre o después (`Contracts.last_close`). Una `date` que es la última sesión abierta (`Contracts.session`) se carga como la sesión en curso.
  - IB responde a un error, o a una petición que no contesta en 60 s, sin velas (ib_async): se trata como un fallo de IB (abajo). La cobertura no avanza, y esas sesiones se vuelven a pedir en la siguiente carga.
- **Sin IB** (`ib.isConnected()` falso), la historia sale solo de la caché, con el ticker en mayúsculas y sin espacios como clave, también la de una sesión pasada. Sin ninguna vela que servir es un `503`, no un `404`: sin IB no se puede saber si el ticker existe.
- Si IB falla a mitad de una carga (`ConnectionError`: ib_async falla así las peticiones pendientes cuando se cae la conexión; o no manda ninguna vela), se sirve lo que tenga la caché, con un WARNING; si no tiene nada, el `503`. Igual con una carga que espera a IB cuando se cae, aunque IB no la haga fallar: `interrupt()` (§7.4) cancela las peticiones en curso (`CandleCache.abort()`).

### 7.8 API

REST (JSON):

| Método | Ruta | Respuesta |
| --- | --- | --- |
| GET | `/api/health` | `{"ib": "connected" \| "disconnected", "market": "open" \| "closed"}` |
| GET | `/api/profile/{symbol}?snapshot=latest\|<id>` | Perfil (ver abajo) |
| GET | `/api/sessions/{symbol}` | `["2026-10-22", …]` (fechas con grabaciones) |
| GET | `/api/profiles/{symbol}?date=YYYY-MM-DD` | `[{"id": 1842, "label": "último" \| "10:15", "ts": "…"}]` |
| GET | `/api/snapshots/{symbol}?date=YYYY-MM-DD` | `[{"id": 1842, "ts": "…"}]`: todas las fotos grabadas de la sesión (la de hoy sin `date`), la más antigua primero, sin pedir nada a IB: las que recorre el replay (§8.3) |
| GET | `/api/candles/{symbol}?interval=1m\|2m\|…\|4h&date=YYYY-MM-DD` | `[{"time", "open", "high", "low", "close", "volume"}]`: la historia (20 sesiones) que acaba en `date`, o en la última sesión (`volume` `null` si no hay, §7.7); `interval` es uno de los de §7.7 (`5m` si no se da), y otro es un `422` |
| GET | `/api/liquidity/{symbol}?date=YYYY-MM-DD` | `{"symbol", "session_date", "samples": [{"time", "bids": [[precio, tamaño]…], "asks": […]}], "groups": [{"time", "side", "venue", "price", "volume", "prints"}]}`: lo grabado de esa sesión (la de hoy sin `date`), sin pedir nada a IB (las muestras del libro, en orden de tiempo, y los grupos); listas vacías sin grabaciones o en un índice, 400 con una `date` mal escrita; va comprimida (gzip). |
| GET | `/api/search?q=…` | `[{"symbol": "AAPL", "name": "APPLE INC", "kind": "stock" \| "index", "exchange": "NASDAQ"}]` (§7.9) |
| GET | `/api/drawings/{symbol}` | `[{"id": "0b7c…", "kind": "hline", "price": 763.53}]`: los dibujos del ticker, en el orden en que se crearon (§7.6) |
| PUT | `/api/drawings/{symbol}/{id}` | `204`: crea el dibujo o lo reemplaza; el cuerpo es el dibujo (`{"kind": "hline", "price": 763.53}`) |
| DELETE | `/api/drawings/{symbol}/{id}` | `204`: lo borra; un id que no existe, sea un UUID o no, también es un `204` |
| DELETE | `/api/drawings/{symbol}` | `204`: borra todos los del ticker |

Los dibujos no piden nada a IB, así que funcionan con IB caído, y el ticker se normaliza (`symbol.strip().upper()`) como en `/api/profiles`. El cuerpo del `PUT` es una unión de pydantic discriminada por `kind`, `hline` (con un `price` finito), `trend` (`points`, exactamente dos `{"time", "price"}`: el instante en segundos Unix enteros y un precio finito) y `long` / `short` (`entry`, `stop` y `target`, precios finitos, y `start` y `end`, instantes en segundos Unix enteros); otro `kind`, un `price` que no es un número, una línea de tendencia sin sus dos puntos, una posición a la que le falta uno de sus cinco campos o un `id` que no es un UUID son un `422` (en el `PUT`; el id se guarda escrito como UUID, en minúsculas, y el `DELETE` lo busca igual).

WebSocket `/ws`:

- Del cliente al servidor: `{"type": "subscribe", "symbol": "SPY", "interval": "5m"}`, `interval` uno de los de §7.7. Sustituye a la suscripción anterior. Uno con otro intervalo se ignora, con un WARNING.
- Del servidor al cliente:
  - `{"type": "status", "ib": "connected", "market": "open"}`
  - `{"type": "spot", "symbol": "SPY", "price": 763.53, "ts": "…"}`
  - `{"type": "candle", "symbol": "SPY", "interval": "5m", "bar": {…}}`
  - `{"type": "profile", "profile": {…}}`
  - `{"type": "liquidity", "symbol": "SPY", "book": "off", "trades": "ok"}`: qué hacen el libro y las operaciones del ticker, cada uno `"ok"`, `"off"` (no se toma: fuera de horario, o un índice), `"no-subscription"` o `"limit"` (§7.10). Se envía al suscribirse un cliente y cada vez que cambia el estado de cualquiera de los dos.
  - `{"type": "trades", "symbol": "SPY", "groups": [{"time": 1792698903, "side": "buy" | "sell" | "mid" | null, "venue": "exchange" | "off", "price": 763.531, "volume": 12400, "prints": 37}]}`: los grupos de operaciones que se acaban de cerrar (§7.10), de una acción o ETF con el mercado abierto. `time` en segundos Unix, `price` el medio ponderado por volumen, `volume` en acciones.
  - `{"type": "book", "symbol": "SPY", "sample": {"time": 1792698902, "bids": [[763.52, 1200], [763.51, 3400]], "asks": [[763.53, 800], [763.54, 2100]]}}`: una muestra del libro (§7.10), cada `LIQ_SAMPLE_SECONDS`, de una acción o ETF con el mercado abierto. Los niveles son `[precio, tamaño]`, el mejor primero; sin libro, o vacío, no hay muestra.

Perfil (las barras, los `strikes` y la zero gamma son del 1.er vencimiento). Trae las dos métricas, así que cambiar entre VOL y OI no hace ninguna petición. `majors` lleva una entrada por vencimiento, en orden, y un nivel que no existe (§7.5) va como `null`. `strikes` suma, como las barras, el volumen y el OI de las trading classes de cada strike, y trae también los de los contratos descartados, con su IV a `null`. `discarded` cuenta los descartados de los dos vencimientos. Cada vencimiento lleva su `expected_move` (§7.5), en dólares, o `null` si no hay:

```json
{
  "symbol": "SPY",
  "snapshot_id": 1842,
  "ts": "2026-10-22T19:44:00Z",
  "session_date": "2026-10-22",
  "data_mode": "live",
  "spot": 763.53,
  "discarded": 2,
  "expirations": [
    { "date": "2026-10-22", "dte": 0, "expected_move": 3.92 },
    { "date": "2026-10-23", "dte": 1, "expected_move": 9.95 }
  ],
  "strikes": [
    { "strike": 765, "call_volume": 182340, "put_volume": 40211,
      "call_oi": 51200, "put_oi": 33870, "call_iv": 0.118, "put_iv": 0.124 }
  ],
  "metrics": {
    "VOL": {
      "bars": [{ "strike": 765, "net": 1.21e8, "call": 1.57e8, "put": -3.6e7 }],
      "majors": [
        { "dte": 0, "positive": 765, "negative": 762 },
        { "dte": 1, "positive": 770, "negative": 760 }
      ],
      "zero_gamma": 763.04
    },
    "OI": {
      "bars": [],
      "majors": [
        { "dte": 0, "positive": null, "negative": null },
        { "dte": 1, "positive": null, "negative": null }
      ],
      "zero_gamma": null
    }
  }
}
```

Errores:

- Un ticker que no existe devuelve `404 {"error": "…"}`.
- Si IB rechaza el precio del subyacente porque la cuenta no tiene permisos de esos datos (§11.1), el perfil devuelve `403 {"error": "…"}` con el mensaje de IB.
- Si IB está desconectado, lo que necesita IB devuelve `503`, pero lo grabado se sigue sirviendo: el perfil grabado y las velas de la caché (§7.7). Unas velas que no están en la caché son un `503`, también las de un ticker que no existe.
- Si IB no responde en el plazo a algo que necesita la foto (§7.2), el perfil devuelve `503 {"error": "IB didn't answer … in 30 s"}`. Un vencimiento que no lista no es un error: el perfil sale sin él.

### 7.9 Búsqueda (`search`)

- `reqMatchingSymbols(lo escrito)`: IB busca por símbolo y por nombre. Solo quedan los contratos `STK` en USD con `OPT` entre sus derivados (acciones y ETFs de EE. UU. con opciones, que IB no distingue), cada símbolo una vez, con su nombre (`description`) y su mercado principal (`primaryExchange`).
- Delante van los índices de §7.2 cuyo símbolo empieza por lo escrito, con su nombre fijo (S&P 500, Nasdaq 100, Russell 2000).
- Lo escrito vacío no pregunta a IB. IB no admite una búsqueda nueva hasta que responde la anterior, así que se hacen de una en una. Si IB no responde (ib_async se rinde a los 4 s), es un `503`.

### 7.10 Liquidez (`liquidity`)

Spec 09 (`.scratch/09-mapa-de-liquidez/`), las burbujas y el mapa de liquidez del ticker cargado y de la watchlist de liquidez; operaciones y libro, los dos grabados.

- **Flujo de operaciones** (`TradesStream`): uno por acción o ETF con clientes, compartido entre ellos y cancelado con el último. Pide `reqTickByTickData(contrato, "Last")` solo con el mercado abierto (el `market` del scheduler: `Subscriptions.on_market` lo pide o lo cancela al abrir y cerrar). Un índice de §7.2 no pide nada.
- **Watchlist de liquidez** (`liq_watchlist`, que se elige solo en Settings, vacía hasta entonces; un índice se ignora con un WARNING): con el mercado abierto, cada ticker de la lista abre su flujo de operaciones y su libro sin clientes. Si el backend arranca con el mercado abierto, los abre en ese momento; al cerrar el mercado se cancelan todos los flujos, también los de los tickers cargados. Un cliente de un ticker de la lista usa su mismo flujo (ni otra suscripción ni otra línea de Level 1) y, al irse el último, el flujo sigue; uno fuera de la lista abre el suyo y lo cancela con su último cliente. Que el flujo use la línea no hace activo al ticker: el ciclo del GEX solo cuenta `gex_watchlist` y los que tienen clientes. Si IB falla al abrirlo, WARNING, y se reintenta al volver IB.
- **Línea de Level 1:** el bid/ask con el que se clasifica cada operación es el de la línea de Level 1 del ticker, la que también da el spot: una sola por ticker, que el flujo mantiene abierta mientras exista (`Level1Lines`). ib_async guarda un solo `Ticker` por contrato, y las operaciones llegan en ese mismo `Ticker`.
- **Grupos:** cada operación va al grupo de su segundo, su lado y su tipo de mercado, que lleva su precio medio ponderado por volumen, su volumen en acciones y su número de operaciones.
  - **Lado** (solo de bolsa): `buy` si el precio es ≥ el ask, `sell` si es ≤ el bid, `mid` entre medias o sin bid/ask todavía.
  - **Fuera de bolsa:** operaciones cuya `exchange` es la de las comunicadas a un TRF (`OFF_EXCHANGES`, §11.12): grupo aparte y sin lado (`null`).
  - Se ignoran las de tamaño 0 y las subastas de apertura y cierre, si sus condiciones especiales las marcan (`AUCTION_WORDS`, §11.12).
  - **Cierre:** un grupo se cierra al llegar una operación de un segundo posterior, o 0,5 s después de que acabe el suyo (se comprueba cada 0,25 s), siempre antes de un segundo. Los cerrados se envían juntos como un mensaje `trades` (§7.8).
- **Libro** (`BookStream`, `book.py`): uno por acción o ETF con clientes o en la watchlist, compartido y abierto y cancelado como el de operaciones, y solo con el mercado abierto. Pide `reqMktDepth(contrato, LIQ_DEPTH_ROWS, isSmartDepth=True)` sobre el subyacente en `SMART`: el libro SMART, la suma de las bolsas contratadas. Un índice no pide nada. Se cancela con `cancelMktDepth(contrato, True)`. ib_async lo guarda en el `Ticker` del contrato (`domBids`, `domAsks`), y con el error 317 (reset) lo vacía él mismo, así que se llena de nuevo con lo que llegue después. Al volver IB se pide otra vez (`reopen`).
- **Muestras:** cada `LIQ_SAMPLE_SECONDS`, el estado del libro en ese momento (precio y tamaño de cada nivel de bids y asks), enviado como un mensaje `book` (§7.8). Sin libro, o vacío, no hay muestra, y la siguiente sale en cuanto lo haya. El reloj es el inyectado, como en el scheduler.
- Al cancelar el flujo (cierra el mercado, o se va el último cliente), los grupos abiertos se envían. Al volver IB se piden otra vez las operaciones (`reopen`).
- **Grabación:** cada grupo que cierra el flujo se graba en `trade_group` (§7.6), por sesión (la fecha ET de su segundo), en segundo plano y en orden (`Subscriptions`, con el `Store`); solo hay flujo en horario regular. Un fallo de escritura es un WARNING. `GET /api/liquidity` (§7.8) lo devuelve. El frontend lo pide al cargar un ticker o una sesión (no al cambiar de intervalo) y le junta los grupos en vivo por `time`, `side` y `venue` (`mergeGroups`), así que el umbral del 1 % se calcula sobre toda la sesión y una recarga enseña las mismas burbujas.
- **Grabación del libro:** cada muestra que envía `BookStream` se graba en `book_sample` (§7.6) por sesión (la fecha ET de su hora), con sus niveles comprimidos, en segundo plano y en orden con los grupos (`Subscriptions`); solo en horario regular, un fallo de escritura es un WARNING. `GET /api/liquidity` las devuelve en `samples`, y el frontend las junta con las del WebSocket por `time` (`mergeSamples`), así que el mapa se ve al recargar, en una sesión pasada y en un perfil pasado.
- **Errores de IB** (`liquidity_message`, estado `Status`): el flujo escucha `errorEvent` de su contrato. Un rechazo por falta de suscripción (`NO_SUBSCRIPTION_ERRORS`, 10089) deja `trades: "no-subscription"` y no se vuelve a pedir hasta que el flujo se abra otra vez (se vuelve a abrir el mercado, o un cliente se suscribe de nuevo). Un rechazo por el límite de suscripciones tick a tick (`LIMIT_ERRORS`, 10190) deja `trades: "limit"` y se pide otra vez cada `RETRY_SECONDS` (60 s) hasta que entre; pasa a `"ok"` con la primera operación que llega. Los códigos son suposiciones hasta comprobarlos con TWS (§11.12).
  - **Errores del libro** (`BookStream`, mismo mensaje `liquidity`): `book` es `"ok"` con el libro pedido y admitido, `"off"` si no se toma (fuera de horario, o un índice). Un rechazo por falta de Level II (`NO_SUBSCRIPTION_ERRORS` de `book.py`, 10092) deja `book: "no-subscription"`: no se vuelve a pedir hasta que el flujo se abra otra vez. Un rechazo por el límite de símbolos de profundidad (`LIMIT_ERRORS`, 309; por ejemplo con un BookTrader abierto) deja `book: "limit"`: se pide otra vez cada `RETRY_SECONDS` (60 s) y, si IB no responde con un rechazo en `ANSWER_SECONDS` (1 s), pasa a `"ok"`. Al volver IB se pide otra vez el libro salvo con `no-subscription`. Un libro rechazado no da muestras; las operaciones siguen. Los códigos son suposiciones hasta comprobarlos con TWS (§11.12).
- **Regla de los 15 s:** IB no admite dos peticiones tick a tick del mismo instrumento con menos de 15 s (`REQUEST_GAP_SECONDS`). `Subscriptions` guarda la hora de la última de cada ticker, aunque su flujo se cierre, y una petición nueva (SPY → QQQ → SPY, o IB que vuelve enseguida) espera lo que falte.
- **IB caído** (`interrupt()`, desde `Subscriptions.interrupt()`): se cierran y envían los grupos abiertos y se deja de esperar operaciones y reintentos, sin cancelar nada (la conexión caída ya no tiene las líneas). Al volver IB, `reopen()` las pide otra vez, respetando los 15 s.
- **Mensaje `liquidity`:** `{"type": "liquidity", "symbol", "book", "trades"}` (§7.8). Se envía al suscribirse un cliente (puesta al día; un índice recibe `"off"`) y cada vez que cambia `trades` o `book`.
- **IB caído del libro** (`BookStream.interrupt()`, desde `Subscriptions.interrupt()`): deja de muestrear y se da por vencido el reintento por el límite, sin cancelar nada. Al volver IB, `reopen()` lo pide otra vez y muestrea de nuevo; con `limit` hace una sola petición, que es el primer reintento, y sigue cada minuto.

### 7.11 Cuenta (`account`)

Spec 21 (`.scratch/21-cuenta/`), ADR 0003: la cuenta de brokeraje, solo lectura y solo en memoria (nada va a SQLite ni a los logs).

- **Qué se lee:** la primera de las cuentas que IB administra (`managedAccounts()`), con `reqAccountUpdatesAsync` (los valores) y `reqPnL` (el P&L del día). La lectura de la cuenta no escribe nada; desde la spec 25 (ADR 0006) la conexión ya no es `readonly=True`, porque la app también envía órdenes.
- **Mensaje `account`:** `available`, `stale`, `account`, `mode` (`paper` si el número empieza por `D`, si no `live`), `accounts` (cuántas administra IB), `currency`, `net_liquidation`, `cash`, `buying_power`, `daily_pnl` y `daily_pnl_pct` (sobre el equity con que empezó el día: `net_liquidation − daily_pnl`). Un valor que IB no manda es `null`, nunca 0. Net Liq y Cash salen del ledger en moneda `BASE`, con el tag de TWS o el de Gateway (`$LEDGER-…`); Buying Power en `USD`.
- **Sin cuentas:** `{available: false}` y un WARNING; no se pide nada. **Un valor ausente:** un WARNING por conexión que dice cuál (IB ya ha mandado todo lo que va a mandar cuando contesta la petición). **P&L del día:** con el mercado cerrado y sin posiciones IB no manda ningún `pnlEvent` (`dailyPnL` queda `nan`), y el P&L es `null`.
- **Tenencias** (`positions`, las de acciones y opciones de `portfolio`, que IB mantiene al día con `reqAccountUpdatesAsync`): `id` (el `conId`), `symbol`, `sec_type`, `underlying` (el ticker que carga un clic: el símbolo de una acción u opción, `null` para lo que no es ticker, un futuro), `expiry`, `strike` y `right` (de una opción), `qty` (negativa si es corta), `cost` (`averageCost × qty`: el de una opción ya lleva su multiplicador), `market_value`, `unrealized` y `realized` con su `_pct` (sobre el valor absoluto del coste). El P&L viene de `reqPnLSingle` (uno por tenencia, pedido al aparecer y cancelado al cerrarse, también al parar); hasta que llega, el del portfolio. Un campo que IB deja sin rellenar (`nan` o `1.8e308`) no pisa lo que ya había. Ordenadas por valor de mercado, de mayor a menor.
- **Órdenes activas** (`orders`): `reqAllOpenOrders`, o sea las de todas las aplicaciones de la cuenta, y solo las vivas (`Submitted`, `PreSubmitted`, `PendingSubmit`). IB no avisa de las de otros clientes, así que se piden de nuevo cada `ORDERS_POLL_SECONDS` (5) mientras IB esté conectado y de cada respuesta sale la lista entera (una cancelada desde TWS desaparece). Cada fila: `id` (el `permId`, que crece con el tiempo), el instrumento como en las tenencias, `side`, `qty`, `type`, `limit` (de `LMT`, `STP LMT`, `LIT`), `stop` (de `STP`, `STP LMT`, `LIT`, `MIT`), `tif` y `status`. De la más reciente a la más antigua. Una petición sin respuesta deja la lista vacía con un WARNING.
- **Envío:** como mucho un mensaje por segundo: lo primero tras un segundo de silencio sale al momento, los cambios que siguen se juntan en uno.
- **IB caído:** `interrupt()` manda el último estado con `stale: true`, sin cancelar nada (la conexión que lo tenía se fue). **IB de vuelta:** `start()` pide de nuevo, con `stale: false`.
- **API:** `GET /api/account` (el último estado, o `503 {"error"}` si aún no hay) y, a un cliente de `/ws` que manda `{"type": "watch_account"}` (la página, al abrir), el estado al momento y cada cambio. Quien no lo pide no recibe `account`.

## 8. Frontend

React + Vite + TypeScript, con Lightweight Charts v5. El estado se lleva con React y un hook para el WebSocket, sin librería de estado aparte. Tema oscuro como el de la referencia. Se mantiene `attributionLogo` de Lightweight Charts, porque lo pide su licencia.

### 8.1 Layout (ver `reference.png`)

- **Disposición** (spec 17): la vista se divide en 1 a 6 **gráficos**, cada uno con su ticker, su intervalo, su vista (en vivo, una sesión o un perfil pasados) y sus **capas** (la métrica, **gex**, **liquidez** e **indicadores**). Siempre hay un **gráfico activo**, sobre el que actúan la barra superior, la de dibujo y los atajos (§8.6).
  - **Selector:** el desplegable **layout**, el primero de la barra superior; su botón, el icono de la disposición actual, y su panel, una fila por número de gráficos (1, 2, 3 y 4, con el número a la izquierda) con los iconos de su catálogo (`CATALOG` en `layout.ts`: `1`; `2-cols`, `2-rows`; `3-cols`, `3-rows`, `1-left-2-right`, `2-left-1-right`, `1-top-2-bottom`, `2-top-1-bottom`; `2x2`, `4-cols`, `4-rows`, `1-left-3-right`, `3-left-1-right`, `1-top-3-bottom`, `3-top-1-bottom`), dibujados en SVG de 18 × 14 px a partir de su árbol, la actual marcada y cada uno con su nombre de tooltip (`2 charts side by side`, `1 left, 2 right`, `2 × 2 grid`…). Elegir una la aplica y cierra el panel: se quedan los primeros gráficos, los que sobran se recuerdan, y si faltan vuelven primero los recordados y luego nacen copias del activo; si el activo queda fuera, pasa a serlo el 1.º.
  - **Sync charts** (spec 22): al pie del panel de **layout**, solo con más de un gráfico en pantalla, cuatro interruptores independientes, apagados por defecto: **Interval** (`interval`), **Indicators** (`indicators`), **GEX** (`metric` y `gex`) y **Liquidity** (`liquidity`). Con uno encendido, un cambio del usuario en el gráfico activo (los desplegables, el diálogo de intervalo, ⌥L y ⌥B) se aplica a todos los gráficos, también los recordados que no se ven; encenderlo copia al instante los valores del activo, apagarlo deja cada gráfico como está. Las cargas no propagan. Los interruptores se guardan en el layout (`sync`, `trade-gamma.layout`).
  - **Cuadrícula** (`LayoutGrid.tsx`): cada gráfico donde lo pone el árbol de su disposición, a sus tamaños; los gráficos son hermanos con la `key` de su índice, así que uno que sigue en otra disposición no se vuelve a crear ni recarga. Un gráfico estrecho recorta lo que no le cabe (la leyenda).
  - **Gráfico activo:** con más de uno, un borde de 1 px `--spot` por encima de lo que dibuja (con uno solo, sin borde). Un `pointerdown` en un gráfico lo activa y le da el foco antes de que lo oigan Lightweight Charts y los dibujos, que lo reciben igual: un dibujo se arrastra desde un gráfico que no estaba activo. Cada gráfico es enfocable (`tabIndex={0}`) y se llama `Chart 2: QQQ 5m`. Cambiar de activo vuelve la herramienta al cursor, descarta una línea de tendencia a medias y no deja nada seleccionado.
  - **Clic en una fila** de **Positions**, **Orders**, **Summary** o de la watchlist: un clic (o Enter) la carga en el gráfico activo, como el lanzador. Con ⌘ (Ctrl fuera de Mac) la **enfoca o abre** en su propio gráfico (`destinationOf` en `layout.ts`):
    1. si un gráfico ya lo muestra, pasa a ser el activo, sin recargar nada ni salir de su sesión o perfil pasados; con otro maximizado, se maximiza él. Un contrato lo muestra el gráfico con ese contrato; un ticker, el que lo tiene (también cargándolo) sin contrato. De varios, el activo y, si no, el primero;
    2. si no, se abre en el primer gráfico vacío;
    3. si no, la disposición crece un gráfico (`2-cols`, `3-cols`, `2x2`, `3-top-2-bottom`, `3x2`, sea cual sea la variante de antes) y se abre en el nuevo, con las capas y el intervalo del activo;
    4. con seis gráficos ocupados, reemplaza el del activo.

    El gráfico donde se abre queda activo y, si había uno maximizado, se vuelve a la disposición (salvo en el caso 4). El lanzador carga siempre en el activo.
  - **Divisores:** entre los hijos de cada división, 4 px de grueso (puntero `col-resize` / `row-resize`) con una línea de 1 px `--border` en medio, `--spot` sobre un fondo `--selected` al pasar o arrastrar. Arrastrar cambia los tamaños en vivo, moviendo solo los dos gráficos de cada lado, y ninguno baja de 160 × 120 px (`MIN_CHART_WIDTH`, `MIN_CHART_HEIGHT`, más el hueco del divisor, `DIVIDER`); se guardan al soltar. Doble clic reparte esa división a partes iguales. Cada disposición recuerda los suyos; en `2x2` cada fila mueve su divisor vertical por su cuenta.
  - **Cruz sincronizada:** la cruz del cursor de un gráfico sale en los demás (`crosshair.ts`, `CrosshairSync`): la línea vertical en la vela de su intervalo que contiene el instante bajo el cursor (`candleAt`; ninguna antes de su primera vela, después de que acabe la última, así que no en un gráfico de una sesión pasada, ni en un hueco entre velas), y la horizontal solo en los del mismo ticker, al mismo precio. Una cruz puesta así no enseña tooltips ni se vuelve a publicar (`setCrosshairPosition` no avisa de sí misma), y un gráfico oculto no la pone. Al salir del gráfico desaparecen todas.
  - **Maximizar:** ⌥Enter (§8.6) o el botón de la leyenda, con más de un gráfico: el activo ocupa la cuadrícula, sin borde ni divisores, y los demás se ocultan sin desmontarse, así que siguen recibiendo datos y no recargan al restaurar. Cambiar de disposición restaura. No se guarda.
  - Lo de cada ticker (spot, perfil en vivo, liquidez y dibujos) se pide y se guarda una vez y lo comparten sus gráficos: un dibujo hecho en SPY a 1m sale al momento en SPY a 5m, y se edita desde cualquiera de los dos.
  - El Estado guardado (en el backend, ADR 0013) recuerda la disposición, sus gráficos (también los recordados), su gráfico activo, sus tamaños y las capas de cada gráfico (`loadLayout` / `saveLayout`, en la llave `layout` del Estado guardado); no la vista de cada gráfico, que abre en vivo. La primera vez la toma de las claves de antes (`trade-gamma.interval`, `trade-gamma.gex-layers`, `trade-gamma.liquidity-layers`, `trade-gamma.indicators` y el primer reciente), que ya no se escriben.
- **Barra superior:** una sola fila de controles de 28 px, sin etiquetas encima: cada uno lleva dentro, a la izquierda de su valor, un icono de 14 px atenuado (`components/icons.tsx`: una lupa el ticker, un calendario la sesión, dos velas **velas**, barras desde el borde derecho **gex**, burbujas **liquidez** y una línea **indicadores**), y su nombre en el tooltip (`Candles`, `GEX`, `Liquidity · map ⌥L · bubbles ⌥B`…) y, oculto, para los lectores de pantalla.
  - **Tema** (spec 18): el desplegable **theme**, el último de la barra superior (icono de círculo partido y el nombre del tema), elige entre Midnight (el de siempre, por defecto), Slate, Mono, Daylight, Sora, Pastel y Deep. Cada fila lleva una muestra de 48 × 28 px del tema (su fondo, su rejilla y tres velas con su volumen). Es uno solo para toda la app y todos los gráficos, se aplica al momento sin recargar ni mover la vista, se recuerda en el Estado guardado (llave `theme`) y se aplica antes de pintar (script de `index.html`, que lee una copia en `localStorage`, `trade-gamma.theme`, que el backend corrige al cargar). Un tema da todos los tokens de `index.css`; lo que tiene significado (barras del GEX, burbujas, zonas, posiciones) conserva su verde y rojo ajustados al fondo. **Daylight** es claro (`color-scheme: light`): fondo blanco, zero gamma y líneas de dibujo oscuras, VWAP y SPOT más oscuros, teselas de logos en gris muy claro, y una rampa del mapa que oscurece con la intensidad (azul claro, azul, naranja, rojo oscuro opaco), de modo que los muros más fuertes son los más oscuros. **Sora**, claro también, sale de una paleta de TradingView: fondo gris claro `#f1f1f1`, sin rejilla, velas translúcidas al 71 % (alcista `#d0d4de`, bajista `#616e8d`) con mecha y borde negros, volumen en pizarra, y en las posiciones el objetivo azul (`#5575be` al 19 %) y el stop pizarra (`#596685` al 17 %); el resto de lo que tiene significado y la rampa son los de Daylight. **Pastel**, claro también: fondo blanco, sin rejilla, velas rellenas azul pastel (`#89b8f5`) al alza y rosa (`#ec87a8`) a la baja con mecha y borde gris oscuro (`#414141`), volumen y posiciones en el azul y rosa de sus velas; las barras del GEX y el resto de lo que tiene significado conservan los de Daylight (una barra VOL azul se confundiría con las de OI), y la rampa también. **Deep**, oscuro (paleta DeepCharts de TradingView): fondo `#0d0d0d`, sin rejilla, velas rellenas verde neón (`#03d600`) al alza y morado (`#5c2698`) a la baja con mecha y borde grises (`#808080`), volumen en esos colores; el resto de lo que tiene significado y la rampa son los de Midnight. La pantalla de arranque de la app de escritorio sigue siendo oscura.
  - ticker: un botón con la lupa y el ticker pedido, que abre el lanzador (§8.5); la pista `⌘K` (`Ctrl K` fuera de Mac) va en su tooltip, `Change ticker (⌘K)`;
  - sesión: las fechas con grabaciones más hoy;
  - desplegable **velas**, como el de **gex**; el botón muestra el intervalo (`5m`), y el panel, los intervalos de §7.7 en dos grupos, minutos (1m a 30m) y horas (1h a 4h), con el actual marcado; elegir uno lo aplica y cierra el panel, que también se cierra con un clic fuera o con Escape. Vale en vivo y en una sesión o un perfil pasados. Cada gráfico recuerda el suyo una vez cargadas sus velas, con la disposición; si no puede leerlo, o lo que guardó no es un intervalo, abre en 5m;
  - desplegable **gex**, con todo lo del GEX; el botón resume la métrica y el perfil (`VOL · último`), y el panel se cierra con un clic fuera o con Escape:
    - perfil: "último" y una foto cada 15 minutos;
    - métrica: VOL, OI o las dos (barras compuestas). Con una marcada, pulsar la otra la añade y pulsarla a ella la apaga; con las dos, pulsar una la quita; con ninguna, pulsar una la enciende sola. Con las dos apagadas no se dibuja nada de una métrica (barras, mayores, zero gamma y sus zonas, Net GEX) ni avisan las alertas de esos niveles; el movimiento esperado y SPOT siguen, los interruptores de barras, mayores y zero gamma quedan deshabilitados, el botón resume `off` y el compañero y los setups siguen con la última métrica encendida. Con las dos, la métrica de lo que solo admite una es VOL (el orden en que se marcaron no cambia nada), se dibujan los mayores de ambas y no la zero gamma (§8, barras compuestas), y el botón resume `VOL+OI`;
    - mostrar: un interruptor por cada cosa que dibuja (las barras, con una muestra de dos colores cuando son compuestas; los mayores de cada vencimiento, nombrados por su DTE, la zero gamma con sus zonas y el movimiento esperado), cada uno con una muestra de su línea o barra; cada gráfico los recuerda, con la métrica, y si no puede, empiezan todos encendidos, con una sola métrica;
  - desplegable **liquidez**, como el de **gex**; el botón resume las capas encendidas (`muros · burbujas`, `muros`, `burbujas` o `apagada`; `mapa` en lugar de `muros` con el mapa como puntos):
    - mostrar: el mapa (⌥L) y las burbujas (⌥B), cada uno con su muestra y su atajo;
    - burbujas de: compra, venta, entre bid y ask y fuera de bolsa, cada tipo con un círculo de su color; atenuados con las burbujas apagadas;
    - burbujas desde: el percentil del umbral, p95, p98, p99, p99,5 o p99,9;
    - mapa como: **muros** o **puntos** (spec 13), atenuado con el mapa apagado;
    - con muros, muros desde: la intensidad mínima de un muro, 40 %, 60 % u 80 %; y muros de: lo que dura como mínimo, 15 s, 30 s, 1 min, 2 min o 5 min;
    - con puntos, mapa desde: la intensidad mínima de una celda pintada, 5 %, 10 %, 20 %, 30 % o 50 %;
    - cada gráfico lo recuerda todo, y si no puede, empieza como al principio: todo encendido, p99, muros desde el 60 % de 1 min y puntos desde el 10 %;
  - desplegable **indicadores**, como el de **liquidez**; el botón resume los encendidos que se dibujan por su título, en orden (`VWAP · 20 · 200`), o `ninguno` (también mientras carga un ticker, sin velas): uno con aviso no se dibuja, así que no cuenta. El resumen, los avisos y las líneas salen de las mismas velas, las cargadas y las vivas: la vela en curso que completa N velas dibuja la media, la nombra en el resumen y le quita el aviso; el panel tiene un interruptor por indicador (**VWAP**, **SMA 20**, **SMA 50** y **SMA 200**), cada uno con una muestra de su línea en su color y, si lo tiene, su aviso atenuado: una media con velas pero menos de N dice "pocas velas a {intervalo}" (`pocas velas a 1h`), y el VWAP con velas y ninguna con volumen (un índice) dice "sin volumen" y su interruptor sale deshabilitado. El aviso no cambia lo guardado: el VWAP encendido vuelve a verse en un ticker con volumen. Cada gráfico recuerda cuáles están encendidos (`indicatorLayers.ts`), y si no puede, o la primera vez, ninguno;
  - "drawings not saved" mientras un cambio de los dibujos espera a guardarse y, a la derecha, el indicador de estado.
  - Todo, menos **layout**, el aviso de los dibujos y el estado, es del gráfico activo: lo enseña y lo cambia.
- **Barra lateral de dibujo** (spec 15, `DrawingToolbar`), del gráfico activo: una columna de 40 px a la izquierda de los gráficos, bajo la barra superior, que le quita ese ancho. Un botón con icono por herramienta, el cursor primero, luego la línea horizontal, la línea de tendencia y las posiciones larga y corta, con `aria-pressed` en la activa y un tooltip con su nombre y su atajo (`Horizontal line · ⌥H`, `Trend line · ⌥T`, `Long position · ⌥⇧U`, `Short position · ⌥⇧D`); abajo, **Remove all drawings**, deshabilitado sin dibujos, que pide confirmación (`ConfirmDialog`: `Remove all drawings of SPY?`, con **Cancel**, que tiene el foco, y **Remove**; Escape o **Cancel** cancelan; un clic fuera no hace nada). Todo deshabilitado mientras carga un ticker o hasta que lleguen sus dibujos (también si no se pudieron cargar: así **Remove all drawings** no borra lo que no se ve).
- **Leyenda** de cada gráfico, arriba a la izquierda: su ticker y su intervalo (`SPY · 5m`), con más de un gráfico el botón de maximizar y restaurar (`Maximize chart · ⌥Enter`, `Restore layout · ⌥Enter`), el día y la hora (ET) de la foto del perfil que muestra (`GEX · 24 oct, 15:44:12 ET`), su error o sus avisos, y una etiqueta por cada nivel mayor visible.
- **Gráficos:** ocupan el resto de la pantalla, en la disposición elegida.

### 8.2 Gráfico

- **Velas:** las de la última sesión de los datos (las de la misma fecha ET que la última vela) ocupan el ancho a la izquierda de la franja de las barras, y la última queda a 8 px de ella. La historia (§7.7) queda a la izquierda, a un arrastre de distancia; ⌥R vuelve a la última sesión. Una vela nueva que abre otra sesión pasa el ajuste a esa sesión. Las demás no reajustan: con la última vela a la vista, Lightweight Charts corre la vista una vela (`shiftVisibleRangeOnNewBar`) y la nueva queda a la izquierda de la franja; con el gráfico arrastrado hacia atrás, no se mueve. El `rightOffset` del eje de tiempo se recalcula al cambiar el tamaño de la ventana. **Tramo anterior:** al desplazarse a menos de 50 velas de la primera cargada, el gráfico pide `/api/candles?before=<primera vela>` (`CANDLE_HISTORY_SESSIONS` sesiones más atrás, spec 28), las antepone sin mover la vista ni la escala de precios y muestra `loading earlier candles…` en la leyenda (`couldn't load earlier candles` si falla, sin popup, y se reintenta al volver al borde); con `X-Candles-End: true` no pide más. Cada gráfico guarda los suyos y los pierde al cambiar de ticker, intervalo o sesión.
- **Volumen:** un histograma bajo las velas, en el 20% inferior del panel, superpuesto como en TradingView y con su propia escala oculta. La escala de las velas no cambia, así que el perfil conserva toda la altura. Cada barra es del color de su vela (verde si el cierre ≥ la apertura, roja si no), semitransparente. Sin etiqueta en el eje ni lectura del valor; una vela sin volumen no tiene barra, así que un índice no dibuja ninguna.
- **Perfil de GEX** (un plugin propio de Lightweight Charts):
  - Como un perfil de volumen: las barras ocupan una franja propia a la derecha, pegada a la escala de precios, del 25% del ancho del panel y nunca de menos de 120 px. Hay una por strike del 1.er vencimiento.
  - Todas salen del borde derecho y crecen hacia la izquierda; el signo lo da el color: las positivas son verdes y las negativas rojas. En OI son azules y naranjas, para que no se confundan con las de VOL. Sin línea de eje.
  - Longitud: `|net| / max|net| × (ancho de la franja − margen)`. Grosor: fijo, unos 4 px (nunca más del 70% del espacio entre strikes), con el extremo izquierdo redondeado. Las dos barras de los niveles mayores del 1.er vencimiento (`VOL+ 0DTE` y `VOL− 0DTE`, u `OI±`: la de mayor net positivo y la de menor net negativo) son más gruesas, unos 7 px (nunca más del espacio entre strikes ni menos que las demás), y se dibujan encima; lo son con la capa de sus líneas encendida o no.
  - La posición vertical sale de `priceToCoordinate(strike)`, así que las barras siguen el zoom y el desplazamiento.
  - **Barras compuestas** (spec 60: con **VOL** y **OI** marcados a la vez en la métrica del menú **gex**): cada barra muestra las dos métricas de su strike en dos tramos contiguos, **VOL pegado al borde** y **OI en la punta**, cada uno con el color de su métrica y del signo de su net (verde o rojo, azul o naranja), elijas la métrica que elijas. Cada métrica tiene su escala: con `v = |net VOL| / máx|net VOL|` y `o = |net OI| / máx|net OI|`, la barra mide `(v + o) / máx(v + o)` de la franja menos el margen, y cada tramo su parte. Una métrica sin ningún net no aporta tramo; un strike con net 0 en una solo tiene el de la otra, y con 0 en las dos no se dibuja; un tramo con net distinto de 0 mide al menos 1 px. Solo el extremo exterior de la barra entera es redondeado. Con ellas se dibujan los niveles mayores de las dos métricas (y sus barras gruesas), los que coinciden en un strike como una sola línea que los nombra (`VOL+ OI+ 0DTE 640`, `VOL+ 0DTE · OI+ 1DTE 640`), y no se dibujan la zero gamma ni sus zonas. El Net GEX de la leyenda (`Net GEX VOL`) y el compañero son de VOL; las alertas, de los mayores de ambas, sin zero gamma; el aviso `no VOL data` / `no OI data`, de cada métrica sin datos. El largo no son dólares, y a primera hora, con muy poco volumen, el tramo de VOL pesa lo mismo que el de OI: el valor en dólares está en el tooltip.
- **Zonas de gamma:** el fondo, verde tenue por encima de la zero gamma (gamma positiva) y rojo tenue por debajo (gamma negativa), a todo el ancho y por debajo de todo lo demás. Siguen la zero gamma de la métrica elegida; sin zero gamma, no hay zonas.
- **Líneas de precio**, con su precio en el eje salvo los niveles mayores:
  - SPOT: solo la etiqueta cian en el eje, con el ticker, sin línea: `SPY 763.53`.
  - Zero gamma: punteada blanca, `ZG VOL · 763.04`.
  - Niveles mayores del 1.er vencimiento: discontinuas, verde `VOL+ 0DTE 765` y roja `VOL− 0DTE 762`.
  - Niveles mayores del 2.º vencimiento: punteadas, `VOL+ 1DTE 770` y `VOL− 1DTE 760`.
  - Los de OI van en azul (+) y naranja (−), como sus barras.
  - Movimiento esperado del 1.er vencimiento (§7.5): dos líneas grises de puntos espaciados en `spot de la foto ± EM`, `EM 0DTE +3.92` y `EM 0DTE −3.92`. Son las mismas con VOL y con OI, y no se dibujan si el vencimiento no tiene EM. Su etiqueta va en una píldora en el borde izquierdo, como la de los niveles mayores, y en el eje solo queda el precio.
  - La etiqueta lleva el DTE real; en una acción un martes, por ejemplo, `VOL+ 3DTE 260`.
  - Los niveles mayores no llevan etiqueta en el eje, para no repetirla: la suya va en una píldora en el borde izquierdo, como en la referencia, y en una entrada en la leyenda. En el eje quedan el SPOT, la zero gamma (con su texto) y el precio del movimiento esperado.
- **Mapa de liquidez** (un plugin propio, `heatmapPrimitive`, detrás de las velas): las muestras del libro (§7.10), como muros (por defecto) o como puntos, por encima de las zonas de gamma y por debajo de las burbujas, el volumen, las velas y las líneas de precio.
  - **Muros** (spec 13, `walls`): solo los precios con tamaño que se mantienen, sin los puntos sueltos. El tamaño de un precio en una muestra es la suma de sus niveles, bids y asks. Un precio está caliente con un tamaño de al menos el 60 % (o lo elegido en **muros desde**) del percentil 98 de los tamaños de todos los precios de todas las muestras de la sesión: la escala no es la de la pantalla, así que un muro es el mismo con cualquier zoom. Las muestras calientes de un precio a no más de 20 s una de otra son un muro, que se queda si de la primera a la última hay al menos 1 min (o lo elegido en **muros de**). Se dibuja como una barra de 4 px de alto en su precio, de su primera muestra al final de la última, con `heatColor` de su tamaño medio entre la escala, los más brillantes encima. Los muros se calculan al cambiar las muestras o los ajustes, no en cada dibujo. Un muro vivo (en la última muestra, o hace como mucho 20 s) lleva su tamaño a la derecha de su barra (`wallSize`: `850`, `1.2k`, `12k`, `1.2M`), en `--text-muted` sobre un fondo `--bg`, por encima de las velas (acaba en la vela en curso) y las burbujas, y por debajo de los indicadores y el crosshair, o pegado a la franja de las barras si no cabe; de dos que se solaparían, solo el del muro más grande.
  - **Puntos** (el mapa de la spec 09), celdas de 2 px de alto y del ancho de una muestra, nunca de menos de 2 px (`heatmap`). Su valor es la suma del tamaño de los niveles (bids y asks) de su fila, promediada entre las muestras de su columna (una fila sin nivel cuenta como 0). Su intensidad es el valor entre el percentil 98 de las celdas no vacías en pantalla, con tope en 1; por debajo de 0,1 (o de lo elegido en **mapa desde**) no se pinta, y la escala se ajusta sola a lo que hay en pantalla.
  - Color (`heatColor`): de azul oscuro transparente a cian, amarillo y blanco opaco.
  - Dibuja recortado a la zona de las velas, sin entrar en la franja de las barras. Sigue el zoom y el desplazamiento: cada nivel se dibuja a `priceToCoordinate(precio)` y su instante a `timeX`, así que con zoom en la escala de precios cada precio se ve por separado.
  - No aporta `autoscaleInfo`: la escala de precios la siguen marcando los strikes. Con 50 filas por lado, en SPY el mapa cubre unos ±0,50 $ alrededor del precio, una franja estrecha con la escala ajustada a los strikes: para ver los muros hay que hacer zoom en la escala de precios (⌥R la devuelve).
  - Las muestras se guardan mientras el ticker está cargado en vivo, como los grupos: cambiar de ticker las vacía, cambiar de intervalo, no. Una sesión pasada (y un perfil pasado) enseña el mapa grabado de su sesión, pedido a `/api/liquidity?date=`.
- **Burbujas** (un plugin propio, `bubblesPrimitive`, detrás de las velas, para no taparlas, y también de la rejilla, el volumen, los indicadores y las barras de GEX): un círculo por grupo de operaciones (§7.10) con volumen ≥ el percentil 99 (o el elegido en **burbujas desde**) del de todos los grupos de la sesión (de bolsa y fuera, interpolado; ninguna con menos de 200 grupos; `bubbleThreshold`), de los tipos encendidos (`visibleBubbles`). El umbral y los tamaños son siempre los de todos los grupos: apagar un tipo no cambia las demás burbujas.
  - Está en (`timeX`, precio medio): la x del inicio de su vela más la fracción transcurrida de lo que dura esa vela (§11.15) por el espacio entre velas, un instante sin vela todavía, en la vela en curso, y uno en un hueco entre velas, al final de la anterior; antes de la primera, ninguna.
  - Radio de área proporcional al volumen: 24 px el grupo más grande de la sesión, nunca menos de 3 (`bubbleRadius`). Las grandes se dibujan primero.
  - Semitransparentes: verde `buy`, rojo `sell`, gris `mid`; fuera de bolsa solo contorno gris (`--bubble-*`). Recortadas a la zona de las velas, sin entrar en la franja de las barras.
  - **Avisos** junto a «cierre» y «descartados», solo en la vista en vivo: `trades: "no-subscription"` → «sin burbujas: falta Level 1»; `trades: "limit"` → «sin burbujas: límite de IB». `book: "no-subscription"` → «sin libro: falta Level II»; `book: "limit"` → «sin libro: límite de IB». `"off"` no da aviso (`liquidityNotices`, `liquidityStatus.ts`).
  - Los grupos se guardan mientras el ticker está cargado en vivo. Cambiar de ticker los vacía; cambiar de intervalo, no. Una sesión pasada (y un perfil pasado) enseña las burbujas grabadas de su sesión, pedidas a `/api/liquidity?date=`.
  - **Tooltip** al pasar por una burbuja (`bubbleAt`): `10:42:17 ET · compra` (o `venta`, `entre bid y ask`, `fuera de bolsa`), `12.400 acciones a 763,53` y `9,47 M$ · 37 operaciones`. Sobre una barra de GEX o de volumen sale el de la barra, que se dibuja encima.
- **Indicadores** (un plugin propio, `indicatorsPrimitive`, sobre las velas y los niveles): cada indicador encendido es una línea continua de 1 px de su color, calculada en el navegador con las velas del intervalo que se ve (`indicators.ts`), también la vela en curso, que mueve su último punto. Cambian con el intervalo, siguen a las velas de una sesión o un perfil pasados, y al cambiar de ticker se vacían con las velas. Un tramo de un solo punto (la primera vela del día a 4h, una media con justo N velas) es una raya horizontal del ancho de su vela.
  - **VWAP:** el de la sesión: en cada vela, Σ(precio típico × volumen) / Σ volumen desde la primera vela de su sesión (las de su fecha ET), con el precio típico `(máx + mín + cierre) / 3`, como TradingView. Solo se dibuja el de la última sesión de las velas que se ven (la de hoy en vivo, la elegida en una sesión o un perfil pasados), un tramo desde su primera vela. Una vela sin volumen (`null`) no suma, y no hay punto hasta la primera de la sesión con volumen; si esa sesión no tiene volumen (un índice), no hay tramo. Amarillo (`--indicator-vwap`).
  - **SMA 20, SMA 50 y SMA 200:** la media del cierre de cada vela y las N−1 anteriores, cruzando sesiones; desde la N-ésima vela de la historia, y ninguna línea con menos de N velas (con 20 sesiones, la SMA 200 a 1h o más y la SMA 50 a 4h). Azul, roja y púrpura (`--indicator-sma20`, `--indicator-sma50`, `--indicator-sma200`), en tonos apartados de los de los niveles del GEX y del SPOT.
  - En el eje de precios, una etiqueta por indicador dibujado con el valor de su último punto y su título, del color de su línea: `20 763.53`, `VWAP 762.10`.
  - Recortadas a la zona de las velas, sin entrar en la franja de las barras. No aportan `autoscaleInfo`: una media lejos del precio no cambia la escala de precios.
- **Dibujos** (spec 15, un plugin propio, `drawingsPrimitive`, añadido el último: encima de todo, bajo el crosshair): los del ticker, en todos sus intervalos, en vivo, en una sesión pasada y en un perfil pasado.
  - **Línea horizontal:** una línea continua de 1 px, `--drawing-line` (blanco suave), en su precio, a todo el ancho de la zona de las velas, recortada antes de la franja de las barras; su precio en el eje (`763.53`, texto `--bg` sobre `--drawing-line`, como los indicadores). No aporta `autoscaleInfo`: una línea lejos del precio no aplasta las velas.
  - **Línea de tendencia:** un segmento de 1 px, `--drawing-line`, entre sus dos puntos (instante y precio), sin prolongar, de `drawingX` a `drawingX`, recortado a la zona de las velas; sin precio en el eje.
  - **Posición larga o corta:** un plan de operación estático, sin cuenta ni cantidad: dos cajas semitransparentes que se tocan en la entrada, de `drawingX(start)` a `drawingX(end)`, la del objetivo `--drawing-target` (verde) y la del stop `--drawing-stop` (rojo), con una línea de 1 px `--drawing-line` en la entrada; en la larga el objetivo arriba, en la corta abajo. Sus etiquetas (`positionLabels`), solo con la posición seleccionada: `TP 765.93 · +2.40 (0.31%)` en el centro de la caja del objetivo y `SL 762.33 · −1.20 (0.16%)` en la del stop (la diferencia con la entrada con su signo, y el % sobre la entrada, con dos decimales en `en-US`), o justo fuera de su caja si es demasiado baja para que no las tape la del R:R, `R:R 2.00` en una píldora sobre la entrada. Centradas en la parte de la posición que se ve, pero enteras sobre las velas: una posición que llega a la franja de las barras se corta en ella, y sus etiquetas se corren a la izquierda. Sin etiquetas en el eje.
  - **Tiempo y x** (`drawingX` / `drawingTime`): dentro de las velas, un instante va como en `timeX` (el inicio de su vela más la fracción transcurrida, y en un hueco entre velas, al final de la anterior); después de la última vela y antes de la primera se extrapola a velas del intervalo, a `barSpacing` cada una, sin tope, así que un dibujo llega al futuro y uno de hoy se ve a la derecha en una sesión pasada (o no se pinta, si cae entero fuera de la vista). `drawingTime` es la inversa: un clic a la derecha de la última vela da un instante del futuro, que se queda ahí cuando llegan las velas nuevas. Sin velas, ninguna x. Un mismo instante cae en su sitio a cualquier intervalo.
  - El seleccionado se dibuja encima de los demás, con sus asas: cuadraditos de 7 px, en el centro de la zona de las velas en una línea horizontal, en los extremos en una de tendencia y, en una posición, la entrada, el stop y el objetivo en el borde izquierdo, cada uno a su precio, y el fin en el derecho, a la altura de la entrada.
  - **Crear:** con una herramienta activa, el cursor es una cruz y el arrastre no desplaza el gráfico; un clic en la zona de las velas (también a la derecha de la última vela, en el hueco del `rightOffset`) pone la línea horizontal en su precio, redondeado a 0,01 (`newHorizontalLine`). La de tendencia se hace con dos clics o con clic y arrastre: el primer punto en la pulsación, y el segundo sigue al puntero (recortado a la zona de las velas) hasta el segundo clic o hasta soltar; un segundo clic sobre el primero no la acaba (sería un punto). Los puntos van redondeados a 0,01 y a segundos enteros (`newTrendLine`). Una posición se pone con un clic (`newPosition`): la entrada y el inicio en el clic, el stop a X de la entrada y el objetivo a 2X (R:R 2), con X el 10 % del rango de precios visible redondeado a 0,01 (al menos un tick), en la larga el stop debajo y en la corta encima, y el fin a 20 velas del intervalo; así sale proporcionada con cualquier ticker y cualquier zoom. Escape a medias, u otra herramienta, no deja nada. Al terminar, la herramienta vuelve al cursor y el dibujo nuevo queda seleccionado.
  - **Seleccionar y arrastrar:** con el cursor, un clic a menos de 5 px de una línea la selecciona (`drawingAt`: el seleccionado primero, luego del de encima al de abajo; de una línea de tendencia, la distancia al segmento, no a la recta entera, y sus extremos antes que el cuerpo), y uno en vacío deselecciona (un arrastre del gráfico no). Pulsar sobre un asa o el cuerpo y arrastrar mueve lo suyo lo que se ha movido el puntero (`drag`): el cuerpo de una línea horizontal, su precio; cada extremo de una de tendencia, su punto, y su cuerpo, los dos; en una posición, la entrada mueve su precio y el inicio, el stop y el objetivo solo su precio, el fin el fin, y el cuerpo todo. Ningún precio de una posición cruza la entrada: en la larga, el stop se queda al menos un tick por debajo y el objetivo uno por encima (en la corta, al revés), y la entrada entre los dos; el fin, al menos una vela después del inicio, o lo que estuviera si es menos (una posición hecha a un intervalo más fino), para que no salte al agarrarla. En el tiempo se mueve por velas (la diferencia de x), así que un punto que cruza el hueco entre sesiones cae tantas velas más allá, no tantos segundos. Redondeado a 0,01 y a segundos enteros, y se guarda al soltar; mientras tanto el gráfico no hace pan ni zoom (`handleScroll` / `handleScale` apagados del `pointerdown` al `pointerup`). Los clics y arrastres van por eventos del puntero en el contenedor, en fase de captura, antes de que Lightweight Charts oiga el `mousedown`.
  - Al pasar por un dibujo el cursor es `move` en su cuerpo (en una posición, dentro de cualquiera de sus cajas), `pointer` en un extremo de una línea de tendencia, `ns-resize` en la entrada, el stop o el objetivo de una posición y `ew-resize` en su fin, y no salen los tooltips de las burbujas ni de las barras que haya debajo: `drawingAt` se pregunta antes que `bubbleAt` y `barAt`.
  - **Guardado** (ADR 0002): se piden con cada ticker que se carga (`GET /api/drawings`), a la vez que las velas; cambiar de intervalo, de sesión o de perfil no los pide otra vez. Cambiar de ticker vuelve al cursor, deselecciona y no enseña dibujos (con las herramientas deshabilitadas) hasta que lleguen los del nuevo, aunque ya se hubiera visto: se piden otra vez; si el ticker falla y vuelve el anterior, vuelven los suyos. Cada cambio (crear, soltar un arrastre, borrar, borrar todos) se ve al momento y queda pendiente (`drawingsSync.ts`, `DrawingsQueue`): de cada dibujo, solo lo último (`PUT` o `DELETE`), y borrar todos descarta lo pendiente del ticker; lo pendiente se manda en orden, uno a uno, y se pone encima de lo que llegue del `GET` (`withPending`); un `GET` que contesta después de guardarse un cambio de su ticker se pide otra vez, porque puede no tenerlo. Si el backend rechaza un cambio para siempre (un 4xx), se descarta, lo demás sigue y los dibujos del ticker se piden otra vez, para enseñar lo que tiene. Si falla de otro modo (sin backend, un 5xx), el aviso **"drawings not saved"**, y se reintenta cuando el backend vuelve (aunque IB siga caído) o vuelve IB; al guardarse todo, el aviso se va. Si el `GET` falla, el aviso **"drawings not loaded"** y las herramientas deshabilitadas, y se vuelve a pedir en esos mismos momentos.
- **Interruptores de gex:** cada uno oculta lo suyo: los mayores de un vencimiento (con sus píldoras y sus etiquetas de la leyenda), la zero gamma (con sus zonas) o el movimiento esperado. Sin barras, las velas, las burbujas y el mapa ocupan también su franja, y la escala de precios deja de estirarse hasta los strikes. El SPOT siempre se ve.
- **Tooltip** al pasar el ratón por una barra: strike; GEX neto, de calls y de puts en $M (con las barras compuestas, en dos columnas, **VOL** y **OI**, y sale sobre cualquiera de los dos tramos); volumen y OI de call y de put; IV de call y de put.
- **Detalles:** cuenta atrás de la vela arriba a la derecha (`vela 5m · 03:12`, con el reloj del navegador), solo con el mercado abierto en la vista en vivo: lo que le falta a la vela en curso (la última del gráfico, en vivo o cargada) según su propia hora de inicio, hasta el fin de esa vela tal como la alinea IB (`candleEnd`, §11.15: la primera de 1h acaba a las 10:00), sin pasar del cierre de su sesión; con el fin ya pasado (la vela siguiente aún no llegó), `00:00` (`secondsLeftInCandle`, `time.ts`). Y marca de agua con el ticker y el intervalo (`SPY 5m`).
- **Avisos:** "velas guardadas · hasta 24 oct, 15:55" en la vista en vivo con IB desconectado (el fin de la última vela del gráfico, en ET: las velas son las de la caché, no en vivo), "cierre" si el modo de datos es `frozen`, "descartados: N" si N > 0, y "sin datos de VOL" (u OI) si la métrica elegida no tiene ninguna barra, en vez de un gráfico sin barras.

### 8.3 Modos de vista

- **En vivo** (sesión de hoy, perfil "último"): el spot y las velas llegan en tiempo real por WebSocket, y el perfil se actualiza en cada ciclo.
- **Perfil pasado:**
  - Las barras, los niveles y la zero gamma salen de esa foto, y el SPOT es el de la foto.
  - Las velas muestran la sesión completa, con una línea vertical en la hora de la foto.
  - El perfil no se actualiza hasta que se vuelve a "último".
- **Sesión pasada:** igual que el perfil pasado, pero con las velas pedidas por REST.
- **Replay** (spec 64, ADR 0025): el botón **Replay** (⌥⇧P / Alt+Shift+P) reproduce la sesión del gráfico activo con un reloj común a todos los gráficos, arrancando en pausa a las 9:30 ET. Cada gráfico enseña solo lo que se sabía a esa hora: las velas de la sesión (hechas con las de 1m cerradas, y el minuto en curso con las operaciones grabadas o el libro), la última foto del GEX grabada hasta entonces y las burbujas y el mapa hasta entonces. Barra sobre los gráficos con play/pausa (Espacio), ±1 min (⇧← / ⇧→), velocidad 1× a 300×, deslizador y **Exit replay**. No se ordena desde un replay, y las alertas y el companion quedan en pausa.

### 8.4 Estado de conexión

- **Activo** (verde): WebSocket abierto e IB conectado.
- **IB desconectado** (ámbar): WebSocket abierto pero IB caído. Se siguen viendo las velas de la caché, con su volumen y el aviso «velas guardadas · hasta …» (§8.2), y la última foto. Un ticker que no está en la caché da el error de carga.
- Cada vez que el estado pasa a **activo** desde otro (vuelve IB, o el backend), se vuelven a pedir las velas de la vista y, en la vista en vivo, el perfil, sin vaciar lo que hay en pantalla: se rellena el hueco entre la caché y las velas en vivo, y una carga que falló sin IB se completa sola. No la primera vez que el backend responde, con la primera carga en marcha, salvo que esta haya fallado.
- **Sin backend** (rojo): WebSocket cerrado. Se reintenta con esperas crecientes y, al reconectar, se vuelve a enviar el `subscribe`.

### 8.5 Lanzador de tickers

Detalle en `.scratch/04-lanzador-de-tickers/spec.md`.

- **Abrir y cerrar:** ⌘K en Mac y Ctrl+K en el resto, desde cualquier parte de la página y sin que se abra la búsqueda del navegador; también con un clic en el botón del ticker. El mismo atajo, Esc o su botón **×** lo cierran sin cambiar nada; un clic fuera no hace nada. Se abre con el campo vacío y con el foco; al cerrarse, el foco vuelve a donde estaba.
- **Tickers recientes:** los que cargaron bien en este navegador, el último primero, sin repetirse y hasta 8. Se guardan en el Estado guardado (llave `recents`); si no se pueden leer, la lista empieza vacía. Un ticker que da error no entra. La página abre con el primero de ellos (el último que cargó bien), o con SPY si no hay ninguno.
- **Filas:**
  - Con el campo vacío, la sección RECIENTES con todos.
  - Al escribir, los recientes cuyo símbolo empieza por lo escrito o cuyo nombre lo contiene, sin distinguir mayúsculas; debajo, RESULTADOS (n), lo que encuentra la búsqueda (§7.9) salvo esos recientes; y al final "cargar «XYZ»" (lo escrito en mayúsculas) si no es el símbolo de ninguna fila.
  - La búsqueda se pide 250 ms después de la última tecla, y una respuesta para algo escrito antes no se muestra nunca. Mientras responde, RESULTADOS dice "buscando…"; si falla (IB desconectado, o sin respuesta), lo dice ahí, y los recientes y "cargar «XYZ»" siguen.
  - Un reciente sin nombre toma el de la búsqueda, y un ticker cargado desde una fila guarda en recientes su nombre y su mercado.
  - Cada fila lleva icono, símbolo, nombre si se conoce, y una etiqueta: `índice` en SPX, NDX y RUT (con su nombre fijo: S&P 500, Nasdaq 100, Russell 2000), y si no el mercado principal, si se conoce.
- **Icono:** el logo de una acción o un ETF, de `https://financialmodelingprep.com/image-stock/<SYMBOL>.png` (sin clave; un 404 si no lo tiene), sobre una placa del color de su fondo si lo trae, oscura si el logo es claro sobre transparente, o blanca. Mientras carga, o si falla, se ven sus letras sobre un color fijo derivado del símbolo, y un símbolo sin logo no se vuelve a pedir hasta recargar la página. Los índices tienen un monograma fijo (`500`, `100`, `2000`) y no se piden al CDN, ni lo escrito en "cargar «XYZ»".
- **Selección:** al escribir, la fila cuyo símbolo es exactamente lo escrito, y si no hay, la primera. ↑/↓ la mueven, saltan las cabeceras y los avisos ("buscando…") y no dan la vuelta; pasar el ratón por una fila la selecciona.
- **Cargar:** Enter o un clic cargan la fila seleccionada y cierran el lanzador. Se vuelve a la vista en vivo y se pide el perfil otra vez, también con el mismo ticker. Si el ticker no carga, el error sale en la barra superior.

### 8.6 Atajos de teclado

Funcionan desde cualquier parte de la página, en lugar de lo que haría el navegador con esas teclas, y actúan sobre el gráfico activo (§8.1): el lanzador, el intervalo, ⌥R, ⌥L, ⌥B, ⌥A, ⌥H, ⌥T, Escape y Supr.

| Atajo | En Mac | En el resto | Qué hace |
|---|---|---|---|
| Cambiar de ticker | ⌘K | Ctrl+K | Abre y cierra el lanzador (§8.5). |
| Buscar el ticker que se escribe | A–Z | A–Z | Abre el lanzador con la letra ya escrita. |
| Cambiar el intervalo | 0–9 | 0–9 | Abre el cuadro **Intervalo** con el dígito ya escrito. |
| Restablecer el gráfico | ⌥R | Alt+R | Vuelve a la vista de la carga, como "Reset chart view" de TradingView. |
| Mapa de liquidez | ⌥L | Alt+L | Enciende y apaga el mapa de liquidez (§8.2). |
| Burbujas | ⌥B | Alt+B | Enciende y apaga las burbujas (§8.2). |
| Cuenta | ⌥A | Alt+A | Abre y cierra el cajón de la cuenta (§8.7). Nada con un diálogo abierto. |
| Línea horizontal | ⌥H | Alt+H | Elige la herramienta de línea horizontal (§8.2). |
| Línea de tendencia | ⌥T | Alt+T | Elige la herramienta de línea de tendencia (§8.2). |
| Maximizar el gráfico | ⌥Enter | Alt+Enter | Maximiza el gráfico activo, o vuelve a la disposición (§8.1). |
| Abrir en su propio gráfico | ⌘Clic | Ctrl+clic | En una fila de la Cuenta o de la watchlist: la enfoca o abre (§8.1). |
| Activar un gráfico | ⌥1–⌥6 | Alt+1–Alt+6 | Activa ese gráfico, si la disposición lo enseña; con uno maximizado, maximiza el pedido. |
| Gráfico siguiente | Tab · ⇧Tab | Tab · Shift+Tab | Con el foco en un gráfico y más de uno a la vista, activa y enfoca el siguiente (o el anterior), dando la vuelta. |
| Replay | ⌥⇧P | Alt+Shift+P | Entra en el replay de la sesión del gráfico activo, o vuelve a vivo (§8.3). |
| Play o pausa del replay | Espacio | Space | Solo en un replay, fuera de un campo, un botón o un desplegable. |
| ±1 minuto del replay | ⇧← · ⇧→ | Shift+← · Shift+→ | Solo en un replay. |
| Atajos de teclado | ⌘/ | Ctrl+/ | Abre y cierra la ayuda de atajos. |

- **Restablecer el gráfico:**
  - la escala de precios vuelve a ajustarse sola, aunque se haya arrastrado;
  - las velas vuelven a llenar el ancho a la izquierda de la franja de las barras, con la última a 8 px de ella, aunque se haya hecho zoom o desplazado el gráfico.
  - No hace nada con el lanzador o la ayuda abiertos.
  - Va por la tecla, no por el carácter: en Mac, ⌥R escribe `®`.
- **Mapa de liquidez y burbujas:**
  - van por la tecla, como ⌥R: en Mac, ⌥L escribe `¬` y ⌥B, `∫`;
  - no hacen nada con el lanzador o la ayuda abiertos;
  - el estado de cada capa se guarda en el Estado guardado (`layers.ts`, llave `liquidity-layers`, como los recientes), con lo demás del desplegable **liquidez**; si no se puede leer, todas encendidas;
  - apagadas no se dibujan ni dan tooltip, pero los grupos y las muestras siguen llegando y guardándose.
- **Dibujos** (spec 15):
  - ⌥H y ⌥T van por la tecla, como ⌥R: en Mac escriben `˙` (`‘` en un teclado español) y `†`; no hacen nada con un diálogo abierto ni mientras carga un ticker o sus dibujos;
  - Escape cancela la herramienta activa (y la línea de tendencia a medias) y vuelve al cursor; si no hay, deselecciona;
  - Supr o Retroceso borran el dibujo seleccionado, fuera de un campo de texto y sin diálogo abierto;
  - con un desplegable de la barra de arriba (o el calendario de la sesión) abierto, Escape solo lo cierra, y ni Escape ni Supr tocan la herramienta ni la selección.
- **Gráficos** (spec 17):
  - ⌥Enter y ⌥1–⌥6 no hacen nada con un diálogo abierto (⌥1–⌥6 escriben en él: en un Mac con teclado español, ⌥2 y ⌥3 son `@` y `#`); ⌥1–⌥6 van por la tecla (`Digit1`…), porque en Mac ⌥1 escribe `¡` (`|` en un teclado español); ⌥Enter vale también con el Enter del teclado numérico;
  - ⌥Enter no hace nada con un solo gráfico; ⌥4 en una disposición de 3, tampoco;
  - Tab solo cambia de gráfico con el foco en el propio gráfico (no en un botón de su leyenda) y más de uno a la vista; si no, mueve el foco como siempre, y la barra superior y la de dibujo siguen alcanzables;
  - con el foco en un gráfico, el foco sigue al gráfico activo, también con ⌥1–⌥6.
- **Ayuda:**
  - una ventana con cada atajo, lo que hace y sus teclas;
  - se cierra con el mismo atajo, con Esc o con su botón **×**; un clic fuera no hace nada;
  - al cerrarse, el foco vuelve a donde estaba.
  - ⌘/ vale también con Shift, porque en un teclado español `/` es Shift+7.
- **Letras y dígitos:**
  - abren el lanzador (una letra, con Shift o sin él) o el cuadro de intervalo (un dígito) fuera de un campo de texto (o en un `<select>`) y sin el lanzador ni el cuadro abiertos; dentro de un campo se escriben en él;
  - sin ⌘, Ctrl ni Alt, ni con un IME componiendo;
  - el dígito va por el carácter tecleado, no por la tecla: valen el teclado numérico (con Bloq Num) y la fila superior.
- **Cuadro de intervalo** (`IntervalDialog`):
  - un diálogo pequeño y centrado, como el lanzador: un campo etiquetado "Intervalo", con el foco y el cursor tras el dígito, y debajo lo que entiende (`parseInterval`, en `interval.ts`): su nombre ("10 minutos", "1 hora"), "no disponible" atenuado, o nada con el campo vacío, anunciado (`aria-live`);
  - un número solo son minutos; `m` y `h`, sin distinguir mayúsculas y sin espacios, marcan minutos y horas, y una unidad sola vale 1 (`h` = 1h); los ceros a la izquierda no cuentan (`05` = 5m); 60, 120, 180 y 240 son 1h, 2h, 3h y 4h; todo lo demás (`7`, `90`, `0`, `8h`, `2x`) es "no disponible";
  - Enter aplica el intervalo entendido, como el desplegable **velas**, también en una sesión o un perfil pasados; el que ya se pidió solo cierra el cuadro; con "no disponible" o vacío no hace nada; nada se aplica solo, por una pausa;
  - Esc o su botón **×** lo cierran sin cambiar nada (un clic fuera no hace nada); al cerrarse, el foco vuelve a donde estaba.
  - El desplegable **velas** lo recuerda al pie: "escribe un número · 0–9".
- Nunca hay dos diálogos a la vez: abrir el lanzador o el cuadro cierra la ayuda, y abrir la ayuda o el lanzador (⌘K) cierra los otros, también la confirmación de **Remove all drawings**; con ella abierta, las letras y los dígitos no abren nada.

### 8.7 Cuenta

Spec 21, ADR 0003. Un cajón de toda la app (no de un gráfico), bajo la disposición y a todo su ancho, que sigue visible con un gráfico maximizado. Solo lee.

- **Cerrado** (por defecto): una franja de una línea, `Account DU815011 · Net Liq $2,576 · P&L +$0.00`, con el distintivo PAPER / LIVE. **Abierto:** la cabecera, en una sola fila con el fondo `--selected` (Account con su modo, Net Liq, Cash, Buying Power y Daily P&L, los avisos y el botón de ocultar; si no cabe, se desplaza en vez de partirse) y debajo, lado a lado, las tablas **Positions** (Symbol, Qty, Cost, Mkt Value, Unrealized (%), Realized (%)) y **Open orders** (Symbol, Side, Qty, Type, Price, TIF, Status), cada una con su desplazamiento y la cabecera fija. Una opción se lee `SPY 06 Nov 26 650 C`; las cantidades son enteras (las cortas con `−`); el Price de una stop-limit es `stop / límite`, y `--` el de una de mercado. Un clic en una fila (o Enter en su símbolo) carga el subyacente, o el contrato si es una opción, en el gráfico activo; con ⌘ (Ctrl), en su propio gráfico (§8.1); la de un valor sin ticker (un futuro) no hace nada.
- **⌥A / Alt+A** o su botón lo abren y lo cierran. La altura se arrastra desde el borde superior (también con ↑ / ↓ en el borde enfocado), con tope del 50 % de la ventana y un mínimo de 132 px; una altura guardada que ya no cabe se ajusta al abrir sin reescribirse. Abierto o cerrado y la altura van al Estado guardado (llave `account`).
- **Formatos** (`account.ts`): los saldos en dólares enteros (`$2,576`), el P&L con signo y dos decimales y su % (`+$25.76 (1.01%)`, con un menos de verdad `−`); `--` donde IB no manda el valor, nunca `$0`. Verde y rojo solo en el P&L.
- **Avisos:** `Account data unavailable` si IB no tiene cuenta que leer; `stale: showing the last values heard` con IB caído o sin backend (la página marca el último estado como obsoleto si pierde el backend); `IB manages N accounts: showing the first` con más de una.

### 8.8 Entrar desde un dibujo

Una posición dibujada en el gráfico en vivo de un ticker envía una Apertura que espera en IB a que el precio toque su entrada (spec 75, ADR 0036), con acciones o futuros y con calls o puts, con los precios del dibujo. Sus líneas (entrada, stop y objetivo; las de una opción, en el subyacente y con su contrato en la etiqueta) se arrastran y se cancelan en el gráfico: la entrada no cruza el precio vivo, el stop ni el objetivo, y arrastrar no recalcula la cantidad. Con la opción en cartera, la cruz del objetivo quita solo el objetivo. El detalle está en `.scratch/75-entrar-desde-un-dibujo/spec.md`.


## 9. Tests

Backend: pytest y pytest-asyncio, con un `ib_async.IB` falso como el de `trade-kit/tests/conftest.py`.

- **`gex`**, con los tests escritos primero (TDD):
  - convención de signo y unidades ($ por 1%);
  - GEX neto por strike;
  - niveles mayores, incluido el caso sin positivos o sin negativos;
  - zero gamma: el ejemplo de la referencia (763 / 764 → 763,02), que se ignoren los netos a 0, que con varios cruces gane el más cercano al spot, y que sin cruce dé `null`;
  - Black-Scholes contra un valor conocido, y el mínimo de 1 minuto en T;
  - DTE.
- **`contracts`:** índice frente a acción, fusión de trading classes (SPX con SPXW), los 2 primeros vencimientos, la exclusión de la serie AM el día de su vencimiento, la ventana de strikes y la banda de calificación.
- **`chain`**, contra el IB falso:
  - lotes de como mucho `GEX_BATCH_SIZE`;
  - todo se cancela al terminar cada lote;
  - nunca hay dos lotes a la vez;
  - un timeout deja datos parciales: los que faltan cuentan como 0 o se descartan;
  - se usa Black-Scholes cuando falta la gamma de IB;
  - la ventana de strikes por EM: ±`GEX_STRIKE_WINDOW_PCT` sin EM anterior, ±k·EM de la foto anterior en cada vencimiento, el tope, el mínimo de 2 strikes a cada lado, y que no se recalifique la banda.
- **`store`:** grabar y leer una foto, y la lista de perfiles cada 15 minutos.
- **`api`:** forma de las respuestas REST, con el `TestClient` de FastAPI.

Frontend: `npm run typecheck` (`tsc -b`) y eslint; y `npm test` (vitest) para el modelo del lanzador (§8.5): los recientes, las filas, la selección inicial y el movimiento con ↑/↓; y para los atajos de teclado (§8.6): qué teclas son cada uno, en Mac y en el resto; y para el modelo del intervalo (`interval.ts`): lo que entiende el cuadro de intervalo de lo escrito y cómo lo nombra. La comprobación visual se hace a mano contra TWS y la referencia.

## 10. Fuera de alcance (v1)

- Heatmap, agregar varios vencimientos o elegir el vencimiento de las barras.
- Barrido de spot (gamma flip), vanna, charm y DEX.
- Opciones sobre futuros (ES, NQ).
- Auth, varios usuarios, despliegue y servicio de arranque automático.
- Pre-market y post-market. Velas que no sean las normales (por ejemplo Heikin Ashi).
- Los controles Comparar, Contexto, Enfoque y Público de la referencia, el cambio de idioma y la FAQ.
- Tests del frontend y alertas.

## 11. Hechos que hay que comprobar al implementar

1. **Permisos de datos de índices:** SPX, NDX y RUT pueden necesitar una suscripción aparte de OPRA. Si falta, la UI debe mostrar un error claro. Sin ella (23 oct, TWS paper), la foto del precio de los tres recibe "Error 354: Requested market data is not subscribed … SPX S&P 500 Stock Index/TOP/ALL" y ningún precio. Las velas históricas sí llegan. El perfil responde 403 (§7.8) y la UI dice que la cuenta no tiene permisos de datos.
2. **Datos al cierre fuera de horario:** confirmar que `reqMarketDataType(2)` devuelve volumen, OI y greeks de las opciones. Trae los greeks y el volumen, pero no el OI (22 oct, SPY en TWS paper, después del cierre): en 8 s no llegó el de ningún contrato. Las líneas en vivo, al revés, traen el OI y ningún greek. Por eso fuera de horario las barras OI salen vacías y la UI dice "sin datos de OI".
3. **Series AM-settled:** cómo indica IB su último día de negociación (`lastTradeDateOrContractMonth` o el `lastTradeTime` de `ContractDetails`), para poder excluirlas. Con la fecha misma (23 oct): `reqSecDefOptParams` lista los mensuales de SPX, NDX y RUT el jueves anterior al 3.er viernes en que vencen (`20261119`, `20261217`…), y las series PM, cada día en que vencen. Por eso el vencimiento de una serie AM es el día siguiente a la fecha de IB (§7.2).
4. **Líneas de datos y velas:** si las suscripciones con `keepUpToDate` cuentan como líneas de datos. Si cuentan, ajustar `GEX_BATCH_SIZE`.
5. **Timeout por lote:** si 3 s bastan para que lleguen los greeks y el OI de un lote de 80. Contados desde la petición, no (22 oct, SPY en TWS paper): en los lotes 2.º y 3.º solo 1 de los 90 contratos del 1DTE tuvo volumen y OI, y con 6 s los 90. Por eso la espera se cuenta desde el último dato que llegó (§7.3).
6. **Horario de los índices:** que el `liquidHours` de SPX dé el horario regular correcto. Las velas de SPX con `useRTH` van de 09:30 a 15:55 ET (78 velas de 5 min el 22 oct). El `liquidHours` no se pudo ver: el 23 oct, TWS no respondió a ningún `reqContractDetails` de un índice ni de sus opciones (ni error ni datos), y sí a los de acciones y a las opciones de SPY. Hoy esas peticiones tienen un plazo (§7.2, §11.16).
7. **Contratos sin operaciones:** IB puede no enviar el tick de volumen; se tratan como 0 al llegar al timeout.
8. **Volumen de las velas:** en qué unidades lo da IB y qué da para un índice. En acciones, no en lotes de 100, y consolidado (24 oct, TWS paper): la vela de 15 min de las 09:30 del 23 oct de SPY trae 1.995.799; TradingView (`AMEX:SPY`, que solo cuenta una bolsa) da 291.438 para la misma vela, y de 6 a 7 veces menos en las demás. Las de SPX traen 0, no −1 (§7.7).
9. **«N D» de las velas históricas:** si con `useRTH=True` cuenta sesiones o días naturales. Cuenta sesiones (26 oct, SPY en 15 min, TWS paper): `2 D` hasta el lunes 1 dic 2025 trae el viernes 28 nov y el 1 dic, saltándose el fin de semana y Acción de Gracias, y `5 D`, del 24 nov al 1 dic, cinco sesiones. `1 D` un sábado trae la del viernes, y un lunes antes de la apertura, también. Por eso la historia en frío pide `20 D` (§7.7).
10. **Velas en frío:** cuánto tarda IB en dar 20 sesiones de 1 min de SPY, y si pone límite («Time length exceed max», error 162). No lo pone (26 oct, TWS paper): `20 D` en 1 min trae 7.800 velas de 20 sesiones en 1,9 s, sin error (`1 M`, 22 sesiones, tardó 14 s). Desde el dashboard, la primera carga de SPY tarda unos 7 s en 1 min, 0,6 s en 5 min y 5 s en 15 min, y una carga en caliente, menos de 0,1 s. No hace falta partirla en trozos.
11. **Velas de varios días:** si las de 5 y 15 min de una petición de varios días son las mismas que las de una petición de un día. Lo son (26 oct, SPY, TWS paper): en tres sesiones de las 20 (28 sep, 12 oct y 23 oct), las 234 velas de 5 min y las 78 de 15 min coinciden en precios y volumen, la de las 09:30 incluida (1.995.799 en la de 15 min del 23 oct, como en el hecho 8).


13. **Operaciones de IB** (spec 09, burbujas), pendiente de comprobar con TWS:
    - Con qué `exchange` llegan en `Last` las operaciones fuera de bolsa (TRF). Hoy `OFF_EXCHANGES` es `{"D", "FINRA"}`, sin comprobar: si IB las manda con otra, cuentan como de bolsa.
    - Si las subastas de apertura y de cierre vienen marcadas en `specialConditions`. Hoy se descarta una operación cuyas condiciones contienen «open», «clos» o «auction».
    - Cuánto se equivoca el lado con el bid/ask de Level 1, que IB muestrea, frente a `BidAsk` tick a tick.

14. **Libro de IB** (spec 09, mapa de liquidez):
    - **Filas:** cuántas da el libro SMART de SPY con TotalView y ArcaBook: probar 50, 100 y 200 y dejar `LIQ_DEPTH_ROWS` en el máximo sin cortes. Pendiente de comprobar con TWS y Level II; hoy son 50.
    - **Reset (317):** por el código de ib_async (`wrapper.py`, `error`), el 317 vacía `domBids` y `domAsks` del `Ticker`, así que el libro no se vacía a mano. Pendiente de comprobar con TWS.

15. **Velas de 20m y de horas** (spec 11, intervalo por teclado), comprobado el 15 dic con SPY (Gateway PAPER, ticket 05):
    - **Alineación:** con `useRTH`, IB las alinea a la hora en punto y no a las 9:30. La primera de 20m es 9:30–9:40, y la de 1h, 9:30–10:00. En 2h, 3h y 4h depende del horario de verano, porque los múltiplos se cuentan desde la medianoche UTC: la primera de 4h acaba a las 11:00 en invierno y a las 12:00 en verano. La última también puede ser corta (la de 4h, 15:00–16:00 en invierno), y en un medio día acaba a las 13:00. El fin de una vela es el siguiente múltiplo del intervalo, o el cierre si llega antes (`candleEnd` en `time.ts`, `candle_end` en `candles.py`): por él van la cuenta atrás, `timeX` y la cobertura de la caché.
    - **`keepUpToDate` con horas:** actualiza la vela en curso en 20m, 1h, 2h, 3h y 4h. En 20m abre la siguiente a su hora; en las de horas no se llegó a ver.

16. **Peticiones que IB no termina.** El 30 oct (TWS, 10:00–10:20 ET), `reqContractDetails` de las opciones de QQQ del 2 nov manda 302 contratos en 0,5 s, con huecos (sin la call de 685, ni la de 730, ni la de 765), y luego nada: ni el fin de la lista (`contractDetailsEnd`) ni un error, ni en 45 s ni en una hora. Igual con las del 3 nov, también pidiendo solo las calls. Las del 30 oct, 454 contratos en 0,5 s, y las de SPY del 2 nov, 298 en 5 s. `ib_async` no pone plazo a `reqContractDetailsAsync`, así que la foto de QQQ esperaba para siempre, y con ella el ciclo de toda la watchlist desde la apertura. Por eso las peticiones de la foto tienen un plazo (§7.2, spec 14). `reqTickers` de QQQ tarda 11 s, y los contratos de un vencimiento de SPY, 5 s: 30 s deja margen.

## 12. Orden de construcción

Cada paso es una entrega vertical que se puede comprobar por sí sola.

1. **Esqueleto y conexión.**
   - Qué incluye: proyecto `uv` con FastAPI, app Vite con React, `.env.example`, conexión a IB con descubrimiento de puerto y reconexión, `/api/health`, y el estado enviado por WebSocket al indicador de la UI.
   - Hecho cuando el indicador cambia al abrir y cerrar TWS.
2. **Núcleo de cálculo con TDD.**
   - Qué incluye: todo `gex.py`.
   - Hecho cuando los tests de §9 pasan.
3. **Cadena y una foto bajo demanda.**
   - Qué incluye: `contracts` y `chain` probados contra el IB falso, y `GET /api/profile/SPY` en vivo, sin grabar.
   - Hecho cuando los valores cuadran con la cadena de opciones de TWS.
4. **Gráfico.**
   - Qué incluye: las velas (REST más actualizaciones por WebSocket), el SPOT, el perfil de barras, los niveles mayores, la zero gamma, el cambio VOL/OI, el tooltip, la leyenda, la cuenta atrás y la marca de agua.
   - Hecho cuando se parece a la referencia.
5. **Ciclo continuo.**
   - Qué incluye: el scheduler de 60 s con la watchlist y los activos, el horario por `liquidHours`, y el envío de fotos por WebSocket.
6. **Grabación e historial.**
   - Qué incluye: SQLite, `/api/sessions` y `/api/profiles`, los selectores de sesión y perfil, y la línea vertical del perfil pasado.
7. **Fuera de horario y acabado.**
   - Qué incluye: la carga "cierre", los tres estados de conexión y el contador de descartados.
