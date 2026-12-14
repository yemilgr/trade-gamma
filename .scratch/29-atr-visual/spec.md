# 29 — ATR visual (niveles de ATR sobre el cierre anterior)

Fecha: 2026-11-08 · Status: resolved

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**ATR**, **cierre anterior**, **niveles de ATR**, **movimiento esperado**, **indicador**). Sin ADR: es un indicador más del [spec 12](../12-indicadores/spec.md), sin estado en el backend y fácil de revertir. Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)). Origen: `TODO.md`, Indicadores.

## Problema

Para saber cuánto del rango diario típico lleva recorrido el precio, y dónde suele agotarse, el trader calcula a mano el ATR y marca niveles sobre el cierre anterior. La app no los muestra, y tampoco lo compara con el movimiento esperado de las opciones, que sí dibuja.

## Solución

Un indicador nuevo, **ATR levels**, en el desplegable **indicators**: la línea del cierre anterior (`PC`) y, a partir de ella, niveles al 25 %, 50 %, 75 % y 100 % del ATR hacia arriba y hacia abajo (el 100 % es ±1 ATR). Solo sobre la última sesión, de su primera vela a la última, como PDH/PDL. Los cuatro porcentajes se activan por separado con botones `25 50 75 100` en su fila. Se calcula en el navegador con las velas ya cargadas; **no hay cambios en el backend**. Un chip en la leyenda del gráfico compara el ATR con el movimiento esperado de la foto mostrada.

## Historias de usuario

1. Como trader, quiero activar **ATR levels** desde **indicators**, para ver el cierre anterior y los niveles sin dibujarlos.
2. Como trader, quiero elegir qué porcentajes ver (25, 50, 75, 100) en la misma fila, para quitar ruido.
3. Como trader, quiero la línea del cierre anterior como ancla, para ver de dónde se mide.
4. Como trader, quiero etiquetas en el eje `PC`, `+25%`, `−50%`, `+1 ATR`, `−1 ATR`, para leer el valor y el nivel (menos con signo verdadero).
5. Como trader, quiero que el ATR sea el de 14 sesiones completas hasta el cierre anterior, para que no cambie durante el día.
6. Como trader, quiero que el hueco de apertura cuente en el rango verdadero, para que coincida con el ATR de otras plataformas.
7. Como trader, quiero que funcione en una sesión pasada (su cierre anterior y su ATR), para estudiar días anteriores.
8. Como trader, quiero que funcione en un índice (SPX, NDX, RUT), que no tiene volumen, porque solo hace falta precio.
9. Como trader, quiero el aviso `needs 15 sessions` con la fila desactivada cuando hay menos sesiones cargadas, para no ver un ATR inexacto.
10. Como trader, quiero que cambiar de intervalo no cambie los niveles (mismo ATR y cierre en 1 m que en 1 h), para fiarme de ellos.
11. Como trader, quiero que los niveles no estiren la escala de precios, para que un nivel lejano no me aplaste las velas.
12. Como trader, quiero un chip en la leyenda `ATR 3.20 · EM 3.92 (122% of ATR)` cuando el indicador está encendido y la foto tiene movimiento esperado, para comparar los dos de un vistazo.
13. Como trader, quiero que el resumen del botón diga `ATR` cuando está encendido y dibuja.
14. Como trader, quiero que cada gráfico guarde su interruptor y sus porcentajes, y que el grupo de sincronización Indicators los propague.
15. Como trader, quiero un color propio que se lea bien en los seis temas, claros incluidos.
16. Como trader, quiero que un layout guardado antes de este indicador siga cargando, con el indicador apagado y los cuatro porcentajes encendidos.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Barras diarias derivadas de las velas intradía cargadas | Pedir barras diarias a IB con caché propio | Sin cambios de backend ni peticiones; las 20 sesiones por defecto bastan |
| ATR(14) de Wilder al cierre anterior, sesión en curso fuera | ATR que incluye la sesión de hoy | Un número fijo todo el día; los niveles no se mueven |
| Rango verdadero con el hueco de apertura | Máximo menos mínimo | Es la definición estándar |
| Cuatro porcentajes fijos, cada uno activable | Lista libre configurable | Como el selector del opening range; sin texto que validar |
| Chip en la leyenda con la razón EM / ATR | Dibujar también el EM junto a los niveles | El EM ya tiene sus líneas; cuelgan de anclas distintas (spot y cierre anterior) |
| Solo la última sesión, como PDH/PDL | Una pareja por sesión visible | Mismo modelo; una sesión pasada se ve igual |

