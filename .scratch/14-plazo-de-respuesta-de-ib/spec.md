# 14 — Plazo de respuesta de IB

Fecha: 2026-10-30 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**foto**, **ciclo**, **1.er / 2.º vencimiento**, **ventana de strikes**). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar: §7.2 (cadena), §7.3 (spot de la foto), §7.4 (planificador), §7.8 (API) y §11 (hechos comprobados).

## Problema

El 2026-10-30 el perfil de QQQ no llegaba nunca: `/api/profile/QQQ` se quedaba pendiente, sin respuesta ni error. Tampoco se grabó ninguna foto en todo el día, ni de QQQ ni de SPY (solo una de SPY a las 09:30:04 ET), y los clientes no recibieron ningún mensaje `profile`.

La causa: IB no terminó nunca de listar los contratos de QQQ del 2 de noviembre (el 2.º vencimiento). A `reqContractDetails` le mandó 302 contratos, con huecos (sin la call de 685, ni la de 730, ni la de 765), y después nada: ni el fin de la lista (`contractDetailsEnd`) ni un error. Con el 3 de noviembre pasó lo mismo, y con los de SPY del 2 de noviembre no (298 contratos en 5 s). `ib_async` no pone plazo a `reqContractDetailsAsync`, así que `Contracts._fetch` esperaba para siempre. Y como la foto de un ticker en curso se comparte:

- el ciclo, que hace las fotos de un ticker detrás de otro, se quedó atascado en QQQ (de la watchlist, sin clientes que irse) desde la apertura, y con él SPY;
- cada `/api/profile/QQQ` se unía a esa misma foto atascada;
- `/api/profile/SPY` sí respondía, porque hacía su propia foto fuera del ciclo.

No es la primera vez: el 23 de octubre TWS no respondió a ningún `reqContractDetails` de un índice ni de sus opciones (§11.6 de la spec). Todas las peticiones a IB de las que depende una foto pueden quedarse así: calificar el ticker, su horario, su cadena, los contratos de cada vencimiento y el precio del subyacente (`reqTickers`, que espera el fin de la foto de mercado).

## Solución

Cada petición a IB que `ib_async` espera sin plazo tiene uno: **30 s** (`ANSWER_SECONDS`). Pasado el plazo, la petición se da por no respondida:

- **Contratos de un vencimiento** (una petición por vencimiento y trading class): la foto sigue sin ellos. El vencimiento se queda en la foto, pero sin contratos: las barras y los niveles salen del que sí respondió. Se registra un WARNING y se vuelve a pedir 10 minutos después (`RELIST_SECONDS`), no en cada foto, porque cada intento cuesta el plazo entero.
- **Lo demás** (el ticker, su horario, su cadena, el precio): la foto falla con `NoAnswer`, un `ConnectionError`. La API responde 503 con el error, y el ciclo registra un WARNING y sigue con el siguiente ticker, como con cualquier otro fallo de IB.

Así, ninguna foto espera más que unos pocos plazos, el ciclo nunca se queda atascado, y una petición a la API siempre acaba respondiendo.

## Historias de usuario

1. Como trader, quiero que el perfil de un ticker llegue aunque IB no termine de listar uno de sus vencimientos, para ver al menos las barras y los niveles del otro.
2. Como trader, quiero que, si IB no responde a lo que necesita una foto, la carga del perfil acabe con un error en lugar de quedarse pendiente para siempre, para saber que no va a llegar.
3. Como trader, quiero que un ticker al que IB no responde no pare el ciclo, para que los perfiles de los demás, los de la watchlist incluidos, se sigan grabando y llegando en directo.
4. Como trader, quiero que el vencimiento que IB no listó se vuelva a pedir solo de vez en cuando, para que cada foto no tarde el plazo entero mientras IB siga sin responder.
5. Como trader, quiero que el vencimiento vuelva a la foto en cuanto IB lo liste, sin reiniciar el backend.
6. Como trader, quiero un WARNING en el log que diga qué no respondió IB, para entender por qué falta un vencimiento o un perfil.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Un plazo en cada petición que `ib_async` espera sin él | Solo en la de los contratos de un vencimiento, la que falló hoy | El 23 de octubre la que no respondió fue la del horario de un índice. Cualquiera de ellas atasca el ciclo |
| 30 s | 10 o 20 s | La foto del precio (`reqTickers`) tarda hasta 11 s en terminar, y listar un vencimiento de SPY unos 5 s. 30 s deja margen, y en el ciclo de 60 s caben la foto de SPY y una de QQQ que agota el plazo |
| Un vencimiento sin respuesta: la foto sigue sin él | Fallar la foto entera | El 1.er vencimiento, el de las barras, respondió. Sin perfil no se ve nada; con uno, casi todo |
| Sin respuesta, sin contratos: no se usan los que llegaron | Usar los 302 que llegaron | Llegaron con huecos, y `ib_async` no los da sin el fin de la lista (habría que leer sus estructuras privadas). Una lista a medias daría un GEX falso sin decirlo |
| Se vuelve a pedir pasados 10 minutos | En cada foto, como un vencimiento que IB respondió con error | Una respuesta con error llega enseguida y no cuesta nada pedirla otra vez. Una sin respuesta cuesta los 30 s enteros en cada foto, y retrasaría el ciclo y cada carga del perfil |
| `NoAnswer` hereda de `ConnectionError` | Una excepción nueva con su propio código HTTP | La API (503) y el ciclo (WARNING) ya tratan `ConnectionError` como «IB no está para esto». Es lo mismo |
| El plazo en el backend | Un `AbortController` en el frontend | El ciclo también se atasca, sin ningún cliente. Y con el plazo, toda petición a la API acaba |

