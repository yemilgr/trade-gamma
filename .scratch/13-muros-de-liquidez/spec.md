# 13 — Muros de liquidez

Fecha: 2026-10-29 · Status: ready-for-agent

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**libro**, **muestra**, **mapa de liquidez**, **muro**, **muro vivo**). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza al terminar (§8.1, §8.2). Sigue a la spec [09 — Mapa de liquidez y burbujas](../09-mapa-de-liquidez/spec.md).

## Problema

El mapa de liquidez pinta cada muestra del libro como celdas de 2 px, así que lo que se ve es una nube de puntos amarillos y blancos, sin forma de muro. Los niveles grandes casi nunca se mantienen. En el libro de SPY del 2026-10-29, de los ~3.000 tramos por encima del percentil 98, la mediana duró una sola muestra (2 s) y solo 5 llegaron a 30 s seguidos. Un punto que aparece y desaparece no dice nada. Lo que sirve es un precio con mucho tamaño **que se queda**, y hoy ese precio se pierde entre los puntos. Los niveles azules y cian tampoco interesan: el trader mira los amarillos y los blancos.

## Solución

Un modo nuevo del mapa, **muros**, que pasa a ser el de por defecto. En lugar de cada muestra, dibuja solo los **muros**: precios del libro con tamaño amarillo o blanco (al menos el 60 % del percentil 98 de la sesión) que se mantienen al menos un minuto, aunque falten en alguna muestra suelta (huecos de hasta 20 s). Cada muro es una barra horizontal continua de 4 px, en su precio, desde que aparece hasta que se va, con el color de la misma rampa por su intensidad media. Los puntos sueltos no se dibujan. Un muro que sigue en el libro (**vivo**) lleva su tamaño a la derecha (`1.2k`). En el desplegable **liquidez**, el mapa se elige como **muros** o **puntos** (el mapa de hoy, intacto), y en modo muros se elige desde qué intensidad y desde qué duración.

## Historias de usuario

1. Como trader, quiero ver en el mapa solo los precios donde espera mucho tamaño durante un rato, como barras continuas, para leer los muros de un vistazo sin una nube de puntos.
2. Como trader, quiero que los puntos sueltos, el tamaño que aparece y se va en segundos, no se dibujen en modo muros, porque no me dicen nada.
3. Como trader, quiero que un muro sea una barra desde que aparece hasta que se va, para ver cuánto aguantó y si se retiró antes de que llegara el precio o se consumió cuando llegó.
4. Como trader, quiero que un muro no se corte porque falte en una muestra suelta, para que un mismo muro no salga como varios trozos.
5. Como trader, quiero que el color del muro siga la rampa del mapa (amarillo, blanco) según su tamaño, para distinguir los muros grandes de los enormes.
6. Como trader, quiero que un muro no cambie ni aparezca o desaparezca al hacer zoom o desplazar el gráfico, para que un muro sea siempre el mismo.
7. Como trader, quiero ver el tamaño de los muros que siguen en el libro, a la derecha de su barra, para saber cuánto hay que comerse para pasar.
8. Como trader, quiero elegir en el desplegable **liquidez** entre **muros** y **puntos**, para volver al mapa de antes cuando quiera.
9. Como trader, quiero elegir desde qué intensidad (40 %, 60 %, 80 %) y desde qué duración (15 s, 30 s, 1 min, 2 min, 5 min) es un muro, para ajustarlo a un ticker con más o menos libro.
10. Como trader, quiero que el botón del desplegable diga `muros` o `mapa` según el modo, para saberlo sin abrirlo.
11. Como trader, quiero que el modo y los dos ajustes se recuerden en el navegador, y que al principio el modo sea muros, a partir del 60 % y de un minuto, para no ajustarlo cada vez.
12. Como trader, quiero que en directo los muros crezcan con cada muestra y aparezcan los nuevos, para ver el libro de ahora.
13. Como trader, quiero los muros también en una sesión pasada y con un perfil pasado, con el libro grabado, para estudiar cómo reaccionó el precio a ellos.
14. Como trader, quiero que ⌥L siga encendiendo y apagando el mapa, en el modo que tenga.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Muros por precio, de las muestras (datos) | De las celdas de píxeles del mapa de puntos | Las celdas cambian con el zoom: dos precios caen en la misma fila de 2 px, o uno pasa a la de al lado. Por precio, un muro es el mismo con cualquier zoom |
| Escala: el percentil 98 de los tamaños de toda la sesión | El de lo que hay en pantalla, como el mapa de puntos | Con la de pantalla, un muro aparece y desaparece al desplazar el gráfico. La de la sesión es estable, y los muros se calculan una vez por cambio de muestras y no en cada dibujo |
| Huecos de hasta 20 s dentro de un muro | Exigir muestras seguidas | IB no manda el nivel en todas las muestras: sin huecos, casi ningún muro pasa de 30 s (5 en SPY el 2026-10-29) |
| Duración mínima por defecto de 1 min | 30 s | Con el 60 % y huecos de 20 s, en SPY el 2026-10-28 hubo 486 muros de ≥ 30 s y 131 de ≥ 1 min. Con 30 s se llenaba otra vez de rayas |
| Bids y asks sumados por precio, como el mapa de puntos | Un color por lado | El lado se lee por la posición respecto al precio; dos rampas es otra issue (ver Fuera de alcance) |
| Modo muros por defecto | Puntos por defecto | Es lo que se pidió: los puntos sueltos no le sirven al trader |
| Los puntos se esconden del todo en modo muros | Atenuados detrás | Pedido (2026-10-29) |
| El tamaño, solo en los muros vivos | En todos | En los que se fueron, la barra ya dice cuándo; el tamaño a la derecha de cada uno llenaría el gráfico de números |