### Modelo (`indicators.ts`, puro)

- `dailyBars(candles)`: máximo, mínimo y cierre de cada sesión (fecha ET) de las velas, en orden; solo sesiones completas, o sea, todas menos la última (`lastSessionLength`).
- `atr(candles)` → número o `null`: rango verdadero de cada sesión completa salvo la primera (`max(H−L, |H−Cprev|, |L−Cprev|)`); el ATR es el suavizado de Wilder (`(prev × 13 + TR) / 14`) sembrado con la media simple de los primeros 14 rangos y seguido por el resto de sesiones. Necesita al menos 15 sesiones completas (14 rangos más la primera, que solo da cierre); con menos, `null`. Con más historia cargada el valor se acerca al de TradingView sin igualarlo exacto.
- `atrLevels(candles, percents)` → `{ close, atr, levels: [{percent, price}], status }`: `close` es el cierre de la sesión completa más reciente (el cierre anterior), `price` = `close ± atr × percent / 100`. `status` `ready` o `too-few-sessions`. Cada nivel y `PC` son un tramo desde la primera vela de la última sesión hasta su última vela (un tramo de un punto si son la misma).
- Entra en `INDICATORS` como `atr` (nombre `ATR levels`, título `ATR`), con `notice(interval)` solo para `needs 15 sessions`, que desactiva la fila. Aparece en `IndicatorLayers`, `perIndicator`, `indicatorLines`, `indicatorStatuses` y `indicatorSummary` (`ATR`).
- `atrLabel(percent, side)` → `+25%`, `−50%`, `+1 ATR`, `−1 ATR` (el 100 % se dice ATR); `PC` para el ancla.
- `atrVsExpectedMove(atr, expectedMove)` → `{ atr, em, ratio }` o `null` sin alguno, con el texto del chip.

### Configuración (`atrPercents`)

- `ChartConfig.atrPercents`: subconjunto de `25 | 50 | 75 | 100`, por defecto los cuatro, leído campo a campo (`atrPercentsOf`: cualquier valor no válido se descarta; todo inválido da los cuatro), en `SYNC_FIELDS.indicators`, como `orMinutes`.
- `GexChart` e `IndicatorsPrimitive` reciben los porcentajes con las capas (`setSettings`).

### Dibujo (`indicatorsPrimitive.ts`)

- `PC` línea continua de 1 px; niveles de porcentaje punteados `[6, 4]` y más tenues; los de ±1 ATR algo más fuertes. Todos en `--indicator-atr`, sobre la franja de barras también, sin `autoscaleInfo`.
- `priceAxisViews` para cada uno con el color de la línea tras texto `--bg`. Con todo encendido son 9 etiquetas: se acepta cierto amontonamiento y los botones lo reducen.

### Leyenda (`Legend.tsx`, `ChartView.tsx`)

- Chip `ATR 3.20 · EM 3.92 (122% of ATR)` solo con el indicador encendido y dibujable y con `expected_move` de la 1ª expiración en la foto mostrada (en vivo o pasada). `ChartView` junta el ATR que le dice `GexChart` con el EM del perfil.

### Menú (`IndicatorsMenu.tsx`)

- Fila `ATR levels` con `MenuSwitch`, una muestra, cuatro botones `25 50 75 100` (`aria-pressed`, como los de `5 15 30`), aviso en gris (`.menu-note`), junto a PDH/PDL y el opening range.

