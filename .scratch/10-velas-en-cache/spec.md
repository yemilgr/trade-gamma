# 10 — Velas en caché

Fecha: 2026-10-26 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md), que gana **caché de velas**, **historia** y **cobertura** (definidos abajo, en Notas). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar: §5 (configuración), §7.6 (persistencia), §7.7 (velas), §7.8 (API), §8.2 (gráfico), §8.3 (modos de vista) y §11 (hechos comprobados).

## Problema

Sin IB, el dashboard se queda en blanco. `/api/candles` responde 503 en cuanto IB está desconectado, y sin velas no se monta el gráfico. Por eso tampoco se ve el perfil de GEX, aunque el backend ya lo tiene grabado y `/api/profile` lo sirve sin IB. Pasa al abrir el dashboard antes que TWS, cuando TWS se reinicia por la noche o cuando IB Gateway se cae a media sesión: lo único que se lee es un error.

Además, las velas son de una sola sesión (`durationStr="1 D"`). No da para leer el precio contra los días anteriores, ni para los indicadores que vendrán después (medias móviles, VWAP…). Una SMA 200 en velas de 15 minutos necesita unas 8 sesiones. Y nada de lo que llega se guarda: cada carga se lo vuelve a pedir todo a IB.

## Solución

El backend guarda en SQLite cada vela que recibe de IB, por ticker e intervalo: la **caché de velas**. La caché se va llenando con lo que se carga en el dashboard, con las velas en vivo según cierran y, sin que haga falta abrirlos, con los tickers de la watchlist.

- **Historia.** Cada carga trae las últimas 20 sesiones (`CANDLE_HISTORY_SESSIONS`), no solo una. La vista se ajusta a la última sesión, como ahora, y la historia queda a la izquierda, a un arrastre de distancia. ⌥R vuelve a la última sesión.
- **Sin IB.** `/api/candles` sirve lo que haya en la caché. El gráfico se ve con sus velas, su volumen y el último perfil de GEX grabado. Un aviso dice hasta cuándo llegan las velas guardadas. Cuando IB vuelve, el dashboard pide otra vez las velas y se rellena el hueco.
- **Con IB.** A IB solo se le pide lo que falta en la caché. Una carga en caliente apenas le pide nada, y una sesión pasada que ya está en la caché no le pide nada.
- **Fuera de horario.** Las velas salen de la caché y el GEX sale de la última foto grabada, como hasta ahora.

Los indicadores no forman parte de esta funcionalidad: van en la 11, sobre la historia que deja esta.

## Historias de usuario

### Historia

1. Como trader, quiero ver las velas de las últimas semanas y no solo las de hoy, para leer el precio de la sesión contra los días anteriores.
2. Como trader, quiero que el gráfico siga abriéndose con la última sesión a la vista, del mismo tamaño que ahora, para que la historia no aplaste las velas de hoy.
3. Como trader, quiero arrastrar el gráfico hacia la izquierda para llegar a las sesiones anteriores, para mirar atrás sin cambiar de sesión en la barra superior.
4. Como trader, quiero que ⌥R me devuelva a la última sesión, para volver enseguida después de mirar atrás.
5. Como trader, quiero que la historia tenga las mismas 20 sesiones en 1m, 5m y 15m, para que cambiar de intervalo no cambie hasta dónde puedo mirar.
6. Como trader, quiero poder cambiar el número de sesiones de historia en la configuración, para pedir más si un indicador lo necesita.
7. Como trader, quiero que una sesión pasada se vea también con las sesiones anteriores a ella, para leerla igual que la de hoy.
8. Como trader, quiero que el volumen se vea también bajo las velas de la historia, para comparar la actividad de un día con la de otro.

### Sin IB

