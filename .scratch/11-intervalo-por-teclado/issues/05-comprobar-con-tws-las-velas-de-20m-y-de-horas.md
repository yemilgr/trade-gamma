# 05 — Comprobar con TWS las velas de 20m y de horas

Status: ready-for-human
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**, **sesión**). Spec: [11 — Intervalo por teclado](../spec.md): "Notas" (hecho por comprobar). Relacionado: `docs/SPEC.md` §11.

## Qué construir

Comprobar contra TWS, con el mercado abierto, cómo da IB las velas cuyo intervalo no divide la sesión (20m, y 1h, 2h, 3h y 4h) con `useRTH`. Las líneas de sesión, `timeX` de las burbujas y el mapa suponen que cada vela dura su intervalo entero.

- ¿Cómo empieza la primera vela de 20m y de 1h de una sesión? ¿La de 1h es 9:30–10:30, o 9:30–10:00 y luego 10:00–11:00? ¿Y en 2h, 3h y 4h?
- ¿Cuánto dura la última vela de la sesión, también en un medio día?
- ¿`keepUpToDate` mantiene al día las velas de horas: actualiza la vela en curso y abre la siguiente a su hora?

## Criterios de aceptación

- [ ] Las respuestas, con las horas de las velas que da IB (primera y última de una sesión, en 20m, 1h y 4h), en Comments de este ticket y en `docs/SPEC.md` §11.
- [ ] Si alguna vela dura menos que su intervalo, un ticket nuevo en `.scratch/11-intervalo-por-teclado/issues/` para colocar bien en ella las burbujas y el mapa (`timeX`).
- [ ] Si `keepUpToDate` no sirve con horas, un ticket nuevo con lo que hace falta.
