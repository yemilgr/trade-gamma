# 75 · Entrar desde un dibujo

Status: ready-for-agent

Enviar una Apertura desde una posición dibujada (larga o corta), con el subyacente o con opciones, que espera en IB a que el precio toque la entrada del dibujo.

- Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Posición**, **Entrada en espera**, **Apertura**, **Tenencia**, **Stop del subyacente**, **Riesgo**, **Presupuesto**).
- ADR nuevo: [0036](../../docs/adr/0036-an-open-can-wait-at-a-drawn-entry.md). Otros: [0006](../../docs/adr/0006-trading-from-the-app.md), [0026](../../docs/adr/0026-shares-trade-outside-regular-hours.md), [0027](../../docs/adr/0027-an-open-of-shares-can-be-sent-from-the-chart.md), [0028](../../docs/adr/0028-an-options-stop-can-watch-the-underlying.md), [0032](../../docs/adr/0032-index-futures-are-traded-in-the-front-month.md) y [0035](../../docs/adr/0035-a-shortcut-transmits-what-is-previewed.md).
- Todo el texto de la UI, en inglés (ADR 0001).

## Problema

El usuario planea la operación con un dibujo que ya tiene entrada, stop y objetivo, pero para entrar tiene que esperar delante del gráfico y repetir los precios en otra parte. Toda Apertura entra al precio vivo.

## Solución

Decisiones acordadas con el usuario (2026-12-27).

### Botones

En la barra del dibujo seleccionado (`DrawingStyleBar`), antes de Duplicate:

| Gráfico | Subyacente | Opciones |
|---|---|---|
| Acción o ETF | `Enter with shares` | `Enter with calls` (largo) / `Enter with puts` (corto) |
| Futuro de índice | `Enter with futures` | no sale |
| Índice (SPX…) | no sale | calls / puts |

- Solo en el gráfico de un ticker en vivo. No salen en un replay, una sesión o un perfil pasados, un gráfico de contrato ni un futuro que no se opera.
- Un dibujo bloqueado también permite entrar.
- Con una entrada del dibujo en espera, los dos se desactivan y dicen por qué. El dibujo la señala con `waiting`.

### Vista previa

- Es la Apertura pendiente del spec 67: la misma barra, `Transmit` (PAPER un clic, LIVE dos), Shift+T y Shift+C. Sigue habiendo una sola cosa pendiente a la vez.
- Sus precios son los del dibujo. Si se arrastra el dibujo, la vista previa lo sigue; si se borra, se descarta.
- La cantidad es la automática y se puede escribir otra. Muestra la pérdida en el stop y, en opciones, el contrato y los valores estimados con `≈`.
- Avisa de que, con la app cerrada, la entrada no se cancela aunque el plan se invalide.
- Con la selección de contrato manual en Ajustes, el botón de opciones abre el diálogo de Apertura con los precios del dibujo.

### Órdenes

| | Acciones y futuros | Opciones |
|---|---|---|
| Entrada | `LMT` si el precio tiene que retroceder hasta ella, `STP` si tiene que romperla | `MKT` de compra con condición de precio del subyacente |
| Stop | `STP` en el stop del dibujo | Stop del subyacente en el stop del dibujo |
| Objetivo | `LMT` en el objetivo del dibujo | segunda condición, con «o», en la orden del stop (IB lo admite, probado en PAPER el 2026-12-28) |
| Caducidad | entrada `DAY`, protección `GTC` | igual |

- El lado de la entrada: para un largo, `LMT` con el precio en la entrada o por encima y `STP` por debajo; para un corto, al revés. En opciones, la condición es `≤` o `≥` según el lado en que esté el subyacente.
- Mandan los precios del dibujo, puestos en el tick: no se usan el tipo de orden, el SL % ni el TP % / R de Ajustes.
- Se rechaza si el precio está más allá del stop o del objetivo, o si el lado de la entrada ha cambiado desde la vista previa.
- Horario: las reglas de siempre. Acciones enviadas en pre o post, con `outsideRth` y `STP LMT` (ADR 0026); futuros, su sesión entera, y rechazados con el mercado cerrado; opciones, solo en horario regular. Con el mercado cerrado, las de acciones y opciones quedan para la sesión siguiente.

