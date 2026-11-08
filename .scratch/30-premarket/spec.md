# 30 — Velas del premarket

Fecha: 2026-11-08 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**premarket**, **caché de velas**, **cobertura**, **historia**, **tramo anterior**, **intervalo**, **ajustes**, **indicador**). Sin ADR: se revierte con un ajuste y un `ALTER TABLE`, y no hay una disyuntiva sorprendente. Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)). Origen: `TODO.md` ("Opening Range y premarket"), spec 28 (fuera de alcance: "Velas del premarket").

## Problema

Todas las peticiones de velas a IB usan `useRTH=True`: el gráfico empieza a las 9:30 ET. El trader que opera la apertura no ve cómo se formó el precio antes (rangos del premarket, gaps, soportes), y TradingView sí lo muestra, con una franja de fondo distinta.

## Solución

Un ajuste, `premarket_candles` (apagado por defecto), que trae también las velas de 4:00 a 9:30 ET de los intervalos que dividen la apertura. Se dibujan con sus colores normales sobre una **franja vertical de fondo distinta**, de alto completo, como TradingView. Un shortcut, **Alt+Shift+E** (⌥⇧E en Mac), alterna el mismo ajuste. Los indicadores de todo el día (VWAP y su banda, medias, nube EMA, RVOL, rango del ATR) cuentan las velas del premarket mientras se muestran (cambio posterior, 2026-11-08); el rango de apertura, PDH/PDL y el cierre anterior siguen siendo del horario regular. Apagado, no cambia nada.

## Historias de usuario

1. Como trader, quiero activar el premarket en los ajustes, para ver qué pasó antes de la apertura.
2. Como trader, quiero alternarlo con Alt+Shift+E sin abrir el diálogo, para mirarlo y quitarlo al vuelo.
3. Como trader, quiero que el premarket tenga el fondo de otro color en toda su franja vertical, para distinguirlo de un vistazo.
4. Como trader, quiero que las velas del premarket conserven sus colores de subida y bajada, para leerlas igual.
5. Como trader, quiero ver el premarket formarse en vivo antes de las 9:30, para operar la apertura.
6. Como trader, quiero que el VWAP, el Opening Range, el RVOL, las medias, el ATR y PDH/PDL no cambien al alternar, para que sus definiciones sigan siendo las de la sesión regular.
7. Como trader, quiero que el premarket acompañe también a los tramos anteriores (al desplazarme a la izquierda), para que no haya sesiones sin él.
8. Como trader, quiero que lo traído se guarde, para no pedirlo a IB la próxima vez ni perderlo sin IB.
9. Como trader, quiero que si IB no da el premarket el gráfico regular cargue igual, con un aviso discreto, para no quedarme sin gráfico.
10. Como trader, quiero que el ajuste no haga nada (y el tooltip lo diga) en 20m, 1h, 2h, 3h, 4h y 1d, para entender por qué no hay franja.
11. Como trader, quiero ver el volumen de las velas del premarket, sin RVOL, para no leer un RVOL inventado.
12. Como trader, quiero que con el ajuste apagado todo sea exactamente como hoy.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Solo premarket (4:00–9:30 ET); el after-hours se descarta en el backend | Horario extendido completo | Es lo pedido; el after-hours se anota en `TODO.md` |
| Ajuste del backend `premarket_candles`, global, apagado por defecto | Estado de frontend en `localStorage` | Se pidió en la configuración; un único valor que comparten el diálogo y el shortcut |
| Shortcut Alt+Shift+E, por `event.code === 'KeyE'` | Alt+P | Elegido por el usuario; en Mac ⌥⇧E escribe un carácter |
| Una segunda petición a IB (`useRTH=False`), la regular intacta | Pasar todo a `useRTH=False` | Cero regresión con el ajuste apagado; un fallo del premarket no impide el gráfico regular |
| Columna `premarket` en `candle` y tabla `premarket_cover` | Reutilizar `candle_cover` | Que la caché llegue hasta ahora no significa que tenga el premarket |
| Premarket solo en 1m, 2m, 3m, 5m, 10m, 15m y 30m | Partir las velas que cruzan las 9:30 | Un intervalo que no divide la apertura mezclaría premarket y regular (mismo criterio que `not-divisible` del Opening Range) |
| El premarket nunca define la historia | Contar sesiones de premarket | Acompaña a las velas regulares ya cargadas, también en `earlier()` |
| ~~Indicadores solo con velas regulares~~ (revertido 2026-11-08: cuentan el premarket mostrado, salvo OR, PDH/PDL y cierre anterior) | | |
| Franja como primitiva de panel, por debajo de todo | Color de fondo por vela | Es lo que hace TradingView: toda la franja vertical |
| Stream en vivo con `useRTH=False` mientras el ajuste esté activo | Solo historia | El premarket sirve para verlo formarse |

