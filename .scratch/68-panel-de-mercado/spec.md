# 68. Panel de mercado: el MIS fuera de los gráficos

Fecha: 2026-12-16 · Estado: implementado

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**Market Internals Score**, **internos del mercado**, **sesión**, **intervalo**, **indicador**). Antecedente: [`65-puntuacion-de-internos`](../65-puntuacion-de-internos/spec.md), que construyó el MIS como un panel de cada gráfico. La UI está en inglés (ADR 0001).

## Problema

El MIS es del mercado, no del ticker, pero vive en cada gráfico: con él encendido en cuatro gráficos se ve cuatro veces el mismo histograma y la misma lectura, cada copia quita un 30 % de la altura de las velas, y hay que encenderlo gráfico a gráfico. Se confunde con RVOL y CVD, que sí son del gráfico.

## Solución

Un **panel de mercado**, uno solo en la página, debajo de la rejilla de gráficos, con el MIS de la sesión. Se enciende desde la barra superior y deja de ser un indicador del gráfico: desaparece su panel bajo las velas, su lectura en la cabecera y su grupo del menú Indicators.

```
┌ top bar ──────────────────────────────── [MIS] ┬──────────┐
│ ┌ SPY ──────────┐ ┌ QQQ ──────────┐            │          │
│ │ velas         │ │ velas         │            │ watchlist│
│ └───────────────┘ └───────────────┘            │          │
│ ▾ MIS NYSE  BULL +63  TICK +72 · ADD +55 …   × │          │
│ ▁▂▄▆█▆▄▂▁▁▂▄   (9:30 ───────────────── 16:00) │          │
├ replay bar / account drawer ───────────────────┤          │
└────────────────────────────────────────────────┴──────────┘
```

## Comportamiento

### Encender, plegar, apagar

- Un botón **MIS** en la barra superior, apagado la primera vez, enciende y apaga el panel. Su tooltip es el que hoy tiene el interruptor del menú.
- Encendido, el panel está **abierto** (cabecera y gráfico) o **plegado** (solo la cabecera, con la lectura al día). Se pliega y despliega con `▾` / `▸` en la cabecera; `×` lo apaga.
- Ocupa el ancho de la columna de los gráficos, encima de la barra de replay y del cajón de la cuenta; la watchlist, el compañero y los logs no cambian.
- Abierto, la altura del gráfico se arrastra por su borde superior: 150 px al principio, entre 90 px y un tercio de la ventana.
- Maximizar un gráfico u ocultar los overlays no lo afecta: no es un overlay de las velas.

### Cabecera

- La lectura de hoy: `MIS NYSE  BULL +63  TICK +72 · ADD +55 · VOLD +61  TRIN 0.78`, con sus colores, estados, `n/a` y la nota `ADD/VOLD since 10:42`.
- El selector de mercado (`NYSE`, `NASDAQ`, `Both`) y el interruptor de las líneas de componentes, que salen del menú Indicators.

### Gráfico

- Lo mismo que se dibuja hoy: histograma en cuatro tonos y gris en el calentamiento, señal, líneas en 0, ±20 y ±60, componentes si se piden, el score en el eje y los avisos en el centro.
- **Un punto por minuto**, sea cual sea el intervalo de los gráficos.
- **Eje de tiempo propio, la sesión entera siempre a la vista**: de su apertura a su cierre (media sesión incluida), los minutos que faltan en blanco. Sin zoom ni scroll. Horas en ET, 24 horas.

### Cruz

- El puntero sobre el panel pone en cada gráfico la línea vertical en la vela de ese instante, sin precio.
- El puntero sobre un gráfico pone en el panel la línea vertical en ese minuto. Un instante fuera de la sesión mostrada no pone nada.

### Qué sesión muestra

- En vista en vivo, la sesión en curso o la última.
- Si el **gráfico activo** muestra una sesión pasada, esa, y la cabecera dice su fecha.
- En replay, la del replay hasta su reloj.
- El ticker, el intervalo (`1d` incluido) o que el gráfico activo sea de un contrato de opción no cambian nada: el MIS es del mercado. Un gráfico vacío cuenta como en vivo.

## Historias de usuario

