# Lo que IB contesta sobre el Margen y las órdenes de futuros (ticket 01)

Contra TWS en el puerto 7497, cuenta de PAPER, con [`probe_ib_orders.py`](probe_ib_orders.py) (cliente 72). Los resultados completos quedan en `results/`, fuera de git porque llevan los saldos.

## El Margen (*what-if*), de día

Lunes 2026-12-21, 9:47 ET, sin ningún futuro en la cuenta. Margen inicial de comprar un contrato (el de venderlo no difiere en más de $7) y comisión por orden:

| Índice | E-mini | Micro | Nano |
| --- | --- | --- | --- |
| S&P 500 | ES $51,609 | MES $5,161 | NES $517 |
| Nasdaq-100 | NQ $95,569 | MNQ $9,557 | NNQ $957 |
| Russell 2000 | RTY $21,464 | M2K $2,147 | N2K $215 |
| Dow | YM $29,945 | MYM $2,995 | NDOW $299 |
| Comisión | no la da | $0.61 | $0.46 |

- Cada tamaño pide la décima parte del anterior, así que estimar así el de uno más pequeño sirve.
- El de mantenimiento es la mitad del inicial en todos.
- Casi todas las respuestas tardan unos 0.15 s; alguna, hasta 1.3 s.
- También contesta para CBOT (YM, MYM, NDOW), donde no hay datos en tiempo real.
- Doce minutos antes, MNQ pedía $9,599: cambia durante el día.
- **La simulación funciona y no deja órdenes**: la cuenta tenía las mismas órdenes antes y después, en las dos pasadas (dos y ninguna).
- La comisión viene con el Margen, salvo cuando la cuenta no puede con el contrato: entonces no trae valor (`1.797e308`).
- **Si la cuenta no puede con el contrato, IB contesta dos cosas**: el Margen y un error 201 con el id de la simulación ("YOUR ORDER IS NOT ACCEPTED… EQUITY WITH LOAN VALUE… MUST EXCEED THE INITIAL MARGIN"). Las catorce veces que pasó llegó antes el Margen. Si llegara antes el error, ib_async daría la petición por acabada y el Margen no se vería.
- Los **fondos disponibles** vienen como `AvailableFunds`, en `USD`, y son el patrimonio menos el margen en uso: el mismo cálculo por el que IB rechaza la orden. Hay otra fila `AvailableFunds-P`, a cero, que no sirve.

**Para el ticket 04**: un 201 de una simulación no es un rechazo que enseñar, y el Margen que llegó con él vale. El tope de los fondos disponibles es el correcto.

**Para el usuario**: el Margen de un MNQ es el triple de los $3,000 que el ejemplo de la spec suponía. Con un Presupuesto del 20 % del cash hacen falta unos $48,000 para que quepa uno.

## Los nanos

IB lista los E-nano, con las mismas sesiones y vencimientos que los micros: NNQ (×0.2, tick 0.5) y NES (×0.5, tick 0.5), comprobados; N2K y NDOW salen en su búsqueda. Con datos en tiempo real en CME. Medido 30 segundos el 2026-12-21 a las 9:43 ET:

| | Valor | Spread medio | Sobre el valor | Volumen diario |
| --- | --- | --- | --- | --- |
| NNQ | $5,628 | 2.6 pts ($0.52) | 0.009 % | unos 100,000 |
| MNQ | $56,284 | 0.49 pts ($0.98) | 0.002 % | unos 3 millones |
| NES | $3,701 | 0.92 pts ($0.46) | 0.012 % | unos 22,000 |
| MES | $37,019 | 0.27 pts ($1.33) | 0.004 % | unos 1.5 millones |

Abrir y cerrar un contrato cuesta dos comisiones y el spread: en NNQ $1.44, que son 7.2 puntos; en MNQ $2.20, 1.1 puntos; en NES $1.38, 2.8 puntos. Diez NNQ equivalen a un MNQ y cuestan $14.40, unas seis veces y media más.

## Productos cotizados en centavos

- ZCH7: multiplicador 5,000, `minTick` 0.0025, `priceMagnifier` 100. El tick real del maíz es un cuarto de centavo, así que **IB da el `minTick` en dólares y el precio en centavos**: el tick de lo que se cotiza es `minTick × priceMagnifier` (0.25). El ticket 02 usaba 0.0025; corregido en `Contracts._info_of`.
- Sin comprobar: que el `averageCost` de la cartera venga en dólares. Haría falta comprar un contrato.

## Con el mercado cerrado

Miércoles 2026-12-23, 17:21 ET, con NNQ:

- Un `STP` con `outsideRth` se acepta (`PreSubmitted`) y su cancelación se confirma en 0.2 s.
- Un `MKT` DAY se retiene y se ejecutó al reabrir, a las 18:00, a 28,221.5.
- El Margen se sigue dando: $974.61.

## De noche (18:08 a 18:13 ET)

| Orden | `outsideRth` | Qué hizo |
| --- | --- | --- |
| `MKT` | sí | Se ejecutó, con aviso **2109** (la marca se ignora en este tipo) y estado `ValidationError` un instante |
| `MKT` | no | Se ejecutó, sin avisos |
| `TRAIL` | sí | Saltó y se ejecutó, sin avisos |
| `TRAIL` | no | No saltó: el precio no llegó a su stop |
| `STP` | sí y no | No saltó: el precio no llegó a su stop. Se aceptaron sin avisos |

- **Fallo en la app (ticket 02)**: marca `outsideRth` en todos los `MKT` de futuros, y `rejections.py` enseña el 2109 como "todavía no funciona". Sería una alarma falsa en cada Cierre. Un `MKT` no necesita la marca. **Corregido**: `protective.send` ya no la pone en los `MKT`.
- Con un NNQ abierto, el *what-if* de uno más da $974 y el de cerrarlo, **-$974**: un cambio ≤ 0 es un Margen desconocido, como dice la spec.
- La cartera da `exchange=''` y `primaryExchange='CME'`, y el `averageCost` incluye la comisión de la compra (28,199 × 0.2 + 0.46).
- La comisión de las ejecuciones de NNQ es $0.46, la del *what-if*.

## El `STP` de noche (miércoles 2026-12-23, 19:08 ET, NNQ Mar27)

Fase `stops`: un `STP` de venta a un tick del mercado, una vez cada uno.

| `outsideRth` | Stop | Qué hizo |
| --- | --- | --- |
| no | 28,187.5 | El precio llegó y **no saltó**: 10 s después seguía `PreSubmitted` |
| sí | 28,191.5 | Saltó y se ejecutó a 28,188.5 |

Un stop de futuros necesita la marca para trabajar de noche, que es lo que hace `protective.send`.

El Margen de noche (18:30 ET) es como mucho un 2 % mayor que el de día: NNQ $975, NES $518, MNQ $9,752.

## Pendiente

- Un `LMT` de noche, y el fin de semana.

## Desde la app (miércoles 2026-12-23, 18:54 ET, NES Mar27, PAPER)

- **Un `LMT` con `outsideRth` da el aviso 2109**, como el `MKT`: salió en la entrada y en el take profit, no en el stop `STP`. La entrada se ejecutó igualmente, a 7,455.00. Corregido: `protective.send` solo marca los stops (`STP`, `TRAIL`).
- **Un *what-if* sin `tif` recibe el error 10349** (`Order TIF was set to DAY based on order preset`), que `ib_async` toma como el final de la petición: se quedaba sin Margen. Corregido: la simulación va con `tif` `DAY`.
- Sin comprobar: que un take profit `LMT` sin la marca se ejecute de noche.