### Muros (módulo puro, `liquidity.ts`)

- `walls(samples, { floor, minSeconds })` → `Wall[]`. Cada `Wall` tiene `price`, `start` y `end` (segundos Unix), `intensity` (0 a 1), `size` (acciones) y `alive`.
- El tamaño de un precio en una muestra es la suma de los niveles con ese precio, de bids y de asks (varias bolsas dan varias filas con el mismo precio).
- La escala es el percentil 98 (interpolado, como en `heatmap`) de los tamaños de todos los precios de todas las muestras dadas.
- Un precio está **caliente** en una muestra si su tamaño es ≥ `floor` × escala. Las muestras calientes de un mismo precio forman un muro mientras entre una y la siguiente no pasen más de `MAX_GAP_SECONDS` (20 s). Si pasan más, empieza otro.
- Un muro se queda si de su primera muestra caliente a la última hay al menos `minSeconds`. Los demás se descartan.
- `start` es su primera muestra caliente y `end` su última más `sampleSeconds(samples)`, para que la barra cubra la última muestra.
- `intensity` es la media de sus tamaños en las muestras calientes entre la escala, con tope en 1. `size` es su tamaño en la última muestra caliente.
- `alive` es que su última muestra caliente esté a no más de `MAX_GAP_SECONDS` de la última muestra de todas.
- Se devuelven de menor a mayor intensidad, para que se dibujen con los más brillantes encima.
- Sin muestras, ningún muro. Con una escala de 0, ninguno.
- `wallSize(size)`: el tamaño de la etiqueta, `850`, `1.2k`, `12k`, `1.2M`.

### Estado guardado (`layers.ts`)

- Tres campos nuevos en `Layers`:
  - `mapMode`: `'walls'` o `'points'`; al principio, `'walls'`;
  - `wallFloor`: uno de `WALL_FLOORS` (0,4, 0,6, 0,8); al principio, 0,6;
  - `wallSeconds`: uno de `WALL_SECONDS` (15, 30, 60, 120, 300); al principio, 60.
- Lo que no se pueda leer o no sea válido toma el valor del principio, como el resto de `loadLayers`. Quien ya tenía capas guardadas pasa a ver muros.
- `mapFloor` se queda y sigue siendo el del modo puntos.

### Frontend

- **Desplegable liquidez** (`LiquidityMenu.tsx`):
  - una fila nueva, **mapa como**, con un `select` de **muros** y **puntos**, deshabilitado con el mapa apagado;
  - en modo muros, las filas **muros desde** (40 %, 60 %, 80 %) y **muros de** (15 s, 30 s, 1 min, 2 min, 5 min); en modo puntos, la de **mapa desde** de hoy. Solo se muestran las del modo elegido;
  - el resumen del botón dice `muros` en lugar de `mapa` en modo muros: `muros · burbujas`.