### Contrato y cantidad en opciones

Con `d = entrada − precio del subyacente`:

```
prima en la entrada  ≈ mitad del quote + delta × d + ½ × gamma × d²     (un tick como mínimo)
delta en la entrada  ≈ delta + gamma × d                                (0 a 1 en un call, −1 a 0 en un put)
pérdida por contrato = min(|delta en la entrada| × |entrada − stop|, prima en la entrada) × 100
```

- El ranking y los filtros de siempre, con la delta y la prima estimadas, y los strikes alrededor de la **entrada**, no del precio actual. El spread y el volumen son los del momento de enviar.
- Un contrato sin gamma no se elige.
- La cantidad sale del Riesgo o del Presupuesto con esos valores.

### Reglas de riesgo

- El Límite de pérdida diaria se comprueba al enviar, como en toda Apertura.
- Una entrada en espera cuenta como la tenencia que sería en la regla que rechaza una Apertura en sentido contrario, **también para las Aperturas de siempre** (diálogo y atajos). Así, un largo y un corto de acciones no pueden esperar a la vez, y un call y un put sí.
- Se permiten varias en el mismo sentido, cada una de un dibujo.

### Mientras espera

| Situación | Qué hace el backend |
|---|---|
| El precio toca el stop o el objetivo antes de entrar | la cancela y avisa |
| Se alcanza el Límite de pérdida diaria | cancela todas las entradas en espera y avisa; no toca ninguna protección de una tenencia |
| Se ha ejecutado en parte | no la cancela nunca |
| Close o Close Half de una tenencia del mismo contrato | la deja, con su stop y su objetivo, y el aviso lo dice; si ya se ejecutó en parte, un Close entero la cancela |
| App cerrada o sin conexión | nada; al volver mira el precio de entonces, no lo que pasó entre medias |
| Fin de la sesión | la cancela IB; no se avisa como un error |
| El usuario mueve o borra el dibujo | nada |

### Líneas

- Entrada, stop y objetivo se ven y se arrastran en el gráfico del ticker, también los de una opción, con su contrato en la etiqueta. Se cancela desde su línea.
- Arrastrar no recalcula la cantidad. La entrada no puede cruzar el precio vivo ni el stop o el objetivo.
- Una vez dentro, el stop y el objetivo de la opción se arrastran por separado, aunque sean una sola orden.
- BE Stop, BE Trail y un stop o trailing en el gráfico del contrato quitan el objetivo de la opción, y se dice antes de confirmar. Un trail sobre el subyacente lo conserva.

## Implementación

- `OpenRequest` gana el precio de entrada, el lado visto en la vista previa, el objetivo sobre el subyacente y el id del dibujo. Sin precio de entrada, todo sigue como hoy.
- La orden de entrada lleva en su `orderRef` una marca propia con el id del dibujo. Con ella se reconoce tras un reinicio, sin tabla nueva: su stop y su objetivo se leen de sus órdenes hijas. `fills.py` compara hoy con `OPEN_REF` exacto y tiene que reconocer también esta marca.
- `protective.send` rechaza una compra condicional sin su condición, como ya hace con el Stop del subyacente, y las copias salen de `protective.duplicate` o `identity_of`.
- `protective._price_condition` toma hoy la primera condición: con dos, tiene que distinguir stop y objetivo por su lado y el tipo de opción, no por el orden.
- El vigilante es un módulo propio del backend, con el precio por `Level1Lines` y el P&L por el oyente de la cuenta, sin necesidad de una página abierta.
- En la página, `pendingOpen.ts` acepta una entrada fija que viene del dibujo.

## Tests

- Backend, contra el `FakeIB`: tipo y lado de la entrada, `DAY` y `GTC`, rechazos, estimación de prima y delta en call y put, dos condiciones, compra sin condición rechazada, sentido contrario, cancelaciones, ejecución parcial y reinicio.
- vitest: qué botones salen y cuándo, la vista previa que sigue al dibujo, y las líneas con sus límites.

## Fuera de alcance

- Opciones sobre futuros, y opciones del ETF equivalente desde un futuro.
- Órdenes vinculadas al dibujo después de enviarlas.
- Recalcular la cantidad al arrastrar, o el contrato al tocar.
- Renovar una entrada caducada.
