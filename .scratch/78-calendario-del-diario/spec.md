# 78 · Calendario del Diario de operaciones

Status: implemented

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Diario de operaciones**, **Ida y vuelta**, **R**). Sigue a la [spec 77](../77-diario-de-operaciones/spec.md) y al [ADR 0038](../../docs/adr/0038-the-trading-journal-keeps-the-executions.md); no guarda nada nuevo de la cuenta.

## Problema

El diálogo `Trading journal` solo filtra por `Today`, `This week`, `This month` o `All`. No se ve qué días se gana y cuáles se pierde, ni se puede mirar un día o un mes pasados.

## Solución

Decisiones acordadas con el usuario (2026-12-29):

1. **Sitio**: un conmutador `List | Calendar` en la cabecera del mismo diálogo. El filtro de instrumentos vale para las dos vistas.
2. **Día**: una Ida y vuelta cuenta entera en la fecha ET de su cierre, también los futuros cerrados el domingo por la tarde. Puede no coincidir con el P&L realizado del día de IB.
3. **Un mes a la vez**, con anterior, siguiente y `Today`. Desde el mes del primer cierre hasta el actual.
4. **Cada día**: P&L neto, número de trades y R total. La R total suma la de los que tuvieron stop; el tooltip dice `2 of 5 with a stop`. Sin ninguno, no hay línea de R.
5. **Color**: verde o rojo por el signo del P&L, más intenso cuanto mayor frente al mayor día del mes.
6. **Semanas** de lunes a domingo, con una columna de totales (P&L y trades). Solo suman los días del mes que se ve, así que las semanas suman el mes. Los días de los meses vecinos van en blanco.
7. **Fines de semana**: el sábado y el domingo solo salen en los meses con algún cierre en uno de ellos.
8. **Festivos**: sin marcar; la página no los conoce.
9. **Clic en un día**: lo selecciona, y las cifras, las tablas por hora y por setup y la lista se limitan a él. Otro clic, o cambiar de mes, vuelve al mes entero. Un día sin trades no se puede pulsar.
10. **Periodos**: en `Calendar` no salen; manda el mes. `List` conserva el suyo.
11. **Incompletas**: fuera de las cifras del día, que lleva una marca con el tooltip `1 trade is not in the figures`. Un día que solo tiene incompletas muestra `--`, sin color, y se puede pulsar. Las `Entry unknown` cuentan en P&L y número, no en R.
12. **Se recuerda** solo la vista (estado guardado, clave `journal`). El mes empieza siempre en el actual, sin día seleccionado y con el filtro en `All`.
13. **Teclado**: los días son botones; sin atajos nuevos. Esc cierra el diálogo.

Fuera: vista de año, festivos, repartir el P&L por ejecución y el día de sesión de los futuros.

## Construcción

Solo la página, más la clave `journal` en la lista del estado guardado del backend. El modelo, puro y con tests, en `frontend/src/journalCalendar.ts`; la vista, en `components/JournalCalendar.tsx`.
