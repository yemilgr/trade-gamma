# 01 — Volumen bajo las velas

Status: ready-for-agent
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Relacionado: `docs/SPEC.md` §7.7 (velas), §7.8 (`/api/candles`) y §8.2 (gráfico).

Aquí "volumen" es el del subyacente en cada vela (las barras `TRADES` de IB). No tiene que ver con la métrica `VOL`, que es el volumen de las opciones de cada strike.

## Qué construir

Cada vela lleva debajo una barra con su volumen, como en TradingView.

- **Backend.**
  - `candle()` en `backend/src/candles.py` añade `volume`, tomado de `BarData.volume`.
  - Un volumen de 0 o menos se envía como `null`. Pasa con los índices: IB da 0 de volumen en las velas de SPX, NDX y RUT (comprobado; ver Comments).
  - `candle()` lo usan las tres vías de velas: `/api/candles` de la sesión en curso, `/api/candles?date=` de una sesión pasada y los mensajes `candle` del stream. Las tres lo llevan.
- **Frontend.**
  - El tipo `Candle` (`frontend/src/types.ts`) añade `volume: number | null`.
  - `GexChart` dibuja un histograma superpuesto en el panel principal, no en un panel aparte:
    - Tiene su propia escala de precios, oculta, con márgenes que lo dejan en el 20 % inferior del panel.
    - La escala de precios de las velas no cambia: el perfil GEX conserva toda su altura y las velas bajas pueden quedar por encima de las barras de volumen.
  - Hay barras de volumen solo donde hay velas, en la mitad izquierda, así que no tapan el perfil GEX.
- **Color.**
  - Cada barra va del color de su vela: `--positive` si cierre ≥ apertura, `--negative` si no.
  - Llevan ~40 % de opacidad, para que no compitan con las velas ni con las zonas de gamma.
  - Si hace falta, se añaden como tokens propios en `index.css`.
- **Sin volumen.** Una vela con `volume` `null` no lleva barra. Con un índice no se dibuja ninguna y no se muestra ningún aviso.
- **En vivo.** Cada mensaje `candle` actualiza también la barra de volumen: la de la vela en curso crece con ella, y una vela nueva añade la suya. Se aplica la misma regla que a la vela: no se dibuja una más antigua que la última (`updateCandle` en `GexChart`).
- **Sin lectura del valor.**
  - El histograma no muestra etiqueta del último valor (`lastValueVisible: false`) ni línea de precio.
  - No hay lectura en la leyenda.
  - No hay botón para ocultarlo: el botón **líneas** no lo afecta.
  - No lleva media móvil.

## Notas

- **Unidades.** Hay que comprobar contra TWS si IB da el volumen de las barras de acciones de EE. UU. en acciones o en lotes de 100: compararlo con el de TradingView para la misma vela de SPY. No cambia nada visible, porque la escala está oculta y solo cuenta la proporción entre barras, pero hay que dejarlo anotado en `docs/SPEC.md` §11 (hechos comprobados) con la fecha.
- **Lightweight Charts 5.2.** El histograma es un `HistogramSeries` en el panel 0 con `priceScaleId` propio. Los márgenes van en `chart.priceScale(id).applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } })`.
- **Escala de tiempo.** `keepCandlesLeft` cuenta las barras de la serie de velas. El histograma tiene los mismos tiempos y no cambia el cálculo.

## Criterios de aceptación

- [x] `/api/candles/SPY` y los mensajes `candle` traen `volume`. Para un índice, `volume` es `null`.
- [x] Un test en `pytest`:
  - `candle()` copia el volumen de la barra;
  - un volumen de 0 o negativo da `null`.
- [ ] Comprobado en el navegador (todo menos la vela en curso, ver Comments):
  - SPY en vivo: hay barras de volumen en el 20 % inferior, del color de su vela, y la de la vela en curso crece;
  - SPY en una sesión pasada también tiene volumen;
  - SPX no dibuja ninguna barra de volumen y no muestra ningún aviso;
  - el perfil GEX, los niveles y el tooltip de las barras GEX se ven y funcionan como antes;
  - cambiar de intervalo (1m / 5m / 15m) y de ticker redibuja el volumen.
- [x] Unidades del volumen de IB comprobadas y anotadas en `docs/SPEC.md` §11.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §7.7, la respuesta de `/api/candles` en §7.8 y el volumen en §8.2;
  - `CLAUDE.md`: las entradas de `candles.py` y `GexChart.tsx`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

**2026-10-24 (implementación).**

- **Unidades.** IB da el volumen en acciones, consolidado (`docs/SPEC.md` §11.8). La vela de 15 min de las 09:30 del 23 oct de SPY trae 1.995.799. TradingView (`AMEX:SPY`) da 291.438 para esa vela: solo cuenta una bolsa.
- **Índices.** SPX trae volumen 0, no −1, así que la regla de `null` es "0 o menos".
- **Navegador.** Comprobado el sábado 24 oct, con el mercado cerrado:
  - SPY en la última sesión (23 oct, 5m), con su volumen, sus colores y el perfil GEX intactos;
  - SPY en una sesión pasada (22 oct) a 5m y a 15m;
  - SPX sin barras y sin aviso nuevo.
- **Pendiente.** Falta ver en una sesión abierta que la barra de la vela en curso crece. Usa el mismo camino que la vela (`updateCandle`).
