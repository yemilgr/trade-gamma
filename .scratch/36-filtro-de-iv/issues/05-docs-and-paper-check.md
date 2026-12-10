# 05: Documentation and check in PAPER

**What to build:** `docs/ARCHITECTURE.md` entries for `iv_context.py`, `options.py`, `orders.py` and the settings; the glossary terms **IV Rank**, **IV / HV** and **Filtro de IV**; CLAUDE.md's vitest list if a new test file appears. Then check by hand in PAPER, against TWS, the assumptions of the spec: that both history types return daily bars for an ETF, a stock and an index (SPX, NDX); that they don't starve `candles.py` of historical-data requests; the error IB gives without the subscription; and whether 0.70 and 1.5 are sensible defaults. Record what IB did.

**Blocked by:** 01, 02, 03, 04

**Status:** ready-for-human

- [x] ARCHITECTURE.md, GLOSSARY.md and CLAUDE.md up to date
- [ ] Both histories checked in PAPER on an ETF, a stock and an index
- [ ] What IB actually did recorded in the spec, replacing the assumptions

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