### Temas (`index.css`, `theme.ts`)

- `--indicator-atr` en Midnight (`:root`) y en cada `[data-theme]`, con tono propio en los claros; `theme.test.ts` comprueba que cada tema lo define.

### Compatibilidad

- `loadLayout` e `indicatorLayersOf` leen campo a campo: un layout sin `atr` ni `atrPercents` carga con el indicador apagado y los cuatro porcentajes.

## Decisiones de pruebas

- Una buena prueba comprueba el comportamiento externo (qué niveles, ATR y estado salen de unas velas), no cómo se recorren.
- **Seam: `indicators.ts`** en `indicators.test.ts` (vitest): `atr`, `atrLevels`, `atrLabel`, `atrVsExpectedMove`, `indicatorLines` / `indicatorStatuses` / `indicatorSummary`. Casos: ATR de una serie con valor conocido (a mano), con hueco de apertura; menos de 15 sesiones completas (`too-few-sessions`); justo 15; la sesión en curso no entra ni mueve los niveles (`withLiveCandle`); mismo ATR y cierre con velas de 5 min y de 1 h de las mismas sesiones; sesión pasada; índice sin volumen; solo los porcentajes elegidos; resumen `ATR` solo si está encendido y dibuja; chip sin EM o sin ATR.
- `layout.test.ts`: `atrPercentsOf` y un layout antiguo; el grupo Indicators sincroniza los porcentajes. `theme.test.ts`: el token existe en todos los temas.
- La primitiva, el menú y el chip se comprueban a mano con `/run`.

## Fuera de alcance

- Barras diarias pedidas a IB y ATR de otro periodo (21, 5…); porcentajes libres o por encima de ±1 ATR.
- Dibujar el movimiento esperado junto a los niveles; alertas al tocar un nivel.
- Cambios en el backend.

## Notas

- Al terminar, actualizar `CLAUDE.md` (`indicators.ts`, `indicatorsPrimitive.ts`, `layout.ts`, `theme.ts`, `Legend.tsx`) y `docs/SPEC.md` si lista los indicadores; `GLOSSARY.md` ya tiene los términos.
- Marcar el punto de `TODO.md` ("ATR visual") como hecho.

## Cambio (2026-12-14): el ATR y el PC salen de las barras diarias de IB

Contra el script "ATR Levels" (Saty) de TradingView, el ATR de QQQ salía 20.83 en lugar de 17.62. Había dos causas: el rango de cada sesión incluía el pre-market (spec 30) y el suavizado de Wilder arrancaba con solo las ~20 sesiones cargadas. Además, el PC era el cierre de la última vela de 5 min, no el cierre oficial (640.39 frente a 640.57). Ahora:

- `atr(daily, candles)` usa las barras diarias de IB (horario regular, ~1 año, las del `1d` del backend) anteriores a la fecha ET de la última sesión de `candles`, con Wilder sembrado con la media de los primeros 14 rangos y suavizado sobre todas las demás: es `ta.atr(14)` de TradingView sobre las diarias. El PC es el cierre de la última de esas barras. Ni el intervalo, ni el pre-market, ni la vela en vivo del gráfico lo cambian.
- `ChartView` pide el `1d` (como para las medias en modo `daily`) cuando los niveles ATR están encendidos o el companion está activo, y lo vuelve a pedir al cambiar el día ET. El companion toma el mismo ATR (`BriefingSource.daily`; en un gráfico `1d`, sus propias velas).
- El aviso pasa a `needs 15 daily candles`, sin desactivar la fila: también se muestra mientras cargan las diarias. `AtrStatus` pasa de `too-few-sessions` a `too-few-days`.

Esto sustituye las historias 5 y 9, la decisión "Barras diarias derivadas de las velas intradía cargadas" y, para el ATR, lo que dice la spec 30 de contar el pre-market en el rango.
