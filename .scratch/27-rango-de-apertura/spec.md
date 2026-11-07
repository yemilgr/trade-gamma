# 27 — Rango de apertura (Opening Range)

Fecha: 2026-11-07 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**rango de apertura**, **indicador**, **gráfico**, **capas**, **tema**). Sin ADR: es un indicador más del [spec 12](../12-indicadores/spec.md), sin estado en el backend y fácil de revertir. Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)). Origen: `TODO.md`, prioridad alta.

## Problema

El máximo y el mínimo de los primeros minutos de la sesión son de los niveles más operados en intradía (ruptura o rechazo del rango), y la app no los muestra. El trader los marca a mano con líneas horizontales cada mañana.

## Solución

Un indicador nuevo, **Opening range**, en el desplegable **indicators**: dos niveles, ORH (máximo) y ORL (mínimo) de los primeros N minutos de la última sesión, con N elegible entre 5, 15 y 30 (por defecto 15). Empiezan en la primera vela posterior a la ventana y llegan hasta la última vela. Mientras la ventana se forma no se dibuja nada. Se calcula en el navegador sobre las velas del intervalo mostrado; **no hay cambios en el backend**.

El premarket (máximo y mínimo) queda fuera: las velas se piden con `useRTH=True` y el caché solo guarda horario regular, así que necesita su propio ticket (cambio de backend y de caché).

## Historias de usuario

1. Como trader, quiero activar **Opening range** desde el desplegable **indicators**, para ver el máximo y el mínimo de apertura sin dibujarlos.
2. Como trader, quiero elegir la duración (5, 15 o 30 min) en la misma fila, para usar la ventana que opero.
3. Como trader, quiero que el rango sea el de las 9:30 ET a 9:30 + N, para que coincida con lo que ve cualquier otra plataforma.
4. Como trader, quiero que no se dibuje nada mientras la ventana se forma, para que las líneas no se muevan.
5. Como trader, quiero ver `forming until 09:45` en la fila mientras tanto, para saber por qué no hay líneas.
6. Como trader, quiero que las líneas empiecen en la primera vela posterior a la ventana y lleguen a la última, para verlas como niveles proyectados.
7. Como trader, quiero etiquetas en el eje (`ORH 15`, `ORL 15`) en el color de la línea, para leer el valor y la duración.
8. Como trader, quiero que con un intervalo que no divide la ventana (15 min con velas de 10 min, 30 min con velas de 1 h) la fila quede desactivada con `range doesn't fit 1h candles`, para no ver un nivel inexacto.
9. Como trader, quiero `no opening candles` (sin desactivar la fila) cuando la sesión no tiene velas desde las 9:30, para no pensar que está roto.
10. Como trader, quiero que funcione en una sesión pasada, para estudiar cómo se comportó el rango en días anteriores.
11. Como trader, quiero que funcione en un índice (SPX), que no tiene volumen, porque solo hace falta precio.
12. Como trader, quiero que los niveles sigan a la vela en vivo, de modo que el rango quede fijo al completarse la ventana y no cambie después.
13. Como trader, quiero que el resumen del botón **indicators** diga `OR 15` cuando está encendido y dibuja, para saber qué hay activo.
14. Como trader, quiero que cada gráfico guarde su duración y su interruptor, y que el grupo de sincronización Indicators los propague, para no repetir la configuración.
15. Como trader, quiero que los niveles no estiren la escala de precios, para que un rango lejano no me aplaste las velas.
16. Como trader, quiero un color propio (distinto de PDH/PDL) que se lea bien en los seis temas, incluidos los claros.
17. Como trader, quiero que un layout guardado antes de este indicador siga cargando, con el indicador apagado y la duración en 15.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Una fila con selector 5 / 15 / 30 | Una fila por duración (6 interruptores) | Más limpio; casi nadie usa dos duraciones a la vez |
| Solo horario regular desde las 9:30 ET | Incluir premarket | El caché no lo tiene; ticket aparte |
| Exacto o nada: la ventana debe ser múltiplo del intervalo | Pedir velas de 1 min a IB | Sin datos extra; 1, 3, 5 y 15 min cubren el uso habitual |
| Solo la última sesión (como PDH/PDL) | Una pareja de líneas por sesión visible | Mismo modelo; una sesión pasada se ve igual |
| Nada hasta que la ventana termina | Líneas que crecen mientras se forma | Un nivel que se mueve no sirve de referencia |
| Solo ORH y ORL, un color | Punto medio, relleno, extensiones ±50 / ±100 %, verde y rojo | Primera versión mínima; lo demás, seguimiento |

