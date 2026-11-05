# 19 — EMA Cloud

Fecha: 2026-11-05 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**indicador**, **gráfico**, **capas**, **tema**). Sin ADR nueva: es un indicador más del [spec 12](../12-indicadores/spec.md), sin estado en el backend. Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)). Referencia: <https://www.tradingview.com/script/fI4jp9L6-EMA-Cloud/>.

## Problema

El trader ya puede dibujar la EMA 9 y la EMA 21 como dos líneas, pero para saber si el precio está en tendencia alcista o bajista tiene que comparar a ojo la vela con las dos líneas y acordarse de en qué lado estaba. Falta una lectura de un vistazo: una nube entre las dos medias que diga el estado.

## Solución

Un indicador nuevo, **EMA Cloud**, en el desplegable **indicators**: un relleno translúcido entre la EMA 9 y la EMA 21. Es verde mientras el estado es alcista y rojo mientras es bajista. El estado pasa a alcista cuando una vela cierra por encima de la EMA 9 y a bajista cuando cierra por debajo de la EMA 21. Entre las dos medias la nube conserva el color del último estado, así que no parpadea cuando el precio oscila entre ellas. Es independiente de las líneas EMA 9 y EMA 21: se puede ver la nube sin las líneas y las líneas sin la nube.

## Historias de usuario

1. Como trader, quiero activar un indicador EMA Cloud desde el desplegable **indicators**, para ver la tendencia a corto plazo de un vistazo.
2. Como trader, quiero que la nube se dibuje entre la EMA 9 y la EMA 21, para ver cuánto se separan las dos medias.
3. Como trader, quiero que la nube sea verde cuando una vela cierra por encima de la EMA 9, para reconocer el estado alcista.
4. Como trader, quiero que la nube sea roja cuando una vela cierra por debajo de la EMA 21, para reconocer el estado bajista.
5. Como trader, quiero que, mientras el cierre queda entre las dos medias, la nube conserve el color anterior, para que no parpadee con el ruido.
6. Como trader, quiero que no se pinte nada antes de que haya un primer estado definido, para que la nube no afirme algo que no sabe.
7. Como trader, quiero que la nube funcione sin tener encendidas las filas EMA 9 y EMA 21, para no llenar el gráfico de líneas que no quiero.
8. Como trader, quiero poder encender las líneas EMA 9 y EMA 21 encima de la nube, para ver exactamente dónde cruzan.
9. Como trader, quiero que la nube se dibuje bajo las líneas de los demás indicadores y bajo las burbujas, para que no tape nada.
10. Como trader, quiero que la nube cruce las sesiones como lo hacen las EMAs, para tener la tendencia continua en intervalos pequeños.
11. Como trader, quiero que la nube siga a cada vela en vivo, cambiando de color al instante cuando se cumple la regla, para usarla en directo.
12. Como trader, quiero que la nube no estire la escala de precios, para que una EMA lejana no me aplaste las velas.
13. Como trader, quiero que la nube no ponga etiqueta en el eje de precios, para que el eje no se llene.
14. Como trader, quiero que, con menos de 21 velas, la fila muestre `too few candles at 1h` (con el intervalo que corresponda) y quede desactivada, para entender por qué no hay nube.
15. Como trader, quiero ver en la fila de la nube una muestra rellena con sus colores, para distinguirla de las líneas.
16. Como trader, quiero que el resumen del botón **indicators** nombre `EMA Cloud` cuando está encendida y dibuja algo, para saber qué hay activo sin abrirlo.
17. Como trader, quiero que cada gráfico de la disposición guarde sus indicadores, nube incluida, y los recuerde al recargar, para no repetir la configuración.
18. Como trader, quiero que la nube se vea bien en los seis temas, incluidos los claros, para leerla igual con cualquiera.
19. Como trader, quiero que la nube se vea también en una sesión pasada y con otro intervalo, para estudiar días anteriores.
20. Como trader, quiero que una configuración guardada antes de este indicador siga cargando, con la nube apagada, para no perder mi disposición.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Estado por el cierre de la vela: alcista si cierra sobre la EMA 9, bajista si cierra bajo la EMA 21, y conserva el anterior entre las dos | Color por EMA 9 sobre o bajo EMA 21, o una zona gris entre las dos | Es la regla pedida; la histéresis evita el parpadeo y no deja zona sin color |
| Fila propia `EMA Cloud`, independiente de EMA 9 y EMA 21 | Casilla en la fila de la EMA 21, como `±1σ` del VWAP | La nube tiene sentido sola y no depende de que una línea esté encendida |
| La nube calcula sus EMAs por dentro | Exigir las filas EMA 9 y EMA 21 encendidas | Reutiliza `ema`, sin acoplar el estado de los interruptores |
| Relleno translúcido bajo las líneas, sin etiqueta en el eje ni `autoscaleInfo` | Líneas o etiquetas propias | Igual que la banda del VWAP: es contexto, no un nivel |
| Dos tokens por tema, `--indicator-ema-cloud-up` y `--indicator-ema-cloud-down`, derivados de `--positive` y `--negative` de cada tema a baja opacidad | Un solo color o colores fijos | Los temas claros necesitan su propio tono para leerse sobre blanco |

