# 01: Comprobar los campos de AD y VOL con el mercado abierto

**Qué hacer:** con TWS abierto, sin otra sesión de IB y el mercado abierto (9:30–16:00 ET), pedir en vivo `AD-NYSE`, `AD-NASD`, `VOL-NYSE` y `VOL-NASD` y anotar todos los campos que llegan durante un par de minutos (`bid`, `ask`, `last`, `bidSize`, `askSize`, `volume`…), y compararlos con lo que muestra TWS para los mismos índices. Decide si ADD y VOLD entran en el score: entran solo si IB da avances y retrocesos (y volumen al alza y a la baja) **por separado**. Comprobar también que `TICK-NASD` y `TRIN-NASD` mandan `last` en vivo.

**Bloqueado por:** el mercado abierto y TWS en marcha

**Status:** done

- [x] Un script de prueba de solo lectura (client id propio, distinto del 11 del backend) en `backend/scripts/probe_internals.py`.
- [x] Anotado en `## Answer` qué campo trae qué en cada índice, con valores de ejemplo, si son acumulados del día y sus unidades (VOL en acciones o en miles).
- [x] Decidido: ADD y VOLD entran (y con qué campos) o quedan fuera. Si quedan fuera, la spec y los tickets 03, 04 y 05 se ajustan (sin grabación, score de TICK y TRIN).
- [x] La nota "no está comprobado" de la spec se actualiza con el resultado.

## Answer

**ADD y VOLD entran en el score**: IB da por separado avances y retrocesos, y volumen al alza y a la baja, en los dos mercados. `TICK-NASD` y `TRIN-NASD` mandan `last` en vivo.

Comprobado el 2026-12-15 de 12:26 a 12:43 ET con `backend/scripts/probe_internals.py` contra IB Gateway en PAPER (puerto 4002). Los ocho índices se resuelven, llegan en tiempo real (`marketDataType` 1) y sin errores.

| Índice | Campo | Qué trae | Ejemplo, 12:31:59 ET |
|---|---|---|---|
| `AD-NYSE` | `bid` / `ask` / `bidSize` | avanzan / bajan / sin cambio | 844 / 1896 / 41 |
| `AD-NASD` | `bid` / `ask` / `bidSize` | avanzan / bajan / sin cambio | 2160 / 2935 / 141 |
| `VOL-NYSE` | `bid` / `ask` / `bidSize` | volumen al alza / a la baja / sin cambio | 808.0 M / 1,305.6 M / 43.3 M |
| `VOL-NASD` | `bid` / `ask` / `bidSize` | volumen al alza / a la baja / sin cambio | 3,325 M / 2,045 M / 61.0 M |
| `TICK-*`, `TRIN-*` | `last` | el valor | a las 12:41:59: −147 y 0.83 (NYSE), −296 y 0.53 (NASDAQ) |

- `VOL-*` viene **en acciones**, no en miles, y acumulado del día. `AD-*` es el recuento del momento, no un acumulado.
- `askSize` de `AD-*` y `VOL-*` es siempre 1 y no significa nada. `last` no llega en ellos; en `TICK-*` y `TRIN-*`, `bid` y `ask` valen −1.

### Comparación

Gateway no tiene pantalla donde ver los índices, así que se comparó con TradingView (los `USI:` que usa el Pine) y no con TWS.

- **ADD cuadra** a las 12:30 ET: −0.38 en los dos en NYSE, y −0.16 (IB) contra −0.20 (TradingView) en NASDAQ, donde IB cuenta unas 400 emisoras más.
- **VOLD no cuadra**, minuto a minuto de 12:31 a 12:42 ET:

| Mercado | VOLD de IB | VOLD de TradingView | Volumen total, IB / TradingView a las 12:31 |
|---|---|---|---|
| NYSE | −0.24 | −0.38 a −0.40 | 2,157 M / 271 M |
| NASDAQ | +0.23 a +0.24 | +0.06 a +0.09 | 5,431 M / 5,423 M |

La causa más probable es que IB apunta cada operación al alza o a la baja según estaba la acción **en ese momento** y no la mueve después, mientras que TradingView pasa todo el volumen del día de una acción al otro lado cuando esta cambia de signo. No está demostrado (haría falta el detalle por acción), pero encaja:

- en las 12 muestras de NYSE y las 11 de NASDAQ, el volumen al alza y a la baja de IB solo crecen; los de TradingView suben y bajan;
- el reparto del volumen **nuevo** de IB en esos minutos (29 % al alza en NYSE, 51 % en NASDAQ) se parece al reparto del día de TradingView (31 % y 53 %), no al acumulado de IB (38 % y 62 %).

En NYSE, además, IB cuenta unas ocho veces más volumen: parece el de todas las bolsas para las acciones de NYSE, y el de TradingView solo el negociado en NYSE.

**Consecuencia**: se usa el VOLD de IB tal cual, pero tiene memoria: conserva lo que pasó por la mañana y cada vez se mueve menos a lo largo del día. En esta prueba la diferencia con TradingView era de unos 25 puntos en la componente y unos 6 en el score. Queda anotado para la comparación con el Pine del ticket 08.