### Modelo (`indicators.ts`, puro)

- `openingRange(candles, minutes, interval)` → `{ high: Segment[], low: Segment[], status }`, `status` uno de `ready`, `forming` (con la hora a la que termina), `no-candles` o `not-divisible`.
- Las velas de la ventana son las de la última sesión (`lastSessionLength`) con `minuteET` en `[570, 570 + minutes)`. `not-divisible` si `minutes` no es múltiplo de `intervalSeconds(interval) / 60`.
- La ventana está completa cuando existe una vela de la última sesión que empieza en o después de 9:30 + N. Hasta entonces `forming`; así una vela en curso nunca mueve las líneas. Sin velas desde las 9:30, `no-candles`.
- Los tramos van desde esa primera vela posterior hasta la última vela (un tramo de un punto si son la misma, como PDH/PDL).
- Entra en `INDICATORS` como un indicador (`openingRange`, `ORH` / `ORL` con la duración en el título de eje), con `lower` para la mínima, como `emaCloud` y `vwapBand`. Su `notice(interval)` cubre los dos avisos; solo `not-divisible` desactiva la fila. Aparece en `IndicatorLayers`, `perIndicator`, `indicatorLines`, `indicatorStatuses` y `indicatorSummary` (`OR 15`).

### Configuración (`orMinutes`)

- `ChartConfig.orMinutes` (`5 | 15 | 30`, por defecto 15) en `layout.ts`, leído campo a campo (`orMinutesOf`, cualquier otro valor da 15), como `rvolMode`, y dentro de `SYNC_FIELDS.indicators`.
- `GexChart` y `IndicatorsPrimitive` reciben la duración con las capas.

### Dibujo (`indicatorsPrimitive.ts`)

- Dos líneas punteadas `[6, 4]` de 1 px en `--indicator-or`, sobre la franja de barras también, sin `autoscaleInfo`.
- `priceAxisViews` para las dos (`ORH 15`, `ORL 15`) con el color de la línea tras texto `--bg`.

### Menú (`IndicatorsMenu.tsx`)

- Fila `Opening range` con `MenuSwitch`, una muestra punteada y tres botones `5 15 30` en la fila (`aria-pressed`, como los de RVOL), avisos en gris (`.menu-note`), junto a PDH/PDL.

### Temas (`index.css`, `theme.ts`)

- `--indicator-or` en Midnight (`:root`) y en cada `[data-theme]`, con tono propio en los claros; `theme.test.ts` comprueba que cada tema lo define.

### Compatibilidad

- `loadLayout` e `indicatorLayersOf` leen campo a campo: un layout sin `openingRange` ni `orMinutes` carga con el indicador apagado y 15.

## Decisiones de pruebas

- Una buena prueba comprueba el comportamiento externo (qué niveles y qué estado salen de unas velas, un intervalo y una duración), no cómo se recorren las velas.
- **Seam: `indicators.ts`** en `indicators.test.ts` (vitest): `openingRange`, `indicatorLines` / `indicatorStatuses` / `indicatorSummary`. Casos: ventana completa a 5 min con N = 15; ventana en formación; intervalo que no divide (10 min con 15; 1 h con 30); sesión sin velas a las 9:30; un solo punto en la última sesión; el rango no cambia al llegar velas posteriores (`withLiveCandle`); sesión pasada; índice sin volumen; resumen `OR 15` solo si está encendido y dibuja.
- `layout.test.ts`: `orMinutesOf` y un layout antiguo; el grupo Indicators sincroniza la duración. `theme.test.ts`: el token existe en todos los temas.
- La primitiva y el menú se comprueban a mano con `/run`, como los otros indicadores.

## Fuera de alcance

- Máximo y mínimo del premarket (ticket aparte: `useRTH=False` y caché propio).
- Punto medio, relleno, extensiones del rango como objetivos y alertas de ruptura (seguimiento en `TODO.md`).
- Duraciones libres, ni velas de 1 min pedidas solo para esto.
- Cambios en el backend.

## Notas

- Al terminar, actualizar `CLAUDE.md` (`indicators.ts`, `indicatorsPrimitive.ts`, `layout.ts`, `theme.ts`) y `docs/SPEC.md` si lista los indicadores; `GLOSSARY.md` ya tiene el término.