### Plazo (`answers`, módulo nuevo)

- `ANSWER_SECONDS = 30`.
- `NoAnswer(ConnectionError)`: IB no respondió a tiempo.
- `answered(request, what)`: espera `request` como mucho `ANSWER_SECONDS` (leído al llamar, para que las pruebas lo cambien). Pasado el plazo, lo cancela y lanza `NoAnswer("IB didn't answer {what} in 30 s")`.
- Cancelar la espera no cancela nada en IB: la respuesta que llegue después, `ib_async` la descarta (como las de antes de una desconexión).

### Contratos (`contracts`)

- `underlying` (`qualifyContractsAsync`), `_sessions` (los `ContractDetails` del subyacente, para el horario) y la cadena (`reqSecDefOptParamsAsync`) van con `answered`: sin respuesta, `NoAnswer`.
- **Contratos de cada vencimiento:**
  - Cada petición va con su plazo. Las de un mismo `_fetch` van a la vez (`gather`), así que todas juntas tardan como mucho un plazo.
  - Una sin respuesta no tiene contratos, como una con error, y se registra un WARNING con el ticker, el vencimiento y la trading class.
  - La banda se guarda siempre, con `retry_at`, el instante a partir del cual se vuelve a pedir: ninguno si IB los listó todos; ahora mismo si alguno respondió con error (la próxima foto, como hasta ahora); dentro de `RELIST_SECONDS` (600) si alguno no respondió.
  - `options` vuelve a pedir la banda entera cuando llega `retry_at`, además de cuando cambia la sesión o el spot se acerca a su borde.
- `Contracts(ib, strike_window_pct, em_multiple, now)`: `now` inyectado, como en `Chain`, para las pruebas.

### Spot de la foto (`spot`)

- `current_spot` espera `reqTickersAsync` con `answered`: sin respuesta, `NoAnswer`.

### Planificador y API

- Sin cambios de código: `NoAnswer` es un `ConnectionError`. El ciclo lo registra como WARNING y sigue, y la API responde 503 `{"error": "IB didn't answer …"}`. El frontend lo muestra como cualquier error del perfil.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo, contra el IB falso de `tests/conftest.py`, con el plazo a 0,05 s.
- El IB falso aprende a no responder nunca: los contratos de un vencimiento (`unanswered_expirations`), la cadena (`unanswered_chains`) y la foto del precio (`unanswered_snapshots`), además de los contratos de un símbolo (`unanswered`), que ya sabía.
- **`test_contracts.py`:**
  - un vencimiento sin respuesta se queda en la ventana sin contratos, el otro con los suyos, con un WARNING;
  - no se vuelve a pedir antes de `RELIST_SECONDS`, sí después, y entonces entra;
  - el ticker, el horario o la cadena sin respuesta son `NoAnswer`, un `ConnectionError`.
- **`test_spot.py`:** el precio sin respuesta es `NoAnswer`.
- **`test_scheduler.py`:** con la watchlist SPY y QQQ, y un vencimiento de QQQ sin respuesta, el ciclo termina con los perfiles de los dos.
- **`test_api.py`:** un perfil cuyo precio IB no responde es un 503 con el error.

## Fuera de alcance

- Las dos peticiones de cada carga en desarrollo: son de `StrictMode` de React, que en desarrollo monta cada componente dos veces. En producción es una. Al backend no le cuesta nada: las dos comparten la misma foto.
- Avisar en la UI de que falta un vencimiento («2.º vencimiento: IB no lo listó»).
- Usar los contratos que llegaron de un vencimiento sin terminar.
- Pedir los contratos de un vencimiento de otra forma (por strike, o calificando cada uno) cuando IB no lo lista.
- Un plazo en las velas (`reqHistoricalDataAsync` ya tiene el suyo en `ib_async`, de 60 s) y en la búsqueda (`reqMatchingSymbolsAsync`, de 4 s).

## Notas

- **Comprobado el 2026-10-30** (TWS, cliente 97, solo lectura, 10:00–10:20 ET): de QQQ, el 30 de octubre lista 454 contratos en 0,5 s; el 2 y el 3 de noviembre, ni todos ni solo las calls, no terminan en 45 s. Con el socket a la vista, del 2 de noviembre llegan 302 filas en 0,5 s y luego nada. De SPY, el 2 de noviembre lista 298 en 5 s. `reqTickers` de QQQ tarda 11 s.
- **Memoria**: los contratos de una petición sin respuesta se quedan en `ib_async` hasta la próxima desconexión (unos cientos de `ContractDetails`). Con un intento cada 10 minutos, son unos 40 al día como mucho, y TWS se reinicia cada noche.
- Al terminar: actualizar `docs/SPEC.md` (§7.2, §7.3, §7.4, §7.8 y un hecho nuevo en §11) y el `CLAUDE.md` (`contracts.py`, `chain.py`, `scheduler.py`, `api.py` y el módulo nuevo `answers.py`).
