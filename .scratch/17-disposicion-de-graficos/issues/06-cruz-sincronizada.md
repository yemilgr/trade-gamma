# 06 — Cruz sincronizada

Status: resolved
Blocked by: 04

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**gráfico**, **intervalo**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend › Cruz sincronizada" y "Hechos que hay que comprobar".

## Qué construir

La cruz del cursor de un gráfico, en los demás: la línea vertical en el mismo instante (la vela de su intervalo que lo contiene), la horizontal solo en los del mismo ticker; nada al salir del gráfico. Una cruz puesta desde otro gráfico no enseña tooltips ni se vuelve a publicar.

## Criterios de aceptación

- [x] vitest de lo puro: el instante bajo el cursor a la vela de otro intervalo (y antes de la primera o después de la última).
- [x] Comprobado en el navegador:
  - el cursor en SPY 1m mueve la cruz de SPY 5m (con la horizontal) y la de QQQ 1m (sin ella);
  - en un gráfico en una sesión pasada, un instante de hoy no pone cruz;
  - al salir del gráfico, desaparecen todas;
  - mover el cursor rápido con 4 gráficos no se nota lento.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.

## Comments

- 2026-10-31: Hecho y comprobado en el navegador (con el mercado cerrado: sin velas en vivo): el cursor en SPY 1m pone la cruz de SPY 5m con la horizontal al mismo precio, y la de QQQ 1m y SPX 15m sin ella (SPX en su vela de 15m que contiene el instante); SPY 5m en la sesión anterior no pone cruz; al salir, desaparecen todas; barrer con el cursor con 4 gráficos va a 60 fps (ningún fotograma de más de 17,7 ms).
  - **Hechos comprobados** en el código de Lightweight Charts: `setCrosshairPosition` y `clearCrosshairPosition` no disparan `subscribeCrosshairMove` (`skipEvent`), así que no hay bucle; al salir del gráfico llega uno sin punto ni `sourceEvent`, y al cambiar las velas vuelve a llegar uno con punto y sin `sourceEvent`. Se publican solo los del usuario (con `sourceEvent`) y la salida.
  - **La horizontal de otro ticker** se oculta con `crosshair.horzLine.visible` / `labelVisible: false`, no con un precio fuera de la pantalla (que Lightweight Charts recorta al borde); vuelve con el cursor propio.
  - **El instante** es el que hay bajo el cursor (`anchorAt` de los dibujos), no el inicio de su vela: el cursor a mitad de una vela de 15m pone la de 1m que toca. `candleAt` (`crosshair.ts`, puro, con vitest) da la vela que lo contiene: ninguna antes de la primera, después de que acabe la última ni en un hueco.
  - **Un gráfico oculto** (otro maximizado) no pone cruz: Lightweight Charts guarda su último tamaño y, al volver, la dejaba recortada en una esquina.
