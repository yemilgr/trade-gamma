# 02 — Ventana de strikes por movimiento esperado

Fecha: 2026-10-23 · Estado: aprobado en sesión de diseño

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza con cada ticket.

## 1. Problema

La ventana de strikes es fija: ±`GEX_STRIKE_WINDOW_PCT` (3%) alrededor del spot, la misma para los dos vencimientos. Esto tiene dos costes:

- **Muchos contratos.** En SPY son unos 45 strikes × call/put × 2 vencimientos ≈ 180 contratos, o sea 3 lotes por ciclo y por ticker. Casi todos están lejos del spot.
- **Velas aplastadas.** Las barras estiran la escala de precios hasta el último strike, así que las velas del día ocupan una franja estrecha del panel.

## 2. Medidas

Estos datos salen de la foto live de SPY del viernes 23 oct a las 09:30 ET (id 6 en `data/gex.sqlite`, spot 760,01), con `EM = S · IV_ATM · √T`:

| Vencimiento | EM | Strikes a ±1 / ±2 EM (de 45) | \|GEX\| VOL dentro de ±1 / ±2 EM | \|GEX\| OI dentro de ±1 / ±2 EM |
| --- | --- | --- | --- | --- |
| 0DTE (23 oct) | ±3,92 (0,52%) | 7 / 15 | 47% / 78% | 27% / 59% |
| 3DTE (26 oct) | ±9,95 (1,31%) | 19 / 39 | 66% / 99% | 67% / 98% |

- **Contratos por foto.** Con k = 2 son 108 (2 lotes), con k = 1,5 son 80 (1 lote), y hoy son 180 (3 lotes).
- **Niveles mayores, medidos en EM.** VOL− 0DTE está a −1,28; OI+ 0DTE, a +2,55. En la foto frozen del 22 oct (id 1), OI+ 1DTE está a +2,31. Con k = 2 solo se pierden los dos de OI.

## 3. Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| La ventana se aplica **al pedir** a IB | Pedir ±3% y filtrar al calcular el perfil | Es la única opción que acorta el ciclo. Lo que queda fuera no se graba, y como IB no da históricos de opciones vencidas, se pierde |
| EM por IV: `S · IV_ATM · √T` (1σ) | Precio del straddle ATM | La IV ya se pide y se graba en cada contrato, y así no depende del spread ni de los mid frozen |
| Una ventana por vencimiento, cada una con su EM | Una sola, la del EM mayor | Si no, el 0DTE pediría los strikes del 2.º |
| T nunca menor que una sesión regular (6,5 h) | T restante; EM fijado en la apertura | Con T restante, el EM del 0DTE se hunde hacia el cierre: ±1,2 $ en SPY a las 15:30. Fijarlo en la apertura obliga a guardar estado. Con el mínimo es puro y estable |
| k = 2 (`GEX_EM_MULTIPLE`) | k = 1 o 1,5 | Conserva más niveles mayores (§2) |
| El EM para pedir sale de la foto anterior del ticker | Un lote previo con los ATM; pedir por cercanía | No añade latencia, y la IV apenas cambia en un ciclo |
| Tope en ±`GEX_STRIKE_WINDOW_PCT`, mínimo de 2 strikes a cada lado, y ±`GEX_STRIKE_WINDOW_PCT` sin EM | Sin tope ni mínimo | Nunca cuesta más que hoy y nunca queda vacía |
| Vencimientos por defecto sin cambios: los dos primeros vigentes, con el DTE en días naturales | Contar el DTE en sesiones | Es lo que hacen los brokers y TWS. El viernes, el 2.º es el lunes, 3DTE |
| El EM se muestra en el perfil y en el gráfico | Solo para elegir los strikes | Se ve por qué las barras acaban donde acaban |

## 4. Comportamiento

### 4.1 Movimiento esperado (`gex`, puro)

Para cada vencimiento de una foto: `EM = S × IV_ATM × √T`.

- **S**: el spot de la foto.
- **IV de un strike**: la media de las IV de sus contratos que la tengan (call y put, y todas sus trading classes).
- **IV_ATM**: interpolada linealmente entre los dos strikes del vencimiento que rodean al spot. Si uno de los dos no tiene IV, se usa la del otro. Si no la tiene ninguno, o el vencimiento no tiene filas, no hay EM (`null`).
- **T**: en años (minutos / 525.600, como en Black-Scholes), desde la hora de la foto hasta las 16:00 ET del día del vencimiento, y **nunca menos de 6,5 h**.

Como es puro y solo usa datos grabados, también vale para las fotos que ya están grabadas.

### 4.2 Ventana de strikes (`contracts`, `chain`)

Para cada vencimiento de una foto nueva:

- **Ancho:** ±`GEX_EM_MULTIPLE` × EM alrededor del spot actual. El EM es el de la foto anterior del mismo ticker y del mismo vencimiento, guardado como fracción del spot (EM / S) y aplicado al spot actual.
- **Sin EM anterior** (la primera foto tras arrancar el backend, un vencimiento nuevo, la carga "cierre" o una foto anterior sin IV ATM), se usa ±`GEX_STRIKE_WINDOW_PCT`.
- **Tope:** nunca más ancha que ±`GEX_STRIKE_WINDOW_PCT`.
- **Mínimo:** siempre entran los 2 strikes más cercanos por debajo del spot (o en él) y los 2 más cercanos por encima, de los que IB tiene en ese vencimiento.

La caché de contratos de la sesión (la banda de ±2 × `GEX_STRIKE_WINDOW_PCT`) no cambia, porque la ventana nunca la supera. Las fotos ya grabadas se quedan como están, con su ±3%.

### 4.3 Perfil (API)

Cada entrada de `expirations` lleva `expected_move`, en dólares, o `null` si no hay:

```json
"expirations": [
  { "date": "2026-10-23", "dte": 0, "expected_move": 3.92 },
  { "date": "2026-10-26", "dte": 3, "expected_move": 9.95 }
]
```

### 4.4 Gráfico

- **Líneas del EM.** Dos líneas grises y finas en `spot de la foto ± EM` del 1.er vencimiento, con las etiquetas `EM 0DTE +3.92` y `EM 0DTE −3.92` en el eje. Su estilo no puede confundirse con el de los demás niveles.
- **Qué no llevan:** píldora y entrada en la leyenda, igual que la zero gamma.
- **Botón líneas:** las oculta junto a los demás niveles.
- **Métrica:** se ven igual con VOL y con OI.
- **Sin EM:** no se dibujan.
- **Perfil pasado:** se dibujan las de esa foto.

### 4.5 Configuración (`backend/.env`)

| Variable | Default | Descripción |
| --- | --- | --- |
| `GEX_EM_MULTIPLE` | `2` | Ventana de strikes de cada vencimiento: ±este múltiplo de su movimiento esperado |
| `GEX_STRIKE_WINDOW_PCT` | `3` | Pasa a ser el tope de la ventana (±% alrededor del spot), y la ventana cuando no hay EM |

## 5. Fuera de alcance

- Vencimientos extra configurables: es la feature [03](../03-vencimientos-extra/spec.md).
- Elegir el vencimiento de las barras (`docs/SPEC.md` §10).
- Recuperar el EM de la última grabación al arrancar el backend: la primera foto usa ±3%.

## 6. Tickets

1. [Movimiento esperado en el perfil](issues/01-movimiento-esperado-en-el-perfil.md)
2. [Ventana de strikes por movimiento esperado](issues/02-ventana-de-strikes-por-movimiento-esperado.md), bloqueado por el 01
3. [Líneas del movimiento esperado](issues/03-lineas-del-movimiento-esperado.md), bloqueado por el 01
