# 06 — Cruz sincronizada

Status: ready-for-agent
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**gráfico**, **intervalo**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend › Cruz sincronizada" y "Hechos que hay que comprobar".

## Qué construir

La cruz del cursor de un gráfico, en los demás: la línea vertical en el mismo instante (la vela de su intervalo que lo contiene), la horizontal solo en los del mismo ticker; nada al salir del gráfico. Una cruz puesta desde otro gráfico no enseña tooltips ni se vuelve a publicar.

## Criterios de aceptación

- [ ] vitest de lo puro: el instante bajo el cursor a la vela de otro intervalo (y antes de la primera o después de la última).
- [ ] Comprobado en el navegador:
  - el cursor en SPY 1m mueve la cruz de SPY 5m (con la horizontal) y la de QQQ 1m (sin ella);
  - en un gráfico en una sesión pasada, un instante de hoy no pone cruz;
  - al salir del gráfico, desaparecen todas;
  - mover el cursor rápido con 4 gráficos no se nota lento.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
