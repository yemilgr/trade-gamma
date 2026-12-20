# Lo que IB contesta sobre futuros (tarea 01)

Comprobado el 2026-12-20, un domingo con el mercado cerrado, contra TWS en el puerto 7497 (cuenta paper `DUN…`, que usa las suscripciones de la cuenta real). Las preguntas se hicieron con el cliente 71 en modo `readonly`. Los scripts están junto a esta nota y se pueden volver a ejecutar desde `backend/`:

- [`probe_ib_futures.py`](probe_ib_futures.py): búsqueda, meses, frontal, horas, barras, `CONTFUT` y suscripciones.
- [`probe_ib_rolls.py`](probe_ib_rolls.py): en qué sesión hizo IB cada roll pasado.

## Búsqueda de símbolos

- La búsqueda **sí devuelve los futuros**, como un `IND` en la bolsa del producto con `FUT` entre sus derivados. La descripción trae el nombre del producto.

  | Tecleado | Entrada | Bolsa | Derivados | Descripción |
  | --- | --- | --- | --- | --- |
  | MNQ | `IND MNQ` | CME | FOP, FUT, BAG | Micro E-Mini Nasdaq-100 Index |
  | ES | `IND ES` | CME | FOP, FUT, BAG, EC | E-mini S&P 500 |
  | CL | `IND CL` | NYMEX | FOP, FUT, BAG | Light Sweet Crude Oil |

- La bolsa viene en `primaryExchange`; `exchange` llega vacío.
- La moneda distingue los productos de CME en otra divisa: ESTR (CME, EUR) también tiene `FUT`.
- La misma búsqueda trae acciones (`STK ES` NYSE, Eversource), bonos sin conId, fondos, mercados de KALSHI y productos de otras bolsas (EUREX, ICEEU). El filtro de hoy (`STK` en USD con `OPT`) y el de los futuros (`IND` con `FUT`, en CME, CBOT, NYMEX o COMEX y en USD) los dejan fuera.
- Con ese filtro también pasan productos raros, como `SPXESUP` (E-mini S&P 500 ESG, CME, USD). Su raíz de futuro podría no ser el símbolo del `IND`: un resultado cuyo `ContFuture(símbolo, bolsa)` no cualifica se descarta.

**Tarea 05: la búsqueda saca los futuros de su propia respuesta**, sin pedir los detalles del contrato. La segunda vía, pedir los detalles de un `FUT` por la raíz, no hace falta.

## Meses y contrato frontal

- Los detalles de `Future('MNQ', includeExpired=True)` devuelven 14 meses de CME, desde MNQZ4 (diciembre de 2024): unos 2 años de vencidos.
  - `longName`: "Micro E-Mini Nasdaq-100 Index".
  - Multiplicador 2, tick mínimo 0.25.
- ES aparece repetido en dos bolsas, `CME` y `QBALGO`, con los mismos conId. Hay que quedarse con los de la bolsa del producto.
- **Al cualificar un `ContFuture` se obtiene el `FUT` frontal**, con el mismo conId y mes:

  | Producto | Mes frontal | conId |
  | --- | --- | --- |
  | MNQ | MNQH7 | 840227399 |
  | ES | ESH7 | 649180684 |
  | CL | CLG7 | 304037415 |
  | GC | GCG7 | 765079322 |

- En CL, el frontal de IB (G7) no es el mes más cercano: CLF7 todavía cotiza, hasta el 21 de diciembre.

## Horas

- Las horas vienen en la zona del contrato: `US/Central` en CME y `US/Eastern` en NYMEX y COMEX. Hay que convertirlas a ET.
- Un día cerrado se escribe `20261220:CLOSED`. Un cierre anticipado viene como la hora en que cierra: `20261224:1215` en ES.

| | `tradingHours` | `liquidHours` |
| --- | --- | --- |
| ESH7 | 17:00–16:00 CT = **18:00–17:00 ET** | 08:30–16:00 CT = **9:30–17:00 ET** |
| CLG7 | 18:00–17:00 ET | **9:30–17:00 ET** |
| GCG7 | 18:00–17:00 ET | **9:30–17:00 ET** |