9. Como trader, quiero ver las velas, el volumen y el último perfil de GEX aunque TWS no esté abierto, para mirar el gráfico sin depender de IB.
10. Como trader, quiero que, si IB se cae a media sesión y recargo la página, se sigan viendo las velas hasta el momento de la caída, para no perder lo que ya había visto.
11. Como trader, quiero un aviso que diga hasta cuándo llegan las velas que veo sin IB, para saber que no son en vivo.
12. Como trader, quiero que al volver IB el gráfico se complete solo con las velas que faltaban, para no tener que recargar.
13. Como trader, quiero que, si abrí el dashboard sin IB y el ticker no estaba en la caché, se cargue solo en cuanto IB vuelva, para no tener que volver a pedirlo.
14. Como trader, quiero que un ticker que nunca se cargó diga que hace falta IB, y no que el ticker no existe, porque sin IB no se puede saber si existe.
15. Como trader, quiero ver sin IB las sesiones pasadas que ya están en la caché, para estudiarlas con TWS cerrado.

### Con IB

16. Como trader, quiero que cargar un ticker que ya está en la caché sea casi instantáneo, para cambiar de ticker sin esperar a IB.
17. Como trader, quiero que la primera carga de un ticker traiga toda la historia de una vez, aunque tarde unos segundos más, para no ver la historia llegar a trozos.
18. Como trader, quiero que dos ventanas que cargan el mismo ticker a la vez no le pidan lo mismo dos veces a IB, para no chocar con sus límites de peticiones.
19. Como trader, quiero que las velas en vivo se guarden según cierran, para que la caché esté al día sin pedir nada más a IB.

### Watchlist

20. Como trader, quiero que la caché de SPY y QQQ (la watchlist) se mantenga al día aunque no los abra, para verlos sin IB aunque no los haya cargado ese día.
21. Como trader, quiero que la watchlist ponga su caché al día en los tres intervalos, para poder cambiar de intervalo sin IB.
22. Como trader, quiero que mantener la caché de la watchlist no retrase las fotos del GEX, para que el perfil siga llegando a su hora.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| La caché en el SQLite de `GEX_DB_PATH`, en tablas nuevas del `Store` | Un archivo aparte; IndexedDB en el navegador | `Store` ya abre una conexión por llamada en un hilo, crea el esquema en el primer uso y usa WAL. El backend corre siempre junto al frontend (`app.sh`) |
| Una caché por (ticker, intervalo), con las velas de IB tal cual | Guardar solo las de 1m y agregar las de 5m y 15m | Las velas en vivo de 5m y 15m son las de IB: si las de la caché salieran de agregar las de 1m, no cuadrarían del todo con ellas |
| 20 sesiones de historia (`CANDLE_HISTORY_SESSIONS`) | Una sesión, como ahora; 14 o 30 | Da para una SMA 200 en 15m (unas 8 sesiones) y en 5m (unas 2,6). En 1m son unas 7.800 velas, que Lightweight Charts dibuja sin problema |
| A IB solo se le pide lo que falta en la caché | Las 20 sesiones en cada carga | En 1m, 20 sesiones tardan unos segundos. En caliente, la carga es casi instantánea |
| Sin IB se sirve la caché | 503, como ahora | Es el objetivo de la funcionalidad |
| La caché no se purga | Borrar lo que pase de la historia | Son unas 500 filas por sesión y ticker en los tres intervalos. Así las sesiones pasadas se siguen viendo sin IB |
| La vista se ajusta a la última sesión, y la historia queda a la izquierda | Ajustar todas las velas, como ahora | Con 20 sesiones, todas las velas quedarían diminutas |
| `/api/candles` sigue devolviendo un array | Un objeto con la cobertura (`{candles, through}`) | El aviso sin IB se saca de la última vela y del estado de IB, que el frontend ya tiene |
| Se guarda la vela en vivo al cerrar | En cada actualización | `keepUpToDate` actualiza cada pocos segundos, y la vela en curso se pierde como mucho una |

### Datos de IB