### Backend

- **Ajuste** `premarket_candles` (`bool`, env `PREMARKET_CANDLES`, sección *Candles*) en `settings.py` y `config.py`; se aplica recargando los gráficos (`reloadsCharts`). `CandleCache.apply(config)` lo guarda.
- **Regla de intervalo:** `premarket_intervals`: los de `INTERVALS` cuya duración divide 9:30 ET (570 min): 1m, 2m, 3m, 5m, 10m, 15m, 30m. Fuera de ellos (y con el ajuste apagado) no se pide ni se sirve premarket.
- **Store:** columna `premarket INTEGER NOT NULL DEFAULT 0` en `candle` (migración `ALTER TABLE` si falta) y tabla `premarket_cover (symbol, interval, through)`. `save_candles(..., premarket=True)` y `candles(..., premarket=...)`. Las lecturas regulares filtran `premarket = 0`; `cached_sessions` y la cobertura regular no cambian. `drop_covers` borra también `premarket_cover`.
- **Carga:** `CandleCache.candles` mantiene su camino regular y, con el ajuste activo y el intervalo permitido, añade `_update_premarket`: una petición `useRTH=False` (`_session_bars` con `rth=False`), a través de `answers.answered`, para las sesiones desde la fecha de la primera vela regular cargada hasta ahora, comparte `_fetching` con la clave `(ticker, interval, "pre")`. Se guardan solo las velas con hora ET < 9:30 y se descarta el resto (after-hours incluido). Su cobertura es la de `premarket_cover`.
- **`earlier()`:** con el ajuste activo, el tramo anterior también trae el premarket de esas sesiones.
- **Respuesta:** `GET /api/candles/{symbol}` devuelve la lista regular con las velas de premarket mezcladas en orden de tiempo, cada una con `"premarket": true`; las regulares no llevan el campo. Con el ajuste apagado, la respuesta es idéntica a la de hoy. Si la petición del premarket falla, se devuelve la regular y la cabecera `X-Premarket-Error: <motivo>` (WARNING en el log). Sin velas de premarket, no hay cabecera.
- **Stream:** con el ajuste activo y el intervalo permitido, `CandleStream` abre `keepUpToDate` con `useRTH=False`; descarta las velas con hora ≥ 16:00 ET antes de enviarlas y de cachearlas; marca `"premarket": true` las anteriores a 9:30; `save_closed` las guarda con `premarket=True`. Cambiar el ajuste reabre los streams.
- **Con IB caído**, la caché sirve lo que tenga de premarket si el ajuste está activo.

### Frontend

- **Ajuste:** entrada en `SETTINGS` (`settings.ts`), `kind: 'boolean'`, etiqueta `Pre-market candles`, tooltip "Intraday intervals of 1, 2, 3, 5, 10, 15 and 30 minutes only".
- **Shortcut:** `PREMARKET` en `shortcut.ts` (`Alt+Shift+E`, hint `⌥⇧E` / `Alt Shift E`, descripción `Show or hide pre-market`, `altShiftOnly(event) && event.code === 'KeyE'`), en `SHORTCUTS` y en la ayuda ⌘/. Alterna el valor del ajuste y lo guarda como cualquier otro (`saveSettings`), con los mismos efectos que cambiarlo en el diálogo.
- **Modelo puro** en `premarket.ts` (vitest): `isPremarket(candle)`, `regularCandles(candles)` (sin las marcadas), `premarketBands(candles)` (los tramos `{from, to}` de velas consecutivas de premarket por sesión), `premarketAllowed(interval)`.
- **Indicadores:** `indicatorLines` recibe todas las velas; `openingRange`, `previousDayLevels` (del día anterior) y `completedSessions` (cierre) usan `regularCandles` por dentro. Las líneas sí se dibujan en la franja.
- **Franja:** `PremarketPrimitive` (primitiva de panel de Lightweight Charts, como `gexProfilePrimitive`), un rectángulo de alto completo por tramo, dibujado por debajo de las velas, el GEX, la liquidez y los indicadores; color `--premarket-bg` en cada tema (en `index.css`) (oscuro y claro, baja opacidad). Las velas conservan sus colores.
- **Volumen:** las barras del premarket usan los colores normales de subida y bajada, sin resaltar por RVOL; el tooltip muestra el volumen y omite el RVOL.
- **Aviso:** `fetchCandles` lee `X-Premarket-Error`; la leyenda (`Legend.tsx`) muestra `Pre-market candles unavailable: <motivo>` (sin toast).
- **`ChartView`/`GexChart`:** pasan la serie completa; `placeCandleTimes`, `earlier.ts` (`prepend`) y el stream en vivo aceptan velas con `premarket`. Los dibujos, ancladas a instantes, y Reset view no cambian de comportamiento.