- **Las horas líquidas de IB acaban a las 17:00 ET, no a las 16:00.** Tampoco reflejan el viejo horario de corros de CL o GC.
- Las barras de 1 minuto de ESH7 lo confirman: con `useRTH` activado van de 9:30 a 16:59 ET (450 al día). Con `useRTH` desactivado empiezan a las 18:00 ET de la víspera, y el viernes acaban a las 16:59 ET.
- Las barras diarias (sin `useRTH`) vienen fechadas por la sesión, el día en que termina, igual que la **Sesión** de un futuro en el glosario.

## La serie continua de IB (`CONTFUT`)

- **Está ajustada por ratio.** Antes del roll del 14 de diciembre, el cierre del continuo de MNQ es el de MNQZ6 multiplicado por 1.01052, un valor constante. Desde el 14 de diciembre coincide exactamente con MNQH7. Esto confirma el ADR 0031: sus precios antiguos no son los que se negociaron.
- **No acepta fecha final**: con un `endDateTime` da el error 10339 ("Setting end date/time for continuous future security type is not allowed") y ninguna barra.
- Un `FUT` vencido (`includeExpired`) **sí acepta fecha final**: MNQZ6 hasta el 13 de diciembre devolvió sus barras horarias del 10 de diciembre a las 18:00 ET al 11 de diciembre a las 16:00 ET.
- IB no contesta a una petición de unos 800 días expresada en días. En años ("3 Y") sí contesta.

## Cuándo hace IB el roll

Lo deduje de los ratios del continuo ajustado, con un margen de error de ±1 sesión.

| Roll de IB | Primera sesión del mes nuevo | Último día del mes viejo | Sesiones antes |
| --- | --- | --- | --- |
| MNQU5 → Z5 | vie 2025-09-12 | vie 2025-09-19 | 6 |
| MNQZ5 → H6 | lun 2025-12-15 | vie 2025-12-19 | 5 |
| MNQH6 → M6 | vie 2026-03-13 | vie 2026-03-20 | 6 |
| MNQM6 → U6 | lun 2026-06-15 | jue 2026-06-18 | 4 |
| MNQU6 → Z6 | vie 2026-09-11 | vie 2026-09-18 | 6 |
| MNQZ6 → H7 | lun 2026-12-14 (exacto, primera pasada) | vie 2026-12-18 | 5 |
| CLN6 → Q6 | jue 2026-06-18 | lun 2026-06-22 | 2 |
| CLQ6 → U6 | jue 2026-07-16 | mar 2026-07-21 | 4 |
| CLU6 → V6 | mar 2026-08-18 | jue 2026-08-20 | 3 |
| CLV6 → X6 | vie 2026-09-18 | mar 2026-09-22 | 3 |
| CLX6 → Z6 | vie 2026-10-16 | mar 2026-10-20 | 3 |
| CLZ6 → F7 | jue 2026-11-19 | vie 2026-11-20 | 2 |

- IB no hace el roll en la fecha de CME (el jueves 8 días antes del vencimiento), sino unas **5 sesiones antes** del último día de negociación en los índices y unas **3** en CL.
- La regla exacta no se puede leer: los ratios ajustados la sitúan con ±1 sesión.

## Suscripciones

- Con el mercado cerrado, las cotizaciones en vivo dan `bid=-1` y el cierre, sin error, en **CME**: MNQ, ES, NQ, MES y RTY.
- En **CBOT** (YM, ZN), **NYMEX** (CL) y **COMEX** (GC) dan el **error 354**: "The required market data packages are not subscribed… Delayed market data is available."
- El usuario solo tiene CME en tiempo real.

## Lo que esto cambia del diseño

Hay tres decisiones de la spec que se apoyaban en supuestos que IB no confirma. Están pendientes del usuario:

1. **El horario regular de un futuro.** La spec decía "las horas líquidas de IB, que en los índices son 9:30–16:00". IB da 9:30–17:00 en todos.
2. **La regla de los rolls pasados (tarea 07).** El roll de IB no se puede leer exactamente, y no coincide con la fecha de roll de CME.
3. **Los futuros sin suscripción.** De CME Group, solo CME tiene datos.