- **Mapa** (`heatmapPrimitive.ts`):
  - `setMode(mode)`, y `setWallOptions({ floor, minSeconds })`. Los muros se calculan con `walls` al cambiar las muestras o las opciones, no en cada dibujo;
  - en modo puntos dibuja `heatmap`, como hoy;
  - en modo muros, cada muro es un rectángulo de `WALL_HEIGHT` (4 px) de alto centrado en `priceToCoordinate(price)`, de `timeX(start)` a `timeX(end)`, al menos de 2 px de ancho, con `heatColor(intensity)`. Recortado a la zona de las velas, como el mapa de puntos. Un muro sin x o y en el gráfico no se dibuja;
  - cada muro vivo lleva a la derecha de su barra su tamaño (`wallSize`), en texto pequeño `--text-muted` sobre un fondo `--bg`, en una vista propia (`normal`) por encima de las velas: un muro vivo acaba en la vela en curso, y debajo de ella no se leía. Si no cabe antes de la franja de las barras, va pegado a su borde, dentro de la zona de las velas. De dos etiquetas que se solaparían (muros vivos a un centavo), solo la del muro más grande.
- **`GexChart`** le pasa el modo y las opciones de las capas, como hoy `mapFloor`. **`App`** no cambia: las capas ya se guardan y se pasan enteras.
- El orden de los primitives no cambia: los muros se dibujan donde el mapa, bajo el volumen, las velas y las burbujas. El tamaño de los muros vivos va en una segunda vista del mismo primitive, `normal`: sobre las velas, bajo los indicadores, las burbujas y el crosshair.

## Decisiones de pruebas

- Una buena prueba mira solo el comportamiento externo, la salida de las funciones puras. Nada de espiar el canvas ni de probar la forma de los componentes.
- **`liquidity.test.ts`**, `walls` (vitest):
  - un precio caliente en muestras seguidas durante al menos `minSeconds` es un muro, con su `start`, `end` (la última más una muestra) e `intensity`;
  - uno más corto que `minSeconds` no;
  - un hueco de hasta 20 s no lo corta, y uno mayor lo parte en dos;
  - un tamaño por debajo de `floor` × escala no está caliente, y la escala es el percentil 98 de todos los tamaños;
  - las filas de bids y asks con el mismo precio se suman;
  - `alive` con la última muestra caliente cerca de la última de todas, y no si se fue antes;
  - `size` es el de la última muestra caliente;
  - en orden de intensidad;
  - sin muestras, ninguno.
- `wallSize`: `850`, `1.2k`, `12k`, `1.2M`.
- **`layers.test.ts`**: nada guardado da `walls`, 0,6 y 60; uno guardado vuelve tal cual; un valor fuera de las opciones toma el del principio.
- El resto (el dibujo, la etiqueta, el panel) se comprueba a mano en la app.

## Fuera de alcance

- Bids y asks en dos rampas de color, o un muro de compra y uno de venta.
- Un tooltip al pasar sobre un muro (precio, desde y hasta, duración, tamaño medio y máximo).
- Unir muros de precios vecinos (un muro que se mueve un centavo sale como dos).
- Un atajo de teclado para cambiar entre muros y puntos.
- Calcular los muros en el backend o grabarlos.
- Un aviso de libro parcial, cuando IB da profundidad solo de algunas bolsas (aviso 2152).

## Notas

- **Libro parcial hoy**: la cuenta del usuario solo tiene profundidad de IEX hasta que contrate NASDAQ TotalView y NYSE ArcaBook, a partir del 2026-11-01 (aviso 2152 de IB: "Depth: IEX; Top: BYX, PEARL, AMEX, MEMX, EDGEA, …; Need additional market data permissions - Depth: NASDAQ; BATS; ARCA; BEX; NYSE"). Con IEX hay pocos muros y cortos; con el libro completo deberían durar más y los valores por defecto pueden necesitar ajuste.
- **Cuántos muros** (huecos de 20 s, escala p98 de la sesión, tamaño por precio sumado):

  | Sesión | Desde | ≥ 30 s | ≥ 1 min | ≥ 2 min | ≥ 5 min |
  | --- | --- | --- | --- | --- | --- |
  | SPY 2026-10-28 | 60 % | 486 | 131 | 17 | 1 |
  | SPY 2026-10-29 | 60 % | 421 | 83 | 10 | 0 |
  | QQQ 2026-10-28 | 60 % | 253 | 104 | 25 | 9 |

- **Coste**: una sesión de SPY son ~11.700 muestras con ~50 niveles, ~600.000 tamaños. En directo se recalcula con cada muestra (cada 2 s), incluido ordenar para el percentil: unas decenas de ms. Si se nota, la escala puede ir con un histograma, o los muros calcularse solo con las muestras nuevas.
- Al terminar: actualizar `docs/SPEC.md` (§8.1: **mapa como**, **muros desde**, **muros de** y el resumen; §8.2: los muros) y el `CLAUDE.md` (`liquidity.ts`, `heatmapPrimitive.ts`, `layers.ts` y la lista de `npm test`).
