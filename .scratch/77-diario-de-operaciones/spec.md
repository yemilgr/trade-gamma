# 77 · Diario de operaciones

Status: implemented; pending the PAPER check (below)

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Diario de operaciones**, **Ida y vuelta**, **R**, **Scratch**). ADR nuevo: [0038](../../docs/adr/0038-the-trading-journal-keeps-the-executions.md).

## Problema

La pestaña Summary solo tiene lo ejecutado hoy, por instrumento. No dice cuánto se gana en R, ni a qué horas o con qué setups.

## Solución

Decisiones acordadas con el usuario (2026-12-29):

1. **Historial permanente** de todas las ejecuciones de la cuenta (también las de TWS), con su comisión y el P&L realizado de IB, en tablas propias. Empieza al instalarlo. Las Marcas de ejecución no cambian. Paper y live no se mezclan: se ve lo de la cuenta conectada.
2. La fila es la **Ida y vuelta**, de plana a plana por contrato. Solo cuentan las cerradas.
3. **R**: lo que se perdía en el primer stop. Con el Bracket de la Apertura o con uno puesto después; lo añadido suma. Con un Stop del subyacente, la Pérdida por contrato. Un primer stop del lado del beneficio no da R. Sin R, la fila cuenta para todo menos `Avg R`, que dice sobre cuántas se calcula.
4. **Ganadora o perdedora** por el P&L neto; a 0,1R o menos de cero (o exactamente cero, sin R) es **Scratch** y no cuenta en `Win rate`.
5. **Setup**: E1–E4, `No setup` o `Not checked`. La página toma el último Setup confirmado y no bloqueado del ticker y la dirección hasta 5 minutos antes de la entrada; si no hay, la regla de la Recomendación tomada. Si no pudo mirarlo, `Not checked`. La corrección manual manda siempre.
6. **Vencidas**: una opción vencida que la cuenta ya no tiene se cierra a su valor intrínseco con el cierre del subyacente (`Expired`). Si no se conoce, queda incompleta.
7. **Incompletas**: lo que no cuadra con lo que tiene la cuenta sale como `Incomplete`, fuera de las cifras. No se inventan ejecuciones. 
   Lo que ya se tenía antes de que el diario lo conociera sale como `Entry unknown` (decidido con el usuario al verlo con datos reales): su P&L realizado de IB cuenta en `Trades`, `Win rate`, `Net P&L` y `Profit factor`, no en `Avg R`; por hora va en `Unknown`. Si luego deja de cuadrar o vence, es incompleta.
8. **Vista**: diálogo `Trading journal`, con el botón `Journal` de la pestaña Summary o ⌥J. Periodos `Today`, `This week`, `This month`, `All` (por fecha de cierre) y filtro `All`, `Shares`, `Options`, `Futures`. Cifras: `Trades`, `Win rate`, `Avg R`, `Net P&L`, `Profit factor`. Tablas por hora de entrada (tramos de una hora desde las 9:30 ET, más `Pre-market` y `After hours`) y por setup. Un clic en una fila carga su gráfico.
9. **P&L %** (pedido por el usuario el 2026-12-29): columna de cada fila, el P&L neto sobre el coste de entrada (precio × cantidad × multiplicador de todo lo entrado). En opciones es sobre la prima y en futuros sobre el nocional, no el margen. `--` sin P&L o con `Entry unknown`. Sin promedio en las cifras ni en las tablas.

Fuera: notas, etiquetas propias, curva de P&L, CSV, importar historial antiguo de IB y el freno anti-tilt.

## Comprobar en PAPER

- Una Apertura con Bracket cerrada por su stop da cerca de −1R, y su P&L es el de Summary.
- Una opción con Stop del subyacente tiene R.
- ~~La ejecución que abre llega con P&L realizado 0.~~ Comprobado el 2026-12-29.
- Con un gráfico del ticker a 1m, 2m o 5m, el setup de una entrada aparece a los pocos segundos.
- Una opción que vence: si IB manda una ejecución al vencer, y con qué precio.