1. Como trader, quiero un solo MIS en la página, para no ver lo mismo en cada gráfico.
2. Como trader, quiero encenderlo con un botón de la barra superior, para no hacerlo gráfico a gráfico.
3. Como trader, quiero que encenderlo no quite altura a cada gráfico, sino una franja común.
4. Como trader, quiero plegarlo y seguir leyendo `BULL +63`, para ganar espacio sin perder el dato.
5. Como trader, quiero arrastrar su altura, para darle más sitio cuando lo estudio.
6. Como trader, quiero ver siempre la sesión entera, para saber si la participación mejora o empeora en el día.
7. Como trader, quiero que la cruz lo una con los gráficos, para saber qué participación había en la vela que señalo.
8. Como trader que estudia un día anterior, quiero que el panel siga la sesión del gráfico activo o el reloj del replay.
9. Como trader, quiero que la app recuerde si está encendido, plegado, su altura, el mercado y las líneas.
10. Como trader que ya tenía el MIS encendido en un gráfico, quiero que el panel aparezca encendido al actualizar.
11. Como trader, quiero que apagado no cueste nada y encendido no haga más lentos los gráficos.

## Decisiones de implementación

El backend no cambia: ni `internals.py`, ni `GET /api/internals`, ni los mensajes del `/ws`, ni la grabación. El modelo del score (`internals.ts`) tampoco.

- **Gráfico**: `chart/misPane.ts` pasa de un subpanel de un `IChartApi` ajeno a un módulo con su propio gráfico de Lightweight Charts (por ejemplo `chart/misChart.ts`), que pone la rejilla de minutos de la sesión en el eje y reutiliza las series, los niveles, el aviso, `drawOn` (con los minutos como velas, a `1m`) y los colores de cada tema.
- **Componente**: `components/MarketPanel.tsx`, con `MisReadout` en su cabecera. Se suscribe a su `InternalsSource` igual que hoy lo hace un gráfico: un mensaje `internals` no vuelve a pintar la página.
- **`App.tsx` / `useInternals`**: lo que se pide sale del panel y no de los gráficos. Encendido y en vivo, la sesión en curso; si el gráfico activo está en una pasada, esa; en replay, la del replay. Plegado pide lo mismo que abierto.
- **Cruz**: el panel es un oyente más de `CrosshairSync`, con un índice que no es de ningún gráfico; publica `{ time, symbol: '', price: null }`.
- **Lo que se quita**: `ChartConfig.mis` (y de su grupo de sync), el panel MIS de `GexChart`, la lectura en `Legend`, `misShown` / `misPast` de `ChartReport`, el grupo **Internals** de `IndicatorsMenu` y `misMenu`.
- **Estado guardado** (`prefs.ts`, ADR 0013): la clave `internals` suma `shown`, `open` (abierto o plegado) y `height` a `market` y `components`; no hay clave nueva. Sin `shown` guardado, es `true` si algún gráfico del layout guardado tenía `mis: true`.
- **Rendimiento**: como en la spec 65. Apagado no hay componente, gráfico, petición ni `watch_internals`; un tick de precio no hace nada en el panel.
- **Documentación**: `docs/ARCHITECTURE.md`, la entrada MIS de `GLOSSARY.md` (ya no es «un panel bajo las velas», y se define **panel de mercado**), el `npm test` de `CLAUDE.md` y una nota en la spec 65 que apunte aquí.

## Pruebas

- **vitest**, sobre el modelo puro: la carga del estado guardado (valores no válidos, la herencia de `ChartConfig.mis`); la altura acotada; qué sesión toca según el gráfico activo y el replay; la rejilla de minutos de una sesión entera y de media.
- Las pruebas de `layout.ts` y `mis.ts` que hablan del MIS por gráfico se quitan o cambian.
- **A mano**, en la app: encender, plegar, arrastrar, apagar y recargar; la cruz en los dos sentidos; una sesión pasada y el replay; cambiar de tema; con cuatro gráficos, que las velas recuperen su altura.

## Fuera de alcance

- Otros indicadores de mercado en el panel (VIX, los carriles sueltos de TICK o ADD): el nombre les deja sitio, pero solo lleva el MIS.
- Zoom o scroll del panel, y ver varias sesiones seguidas.
- El panel en otro sitio (arriba o a un lado).
- Alertas del MIS y pasarlo al compañero, como en la spec 65.

## Qué cambia de la spec 65

Sustituye el «panel bajo las velas», la lectura en la cabecera del gráfico, el interruptor por gráfico y el punto por vela (historias 1, 2, 3, 7, 10, 14 y 15). El score, los datos, la grabación y los avisos siguen igual.
