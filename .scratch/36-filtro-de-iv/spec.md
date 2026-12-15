# 36 · Filtro de IV inflado en Buy Call / Buy Put

Estado: implementado y aceptado en PAPER (2026-12-15).

Rechazar (o avisar de) la compra de una opción cuando la volatilidad implícita del subyacente está alta respecto a su propio historial, en vez de comparar solo entre los candidatos. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Presupuesto**, **Selección**, **Rechazo**); la selección actual está en spec 25 (ticket 04, `backend/src/options.py`). Cuentan ADR 0006 (las órdenes pasan por el camino del backend que aplica los límites) y 0001 (todo el texto de la UI en inglés). Términos nuevos para el glosario: **IV Rank**, **IV / HV**, **Filtro de IV**.

## Problema

Hoy `rank` puntúa la IV con `iv_min / iv` (20 % del puntaje): compara solo los candidatos de esa llamada. Si todos los contratos están caros, elige el menos caro y compra. No hay ningún rechazo por prima inflada, ni contra el historial del subyacente ni contra su volatilidad realizada.

## Alcance

- Un **Filtro de IV** a nivel de subyacente, aplicado a Buy Call y Buy Put antes de elegir contrato, con dos medidas opcionales: **IV Rank** y **IV / HV**.
- Desactivado por defecto: sin configurar, el comportamiento no cambia.
- **Fuera**: filtros por contrato (skew, IV de ese strike contra el ATM), cambiar los pesos de `rank`, percentil de IV (solo rank), IV de la expiración concreta, estructura de plazos, filtrar Open Long / Open Short de acciones, guardar el historial en SQLite.

## Medidas

Ambas se calculan sobre el subyacente con datos de IB:

- **IV Rank** = `(IV_actual − mín_1a) / (máx_1a − mín_1a)`, entre 0 y 1. El historial es `reqHistoricalDataAsync` con `whatToShow="OPTION_IMPLIED_VOLATILITY"`, barras diarias de 1 año (`useRTH=True`). `IV_actual` es el último cierre de esa serie. Si `máx = mín`, el rank es 0. El mínimo y el máximo no cuentan los días pasados de un único valor (apertura = máximo = mínimo = cierre), salvo que lo sean la mayoría: IB los da a veces falsos (ver *Lo que hizo IB*).
- **IV / HV** = `IV_actual / HV_actual`, con `HV` la última barra de `whatToShow="HISTORICAL_VOLATILITY"` (30 días, el cálculo de IB). Si `HV <= 0`, no hay medida.

Una medida sin datos es `None`. Un subyacente sin ninguna medida no tiene contexto (`IvContext` vacío).

## Reglas

- `OPT_MAX_IV_RANK` (0 a 1) y `OPT_MAX_IV_HV_RATIO` (mayor que 0): `None` (por defecto, sin configurar o no válido) desactiva esa medida, igual que `OPT_SL_PERCENT`.
- Se rechaza si **cualquiera** de las medidas activas supera su tope. Motivo en inglés, `Refused`: `SPY IV rank 82% > 70%: options are expensive; order not sent`, o `SPY IV / HV 1.9 > 1.5: ...`.
- **Sin datos** de una medida activa: no se rechaza por ella. La orden sigue y la vista previa avisa `IV rank unavailable` (el historial de IV puede faltar sin suscripción; mejor no bloquear por eso).
- El filtro corre en `_plan_option` tras `_candidates` y antes de `rank`. No se aplica cuando el usuario fija `con_id` (selección manual): ahí solo se **avisa**, en el aviso de la vista previa y en la respuesta de `chain()` (`iv_rank`, `iv_hv_ratio`, `iv_reject`), sin bloquear. La elección explícita de un contrato manda, como ya pasa con los filtros de `reject_reason`.
- No bloquea ni el Límite de pérdida diaria ni el Presupuesto; se evalúan después de ellos y solo añade un motivo de rechazo más.

## Caché

- `IvContext` por `conId` del subyacente, TTL de 1 hora (el historial diario cambia poco). Se vacía al reconectar a IB, como las otras cachés del backend.
- Las peticiones van por `answers.answered` (30 s) y no comparten línea de mercado con otros consumidores (son históricos, no `reqMktData`).
- Dos órdenes simultáneas del mismo subyacente comparten una sola petición en vuelo.

## Módulos

- `backend/src/iv_context.py` (nuevo): `IvContext(rank, ratio, iv, hv)`, `IvHistory.of(underlying)` con la caché y las peticiones. Puro salvo por el IB que recibe; testeable contra el `ib_async.IB` falso.
- `backend/src/options.py`: `Criteria` gana `max_iv_rank` y `max_iv_hv_ratio`; función pura `reject_context(ctx, criteria) -> str | None`. `rank` y `reject_reason` no cambian.
- `backend/src/config.py` / `settings.py`: los dos campos nuevos (`float | None`), en `FIELDS` como los otros `opt_*`; rango validado (rank en 0–1, ratio mayor que 0); `null` es un override válido que desactiva.
- `backend/src/orders.py`: `_plan_option` y `chain()` piden el contexto y aplican `reject_context`.
- `backend/.env.example`: `# OPT_MAX_IV_RANK=0.70`, `# OPT_MAX_IV_HV_RATIO=1.5`.
- Frontend: los dos campos en la sección de opciones de la página de ajustes; la vista previa de Buy Call / Buy Put muestra IV Rank e IV / HV cuando hay, y el aviso si no los hay. Texto en inglés.

## Suposiciones a comprobar en PAPER

Como los códigos de error del ADR 0006, hasta comprobarlo con TWS: que `OPTION_IMPLIED_VOLATILITY` y `HISTORICAL_VOLATILITY` devuelven barras diarias para ETFs, acciones **e índices** (SPX, NDX) con la cuenta del usuario; que no cuentan contra el límite de peticiones históricas de forma que moleste a `candles.py`; qué código de error da IB cuando falta la suscripción; y que los umbrales por defecto sugeridos (0.70 y 1.5) son razonables. Un IV Rank anual dice poco en 0DTE: si la práctica lo confirma, el tope de IV / HV es la medida a usar ahí.

### Lo que hizo IB (2026-12-15, PAPER)

- Las dos series llegan como barras diarias para ETF, acciones e índices (SPX, NDX y RUT), y no retrasan las velas.
- IV y HV cuadran con los datos en vivo de IBKR. La última HV es la del cierre anterior.
- IB da a veces un día con un valor suelto y falso (QQQ, 30 nov: 125.9 % entre días de 24–33 %), que falsea el IV Rank mientras esté en el año: 12 % en lugar de 53 %. Corregido: esos días, con un único valor, no cuentan.
- El código de error sin la suscripción no se ha visto: la cuenta la tiene. Detalle en el [ticket 05](issues/05-docs-and-paper-check.md).

## Tickets

1. `IvContext` y su caché en el backend, con tests.
2. `Criteria`, `reject_context`, ajustes y `.env.example`.
3. Aplicar el filtro en `_plan_option` y el aviso en `chain()`.
4. Campos de ajustes y vista previa en el frontend.
5. Documentación (`docs/ARCHITECTURE.md`, `GLOSSARY.md`, `CLAUDE.md`) y comprobación en PAPER.