### Modelo (`indicators.ts`, puro)

- Una función `emaCloud(candles)` que devuelve los tramos de la nube. Cada tramo es una serie de puntos `{time, upper, lower}` de un solo estado (alcista o bajista), con el borde superior y el inferior de la nube en cada vela. Parte de `ema(candles, 9)` y `ema(candles, 21)`, que existen en tramos desde la vela 21.
- El estado de cada vela se calcula con su cierre y los valores de las dos EMAs en esa vela. Antes de la primera vela con estado definido no hay tramo. Un cambio de estado cierra el tramo y abre otro, de modo que los dos se tocan en la vela del cambio y no queda hueco entre ellos.
- Entra en `INDICATORS` como un indicador más, con su `name` (`EMA Cloud`), su `title`, sus colores arriba y abajo y su `notice(interval)` (`too few candles at 1h` con menos de 21 velas). Aparece en `IndicatorLayers`, `perIndicator`, `indicatorLines`, `indicatorStatuses` y `indicatorSummary`, y la lectura de `indicatorLayersOf` lo trata como cualquier otro: apagado si no hay valor válido.
- Como el `vwapBand`, no cuenta como línea con etiqueta en el eje.

### Dibujo (`indicatorsPrimitive.ts`)

- La primitiva dibuja primero los rellenos (el de la banda del VWAP y las nubes) y luego las líneas, todo en píxeles de medios en `timeToCoordinate` y `priceToCoordinate`, sobre la franja de barras también.
- Cada tramo se rellena entre su borde superior y el inferior con el color de su estado. No se dibuja nada entre dos tramos que no se tocan.
- Sin `priceAxisViews` ni `autoscaleInfo` propios para la nube.

### Menú (`IndicatorsMenu.tsx`)

- Una fila `EMA Cloud` con un `MenuSwitch` y una muestra rellena en los dos colores, con su aviso en gris y el interruptor desactivado si el aviso lo dice, como las otras.
- Colocada junto a las filas de las EMAs.

### Temas (`index.css`, `theme.ts`)

- Los dos tokens, en Midnight (`:root`) y en cada `[data-theme]`. Daylight, Sora y Pastel con opacidad y tono propios.
- `theme.test.ts` sigue verificando que cada tema define todos los tokens.

### Compatibilidad

- `loadLayout` y `indicatorLayersOf` leen campo a campo: un layout guardado sin `emaCloud` carga con la nube apagada.

## Decisiones de pruebas

- Una buena prueba comprueba el comportamiento externo (qué tramos y qué estado salen de unas velas dadas, qué estado de fila sale de unas velas y un intervalo), no el orden en que se calculan las EMAs por dentro.
- **Seam: `indicators.ts`**, el modelo puro, en `indicators.test.ts` (vitest). Un único seam: `emaCloud`, y `indicatorLines` / `indicatorStatuses` / `indicatorSummary` para el aviso, el resumen y el estado de la fila. Casos:
  - sin estado antes de la vela 21 y menos de 21 velas: sin tramo y con aviso;
  - cierre sobre la EMA 9 da verde y cierre bajo la EMA 21 da rojo;
  - cierre entre las dos conserva el estado anterior, y si no hay anterior, nada;
  - el cambio de estado parte el tramo en dos que se tocan;
  - cruza sesiones;
  - la vela en vivo (`withLiveCandle`) cambia el último estado;
  - el resumen incluye `EMA Cloud` solo si está encendida y dibuja;
  - `indicatorLayersOf` lee un valor ausente como apagado.
- `theme.test.ts` comprueba que los dos tokens existen en todos los temas (ya cubre que cada tema define todo).
- Antecedentes: las pruebas de `ema`, `vwapBands` y `previousDayLevels` en `indicators.test.ts`.
- La primitiva y el menú quedan sin prueba propia, como la de los otros indicadores: se comprueban a mano con `/run`.

## Fuera de alcance

- Parámetros configurables (periodos de las EMAs, opacidad, colores).
- Otras nubes (por ejemplo, entre la EMA 21 y la SMA 50) y alertas de cruce.
- Marcas o flechas en el cruce.
- Cambios en el backend: el indicador se calcula en el navegador sobre las velas que ya hay.
- Nube sobre intervalos de varios días: no existen en la app.

## Notas

- Al terminar, actualizar `CLAUDE.md` (secciones de `indicators.ts`, `indicatorsPrimitive.ts` y `theme.ts`), `GLOSSARY.md` si se nombra **EMA Cloud** como término, y `docs/SPEC.md` si lista los indicadores.
- La regla está dada en palabras, no sacada del código de TradingView; si la referencia difiere en un caso límite, gana lo acordado aquí.