- **Petición:** la de ahora (`reqHistoricalDataAsync` con `whatToShow="TRADES"`, `useRTH=True`, `formatDate=2`), pero con `durationStr` de varios días.
  - Carga en frío: la historia entera, que acaba ahora o al cierre de la sesión pedida (`endDateTime` como en `_session_bars`).
  - Carga en caliente: desde la cobertura hasta ahora.
- **`"N D"`:** hay que comprobar si con `useRTH=True` cuenta sesiones o días naturales (§ Hechos por comprobar). «1 D» un sábado devuelve la sesión del viernes, así que lo esperable es que cuente sesiones.
  - Hasta comprobarlo, el hueco de una carga en caliente se mide en días naturales desde el día de la cobertura, ese incluido. Si IB cuenta días naturales, es exacto. Si cuenta sesiones, pide de más, sin riesgo: la caché se escribe con upsert.
  - La carga en frío necesita saber qué cuenta IB para traer 20 sesiones, ni 14 ni 28.
- **Límites:** IB no admite dos peticiones históricas idénticas en menos de 15 s, ni más de 60 en 10 minutos (esta segunda regla es estricta solo para barras de 30 s o menos). Las peticiones en curso se comparten por (ticker, intervalo), así que dos ventanas, o una ventana y la watchlist, nunca piden lo mismo a la vez.
- **Suscripción en vivo:** la de `CandleStream` sigue siendo `"1 D"` con `keepUpToDate`. Solo da las actualizaciones y las dos últimas velas para ponerse al día (`catch_up()`); la historia llega por REST.

### Grabación (`store`)

Dos tablas nuevas en el esquema de `Store`, creadas en el primer uso como las demás:

```sql
CREATE TABLE IF NOT EXISTS candle (
  symbol       TEXT NOT NULL,
  interval     TEXT NOT NULL,     -- '1m' | '5m' | '15m'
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

- Se escribe con upsert por `(symbol, interval, time)`. Una vela que se guardó a medias, en curso, la sobrescribe la siguiente carga.
- La **cobertura** (`through`) es el instante hasta el que la caché está completa, sin huecos, desde su primera vela:
  - después de una petición a IB, el momento de la petición, o el cierre de la sesión pedida si es pasada;
  - después de guardar una vela en vivo, su fin, siempre que la cobertura ya llegara a su inicio.

  Nunca retrocede.
- Las velas se guardan tal como las devuelve `candle()`: `time` en Unix s y `volume` `NULL` donde es `null`. La `session_date` es la fecha ET de `time`.
- Métodos nuevos, todos por `asyncio.to_thread`:
  - `save_candles(symbol, interval, candles, through)`: guarda las velas y adelanta la cobertura en una transacción;
  - `candles(symbol, interval, sessions, until)`: las velas de las últimas `sessions` fechas de sesión que hay en la caché, hasta `until` incluida (o hasta la última, sin `until`), ordenadas por `time`;
  - `cover(symbol, interval)`: la cobertura, o `None`.

### Backend: velas (`candles`)

- **`CandleCache(ib, store, contracts, history_sessions, now)`**, compartida entre la API, `Subscriptions` y el `Scheduler`.
  - **`candles(symbol, interval, session=None)`:** la historia que acaba en `session` (o en la última sesión, sin ella).
    - Con IB: resuelve el ticker con `Contracts.underlying` (así un ticker desconocido sigue siendo `UnknownTicker`, 404), pide a IB lo que falta desde la cobertura (o la historia entera si la caché está vacía o no llega tan atrás), lo guarda y sirve desde la caché.
    - Una sesión pasada que la cobertura ya pasó de su cierre, con sus 20 sesiones en la caché, no le pide nada a IB.
    - Sin IB (`ib.isConnected()` falso): sirve la caché con la clave `symbol.strip().upper()`, como `store.load`. Si no hay ninguna vela que servir, `ConnectionError` (503).
    - Si IB falla a mitad (`ConnectionError`, o no responde) y la caché tiene velas, se sirven con un WARNING. Si no tiene, el error sube como ahora.
  - **Peticiones compartidas:** una petición a IB en curso para un (ticker, intervalo) la comparten todos los que la piden, como las fotos de `Chain`.
  - **`update(symbol, interval)`:** pone la caché al día sin devolver nada (para la watchlist).
- **`CandleStream`** guarda en la caché (`save_candles`) la vela que acaba de cerrar cuando llega una nueva (`has_new_bar`: `bars[-2]`). En el ticket 03, `Subscriptions` le pasa la `CandleCache`. Un fallo al escribir (`OSError`, `sqlite3.Error`) es un WARNING y no corta el stream, como en `Scheduler.record`.
- `session_candles` desaparece: su trabajo lo hace `CandleCache`.

### Planificador (`scheduler`)

- En cada ciclo, después de las fotos de todos los tickers, el `Scheduler` pone al día la caché de cada ticker de la watchlist (`GEX_WATCHLIST`) en 1m, 5m y 15m, si su cobertura no llega al cierre de su última sesión.
  - En horario regular no hace nada: un ticker con clientes ya guarda sus velas en vivo, y uno sin clientes se pone al día al cierre.
  - Una vez completa la última sesión, no vuelve a pedir nada hasta la siguiente.
  - Un fallo de IB con un ticker es un WARNING, y sigue con los demás, como con las fotos.
- Las fotos van antes que la caché, así que mantener la caché no retrasa el perfil.
- `interrupt()` (IB caído) cancela también la puesta al día en curso.

### API

- **`GET /api/candles/{symbol}?interval=1m|5m|15m&date=YYYY-MM-DD`:** deja de llamar a `require_ib()`. Devuelve `CandleCache.candles`: las velas de la historia (20 sesiones) que acaba en `date`, o en la última sesión. La forma de cada vela no cambia.
  - Errores:
    - `404` si IB dice que el ticker no existe (solo se puede saber con IB);
    - `503` sin IB y sin velas en la caché;
    - `422` con una `date` mal escrita, como ahora.

### Configuración (`backend/.env`)

```
# Sessions of candles each load brings (the history), the last one included, at every interval
CANDLE_HISTORY_SESSIONS=20
```

`Config.candle_history_sessions: int = 20`, leído con `_env_number`.

### Frontend

- **`GexChart`:** `keepCandlesLeft` y `resetView` ajustan al hueco de la izquierda de la franja de las barras solo las velas de la última sesión de los datos: las que tienen la misma fecha ET que la última vela (`dateET` de `time.ts`). Las anteriores quedan a la izquierda.
  - Cuando una vela nueva abre otra sesión (en 1m, a las 09:30 con la página abierta desde ayer), el ajuste pasa a la sesión nueva.
  - La línea de la foto, el volumen y la escala de precios no cambian: la escala se ajusta a lo visible, como ahora.
  - El cálculo «velas de la última sesión» va en una función pura, con su test en vitest.
- **`App`:**
  - Cada vez que el estado de `useBackendSocket` pasa a `active` desde otro (IB vuelve, o el backend), vuelve a pedir las velas de la vista. En la vista en vivo, también el perfil. Así:
    - se rellena el hueco entre la caché y las dos velas que manda `catch_up()`;
    - una primera carga que falló sin IB se completa sola.
  - No se pide nada la primera vez que el estado es `active`, porque esa carga ya está en marcha.
- **Aviso** en la vista en vivo con `ib-disconnected`: «velas guardadas · hasta 24 oct, 15:55» (el fin de la última vela, en ET), junto a «cierre» y «descartados».
- `fetchCandles` y el tipo `Candle` no cambian.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo: lo que sale por REST y `/ws` en el backend, y la salida de las funciones puras en el frontend. Nada de espiar llamadas internas, salvo contar las peticiones que recibe `FakeIB` (`historical_requests`), que es lo que ve IB.
- **Backend, por la API** (seam existente: `TestClient` sobre el `FakeIB` de `conftest.py`, con el reloj inyectado, como en `test_api.py`). `test_store.py` cubre las consultas de la caché.
  - `FakeIB.reqHistoricalDataAsync` gana velas por rango: devuelve las de `session_bars` que caen en `durationStr` hasta `endDateTime` (o hasta ahora), según la regla de «N D» que se compruebe. Hoy devuelve siempre todas.
  - Casos:
    - una carga en frío pide la historia entera y devuelve 20 sesiones, y no más aunque IB tenga más;
    - una segunda carga solo pide el hueco desde la cobertura, y devuelve lo mismo más lo nuevo;
    - dos cargas a la vez del mismo ticker e intervalo hacen una sola petición a IB;
    - sin IB, `/api/candles` sirve la caché (también con `?date=`), y un ticker sin caché da 503, no 404;
    - con IB, un ticker desconocido sigue siendo 404;
    - una sesión pasada en la caché no pide nada a IB;
    - IB falla a mitad de una carga y la caché tiene velas: se sirven;
    - el stream guarda la vela que cierra al llegar la siguiente, y una recarga sin IB la trae;
    - la watchlist pone al día su caché fuera de horario sin clientes, en los tres intervalos, y al ciclo siguiente no pide nada más;
    - en horario regular la watchlist no pide velas;
    - un fallo de IB al poner al día un ticker deja un WARNING y sigue con el siguiente.
  - Prior art: `test_api.py` (fixtures `serve`, `ib`, `clock`, `FakeIB.drop()`), `test_subscriptions.py` (`update_bar`, streams), `test_scheduler.py` (la watchlist sin clientes, el mercado abierto y cerrado), `test_store.py`.
- **Frontend:** vitest para la función de «velas de la última sesión» (varias sesiones, una sola, una vela nueva que abre sesión, y una sesión que cruza la medianoche UTC pero no la de ET). El ajuste, el arrastre, ⌥R y el aviso se comprueban a mano en el navegador, con TWS abierto y cerrado.

## Fuera de alcance

- Los indicadores (medias móviles, VWAP…) y su UI: van en la funcionalidad 11.
- Pre-market y post-market (`useRTH=False`).
- Separadores de sesión en el gráfico (el eje de tiempo ya marca los días).
- Cargar más historia al llegar al borde izquierdo arrastrando.
- Purgar la caché, o un límite de tamaño.
- Una caché en el navegador para cuando el propio backend está caído (el indicador «sin backend» sigue igual).
- Otros intervalos (30m, 1h, 1D).
- Guardar la vela en curso en cada actualización.

## Notas

- **Vocabulario nuevo para `GLOSSARY.md`** (en «Tiempo y datos»):
  - **Caché de velas:** las velas del subyacente que llegaron de IB, guardadas en SQLite por ticker e intervalo. A diferencia de una foto, se pueden volver a pedir a IB: la caché sirve para verlas sin IB y para no pedirlas dos veces. _Evitar_: grabación de velas.
  - **Historia:** las sesiones de velas que trae cada carga, la última incluida (`CANDLE_HISTORY_SESSIONS`, 20).
  - **Cobertura:** hasta qué instante la caché de velas de un ticker e intervalo está completa, sin huecos.
- **Hechos por comprobar** (van a `docs/SPEC.md` §11, con la fecha):
  1. Si `durationStr="N D"` con `useRTH=True` cuenta sesiones o días naturales, con un fin de semana y un festivo dentro (por ejemplo, el de Acción de Gracias).
  2. Cuánto tarda IB en responder en frío 20 sesiones de 1m de SPY, y si TWS pone algún límite («Time length exceed max», error 162). Si lo pone, la carga en frío se parte en trozos de 1 semana, uno tras otro.
  3. Si las velas de 5m y 15m de una petición de varios días son las mismas que las de las peticiones de un día (la misma vela de las 09:30, con el mismo volumen).
- `docs/SPEC.md` §7.7 dice hoy «Las velas no se graban». Hay que cambiarlo por la caché.