## Decisiones de pruebas

- Una buena prueba comprueba el comportamiento externo (qué velas salen de una caché y un IB falso), no el orden de las llamadas.
- **Seam: `CandleCache`** en `tests/` con el `FakeIB`: ajuste apagado (sin segunda petición; respuesta idéntica a la de hoy); activo en 5m (segunda petición con `useRTH=False`, se guarda solo lo anterior a las 9:30, se descarta el after-hours); en 20m, 1h y 1d no se pide; segunda llamada servida de la caché sin IB; `premarket_cover` independiente de la regular; `earlier()` trae el premarket de su tramo; fallo de IB en el premarket (la regular se devuelve y queda el motivo); IB caído (sirve la caché); una petición a la vez compartida.
- **Seam: `Store`**: migración de una base sin la columna; las lecturas regulares no ven el premarket; `drop_covers`.
- **Seam: `CandleStream`**: con el ajuste activo abre `useRTH=False`, descarta ≥16:00, marca el premarket y lo cachea con `premarket=True`; con él apagado, sin cambios.
- **API:** la cabecera `X-Premarket-Error`; el campo `premarket` solo en esas velas.
- **Seam: `premarket.ts`** en `premarket.test.ts` (vitest): `regularCandles`, `premarketBands` (varias sesiones, sesión sin premarket, tramo interrumpido), `premarketAllowed` por intervalo; `indicators.test.ts`: los resultados son los mismos con y sin velas de premarket; `shortcut.test.ts`: `PREMARKET` solo con ⌥⇧E, no con ⌥E ni ⌥R; `settings.test.ts`: el ajuste.
- La franja, los colores en los dos temas, el volumen, el vivo antes de las 9:30 y cómo parte IB las barras en la frontera de las 9:30 se comprueban a mano con `/run` y TWS (CLAUDE.md avisa de que varios comportamientos de IB son suposiciones).

## Fuera de alcance

- After-hours (16:00–20:00 ET): anotar en `TODO.md`.
- Indicadores del premarket (máximo/mínimo del premarket como niveles): sigue en `TODO.md` ("Opening Range y premarket").
- Premarket en 20m, 1h o más, y en el diario.
- Color de franja configurable.
- Cualquier cambio de los indicadores, de `CANDLE_HISTORY_SESSIONS` o de los dibujos.

## Notas

- Suposición a verificar con TWS: que IB parta las barras de 1m–30m en las 9:30 sin mezclar premarket y regular, y cómo cuenta `durationStr` con `useRTH=False`.
- Los tokens `--premarket-bg` están en `index.css` (donde viven los temas), no en `theme.ts`; `premarket_cover` tiene una columna `first` (`premarket_cover (symbol, interval, first, through)`).
- Al terminar, actualizar `docs/ARCHITECTURE.md` (`candles.py`, `store.py`, `api.py`, `settings`, `shortcut.ts`, `indicators.ts`, `ChartView`, `GexChart`, `Legend`, `theme.ts`), `docs/SPEC.md` si habla de las velas, la tabla de atajos de `CLAUDE.md` si la hay, y marcar la entrada de `TODO.md`. La ayuda de shortcuts (⌘/) lista `PREMARKET` sola por estar en `SHORTCUTS`.
