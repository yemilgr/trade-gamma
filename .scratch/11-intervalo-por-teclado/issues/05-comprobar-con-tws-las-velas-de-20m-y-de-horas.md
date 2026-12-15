# 05 — Comprobar con TWS las velas de 20m y de horas

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**, **sesión**). Spec: [11 — Intervalo por teclado](../spec.md): "Notas" (hecho por comprobar). Relacionado: `docs/SPEC.md` §11.

## Qué construir

Comprobar contra TWS, con el mercado abierto, cómo da IB las velas cuyo intervalo no divide la sesión (20m, y 1h, 2h, 3h y 4h) con `useRTH`. Las líneas de sesión, `timeX` de las burbujas y el mapa suponen que cada vela dura su intervalo entero.

- ¿Cómo empieza la primera vela de 20m y de 1h de una sesión? ¿La de 1h es 9:30–10:30, o 9:30–10:00 y luego 10:00–11:00? ¿Y en 2h, 3h y 4h?
- ¿Cuánto dura la última vela de la sesión, también en un medio día?
- ¿`keepUpToDate` mantiene al día las velas de horas: actualiza la vela en curso y abre la siguiente a su hora?

## Criterios de aceptación

- [x] Las respuestas, con las horas de las velas que da IB (primera y última de una sesión, en 20m, 1h y 4h), en Comments de este ticket y en `docs/SPEC.md` §11.
- [x] Si alguna vela dura menos que su intervalo, un ticket nuevo en `.scratch/11-intervalo-por-teclado/issues/` para colocar bien en ella las burbujas y el mapa (`timeX`).
- [ ] Si `keepUpToDate` no sirve con horas, un ticket nuevo con lo que hace falta.

## Comments

- 2026-12-15: Comprobado con SPY y `useRTH` contra IB Gateway en PAPER. **Cerrado por el usuario** con una parte sin ver: que se abra sola la vela siguiente en las de horas (abajo).

  **Alineación.** IB alinea estas velas a la hora en punto, no a las 9:30. Inicio de cada vela, en ET, y entre paréntesis lo que duran las cortas:

  | | Invierno (25 y 30 nov) | Verano (15 jul) | Medio día (27 nov, cierra a las 13:00) |
  |---|---|---|---|
  | 20m | 9:30 (10 min), 9:40, 10:00… 15:40 | igual que en invierno | 9:30 (10 min), 9:40… 12:40 |
  | 1h | 9:30 (30 min), 10:00, 11:00… 15:00 | igual que en invierno | 9:30 (30 min), 10:00, 11:00, 12:00 |
  | 2h | 9:30 (90 min), 11:00, 13:00, 15:00 (60 min) | 9:30 (30 min), 10:00, 12:00, 14:00 | 9:30 (90 min), 11:00 |
  | 3h | 9:30 (30 min), 10:00, 13:00 | 9:30 (90 min), 11:00, 14:00 (2 h) | 9:30 (30 min), 10:00 |
  | 4h | 9:30 (90 min), 11:00, 15:00 (60 min) | 9:30 (150 min), 12:00 | 9:30 (90 min), 11:00 (2 h) |

  El volumen de las velas de invierno y del medio día coincide con la suma de las de 10 minutos, así que las cortas lo son de verdad. Todas caben en una regla, múltiplos del intervalo desde la medianoche UTC cortados por la apertura y el cierre, que está en el [ticket 06](06-velas-mas-cortas-que-su-intervalo.md) con los sitios del código que suponen la vela entera.

  **`keepUpToDate`** (12:30–12:50 ET). En los cinco intervalos actualiza la vela en curso, unas 12 veces por minuto. En 20m abrió la siguiente a su hora, a las 12:40:06. En 1h, 2h, 3h y 4h **no se vio abrir la siguiente**: la grabación se paró antes de las 13:00. Por eso la tercera casilla queda sin marcar. Si una vela de horas no avanza sola en el gráfico, es lo primero que mirar.

- 2026-12-15: El usuario da por cerrada también la comprobación en vivo que quedaba (la apertura de la vela siguiente en las de horas), sin detalle de lo visto.
