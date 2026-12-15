# 06 — Velas más cortas que su intervalo

**Status:** ready-for-agent

**Bloqueado por:** —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**, **sesión**, **caché de velas**). Sale del [ticket 05](05-comprobar-con-tws-las-velas-de-20m-y-de-horas.md), con las horas que da IB. Relacionado: `docs/SPEC.md` §11.15.

## Problema

En 20m, 1h, 2h, 3h y 4h, la primera vela de la sesión dura menos que su intervalo, y en algunos casos también la última. IB las alinea a la hora en punto y no a las 9:30: la primera de 1h es 9:30–10:00. El código supone en todas partes que una vela dura su intervalo entero (`intervalSeconds(interval)`, `INTERVALS[interval].length`):

- **Cuenta atrás** (`CandleCountdown.tsx`, `time.ts` `secondsLeftInCandle`): en la primera vela cuenta de más. En 1h, a las 9:30 dice 60:00 y la vela cierra a las 10:00. En 4h dice 4 horas y cierra en hora y media.
- **`timeX`** (`liquidity.ts`): las burbujas, el mapa de liquidez y los dibujos de la primera vela se aprietan a su izquierda. En 1h, lo de las 9:59 cae a la mitad de la vela.
- **`foldSpot`** (`contractChart.ts`): construye las velas siguientes desde la última más N intervalos. En 1h, tras la de las 9:30 abre una a las 10:30, que IB no tiene.
- **`save_closed`** (`candles.py`): al cerrar la primera vela, mueve la cobertura de la caché a inicio + intervalo, que aún no ha llegado (en 4h, cierra a las 11:00 y la cobertura dice 13:30). Hasta entonces `_covered` da la caché por completa y una carga no le pide a IB la vela en curso. Visto leyendo el código, sin reproducirlo.
- También usan inicio + intervalo, y hay que mirarlos: `candlesEndET` (`time.ts`), `forming` (`companion.ts`), el RVOL de `alerts.ts`, `step` del replay en `ChartView.tsx` y `entryPosition`.

## Qué construir

Una sola regla para el fin de una vela, en el frontend y en el backend, y usarla en los sitios de arriba. Las horas que dio IB caben todas en una cuadrícula de múltiplos del intervalo desde la medianoche **UTC**, cortada por la apertura y el cierre:

```
fin = min((floor(inicio / intervalo) + 1) × intervalo, cierre de la sesión)      en segundos Unix
```

Vale igual para 1m–30m, en los que da inicio + intervalo. La vela de 1d no entra: se queda como está.

## Criterios de aceptación

- [ ] El fin de la vela, puro y con tests, en invierno y en verano: 20m (9:30–9:40), 1h (9:30–10:00), 2h (9:30–11:00 en invierno, 9:30–10:00 en verano), 3h (9:30–10:00 y 9:30–11:00), 4h (9:30–11:00 y 9:30–12:00), y la última de 2h y 4h (15:00–16:00 en invierno).
- [ ] En un medio día, la última acaba a las 13:00 (4h: 11:00–13:00).
- [ ] La cuenta atrás, `timeX`, `foldSpot` y `save_closed` usan ese fin; los demás sitios de la lista, revisados.
- [ ] En 1m–30m, salvo 20m, nada cambia.
- [ ] `docs/ARCHITECTURE.md` al día en los módulos tocados.
