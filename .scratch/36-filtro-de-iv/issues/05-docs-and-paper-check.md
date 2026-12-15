# 05: Documentation and check in PAPER

**What to build:** `docs/ARCHITECTURE.md` entries for `iv_context.py`, `options.py`, `orders.py` and the settings; the glossary terms **IV Rank**, **IV / HV** and **Filtro de IV**; CLAUDE.md's vitest list if a new test file appears. Then check by hand in PAPER, against TWS, the assumptions of the spec: that both history types return daily bars for an ETF, a stock and an index (SPX, NDX); that they don't starve `candles.py` of historical-data requests; the error IB gives without the subscription; and whether 0.70 and 1.5 are sensible defaults. Record what IB did.

**Blocked by:** 01, 02, 03, 04

**Status:** done

- [x] ARCHITECTURE.md, GLOSSARY.md and CLAUDE.md up to date
- [x] Both histories checked in PAPER on an ETF, a stock and an index
- [x] What IB actually did recorded in the spec, replacing the assumptions

## Comments

Documentación hecha. CLAUDE.md no cambia: no hay ningún fichero de tests nuevo en el frontend. Queda por comprobar a mano, con TWS en PAPER:

- Poner `Max IV rank` y `Max IV / HV` en Settings (sin topes no se pide nada a IB).
- En un ETF (SPY), una acción y un índice (SPX, NDX): que llegan las barras diarias de `OPTION_IMPLIED_VOLATILITY` y `HISTORICAL_VOLATILITY`, y que IV Rank e IV / HV de la vista previa cuadran con los de TWS.
- Con un tope muy bajo: en selección automática, Buy Call / Buy Put se rechaza (también con Ctrl+Shift+C / P); en manual, solo avisa y la orden sale.
- Una petición de volatilidad sin respuesta puede retrasar un Buy Call / Buy Put 30 s (la vista previa, la orden y la cadena manual la esperan). La cotización de la orden se toma después. Esa respuesta incompleta se guarda 60 s, así que la orden que confirma la vista previa no vuelve a esperar.
- Una respuesta sin barras (por ejemplo, un error de pacing o la falta de suscripción) se guarda también 60 s: durante ese tiempo el filtro no rechaza por la medida que falta y solo avisa `unavailable`; después se vuelve a pedir. Solo una respuesta con las dos medidas se guarda una hora.
- Con el tope puesto en `.env`, escribir `off` en el campo de Settings lo desactiva (la vista previa deja de mostrar las medidas si no queda ningún tope); Reset vuelve al del entorno.
- Qué código de error da IB sin la suscripción (mirar el log).
- Que estas peticiones no dejan sin cupo de datos históricos a las velas (`candles.py`), abriendo varios tickers seguidos.
- Si 0.70 y 1.5 son topes razonables, sobre todo en 0DTE.
- Anotar en la spec lo que hizo IB, en lugar de las suposiciones.

### Comprobado contra TWS (2026-12-15, 14:15–14:30 ET, puerto 7497, PAPER)

Con conexiones aparte de solo lectura y el propio `IvHistory` / `_context`. No se probó nada en la página.

- **Las dos series llegan para ETF, acciones e índices.** Un año de `OPTION_IMPLIED_VOLATILITY` son 250–251 barras hasta hoy (la de hoy, en vivo). Una semana de `HISTORICAL_VOLATILITY` son 4 barras, la última de ayer: IV / HV divide la IV de ahora entre la HV del último cierre.
- **IV y HV cuadran** con los datos en vivo de IBKR (`implied_vol_underlying`, `historical_vol`), con diferencias en la tercera cifra por los minutos entre una lectura y otra. El percentil de 52 semanas calculado con la misma serie, también (±0,02). El IV Rank no lo da esa fuente; se comparó aparte (abajo).

| | IV | HV | IV Rank | IV / HV | Percentil 52 sem. (IBKR) |
|---|---|---|---|---|---|
| SPY | 20.5 % | 25.2 % | 49 % | 0.81 | 92 % |
| QQQ | 27.4 % | 38.1 % | **12 %** | 0.72 | 94 % |
| NVDA | 60.4 % | 119.7 % | 73 % | 0.51 | 95 % |
| AAPL | 25.1 % | 28.2 % | 58 % | 0.89 | 51 % |
| SPX | 20.7 % | 23.9 % | 49 % | 0.86 | 93 % |
| NDX | 27.7 % | 37.3 % | 48 % | 0.74 | 92 % |

- **Fallo: un día malo de IB falsea el IV Rank durante un año.** La barra de QQQ del 30 nov trae 125.9 % en apertura, máximo, mínimo y cierre, entre días de 24–33 %. Como es el máximo del año, el rank sale 12 % en lugar de 53 %, y el tope no rechazaría nada en QQQ. Las barras con un solo valor (apertura = máximo = mínimo = cierre) son las sospechosas: de los seis, solo QQQ (30 nov) y SPY (9 y 10 feb, 17 ago; la de agosto, 24.4 % entre días de 12 %) tienen alguna. **Corregido** (`_year` en `iv_context.py`): no cuentan para el mínimo ni el máximo, salvo que la mayoría sean así. Vuelto a pedir a IB con el arreglo: QQQ 53 %, y los demás igual que antes.
- **0.70 es un tope laxo ahora mismo.** El pico del 20 nov estira el rango: SPY y SPX están por encima del 92 % de los días del año y su rank es 49 %.
- **Espera.** Un ticker a solas tardó de 0,7 a 5,5 s. Varios a la vez, hasta 30 s, y con siete quedaron cuatro peticiones sin respuesta. Antes se habían hecho decenas de peticiones seguidas, así que puede ser el límite de IB y no el uso normal.
- **Las velas no lo notan:** cuatro cargas de 5 sesiones en 5m lanzadas a la vez que siete contextos tardaron de 0,5 a 0,9 s.
- **Sin comprobar:** el error sin la suscripción (esta cuenta la tiene), y todo lo de la página: el rechazo en automática, el aviso en manual, `off` y Reset.

**IV Rank contra TWS y Barchart** (capturas del usuario, 2026-12-15, hacia las 14:30 ET):

| | App, con el arreglo | TWS (`52IVR`) | Barchart |
|---|---|---|---|
| SPY | 48 % | 50 | 51.79 % |
| QQQ | 53 % | **14** | 51.46 % |

En SPY las tres coinciden, con las diferencias de usar cada una su propia IV. En QQQ, TWS da casi lo mismo que la app antes del arreglo (12 %): arrastra el mismo dato falso del 30 nov. Barchart, que no usa la serie de IB, da lo que la app con el arreglo. Así que en QQQ la app **no debe** coincidir con TWS.

**Cerrado (2026-12-15):** el usuario probó los topes en la app y los da por buenos, sin detalle de cada paso (aviso en manual, rechazo en automática, `off`). Sigue sin verse qué error da IB sin la suscripción, y nada depende de ello: la medida que falta solo se avisa.

Días del último año en que habría saltado cada tope, con las series de IB y el cálculo de la app:

| Tope | SPY | QQQ |
|---|---|---|
| IV Rank 0.5 | 4 % | 26 % |
| IV Rank 0.7 | 1 % | 11 % |
| IV / HV 1.3 | 24 % | 8 % |
| IV / HV 1.5 | 6 % | 2 % |
