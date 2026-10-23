# 03 — Vencimientos extra

Fecha: 2026-10-23 · Estado: borrador, falta grillarlo

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md). Se apoya en la ventana por movimiento esperado de la feature [02](../02-ventana-por-movimiento-esperado/spec.md).

## Qué se quiere

Los vencimientos por defecto siguen siendo los dos primeros vigentes (el 1.º y el 2.º). Además, se pueden configurar otros para ver sus niveles mayores, por ejemplo el semanal del viernes o el mensual de OPEX.

## Decidido

- **Configuración por regla**, en `backend/.env` (algo como `GEX_EXTRA_EXPIRATIONS=weekly,monthly`). No se usan fechas fijas, que habría que editar cada semana, ni se elige en la UI: lo que se graba depende del backend.
- **Vacío por defecto**: sin configurarlo, todo sigue como hoy.
- **Cada vencimiento extra** se pide y se graba en cada ciclo, con su propia ventana por movimiento esperado (feature 02, con el mismo k, tope y mínimo).
- **Solo se dibujan sus niveles mayores.** Las barras, la zero gamma y las líneas del EM siguen siendo del 1.er vencimiento.

## Por decidir

1. **Vocabulario de reglas.** Qué significa exactamente cada una: si `weekly` es el viernes de esta semana o el próximo viernes vigente, si `monthly` es el 3.er viernes (OPEX) y qué pasa con los mensuales AM de los índices, y si hace falta `quarterly`.
2. **Coincidencias.** Qué pasa cuando una regla da el 1.º o el 2.º vencimiento, como el viernes de OPEX: no se duplica, pero hay que decidir qué etiqueta lleva.
3. **Tickers sin ese vencimiento.** Por ejemplo, una acción sin semanales.
4. **Tope de la ventana.** Con ±3%, un mensual de SPY (~30DTE, EM ≈ ±4%) se quedaría por debajo de 1 EM. Puede hacer falta un tope por vencimiento, o uno en EM.
5. **Coste.** Cada extra suma 1–2 lotes por ticker y ciclo, a contracorriente de la feature 02.
6. **Gráfico.** El estilo, el color y las etiquetas de los mayores del 3.er vencimiento y siguientes, porque ya se usan la discontinua (1.º) y la punteada (2.º). También cómo caben en la leyenda y en las píldoras.
7. **Grabación y perfil.** `snapshot.expirations` y `majors` ya admiten N vencimientos, pero el 1.º y el 2.º tienen papeles fijos (barras, estilos). Hay que decidir cómo se marca cuál es extra.

## Tickets

1. [Vencimientos extra por regla](issues/01-vencimientos-extra-por-regla.md)
