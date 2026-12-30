# 82 · Curva de rendimiento del Diario de operaciones

Status: implemented; pending a check with the real account in PAPER

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Diario de operaciones**, **Curva de rendimiento**, **Capital inicial**, **Movimiento de capital**, **Índice de referencia**). ADR nuevo: [0041](../../docs/adr/0041-the-journal-keeps-the-capital-the-user-enters.md). Sigue a las specs [77](../77-diario-de-operaciones/spec.md) y [78](../78-calendario-del-diario/spec.md). Todo el texto de la UI, en inglés (ADR 0001).

## Problema

El diario da cifras sueltas y un mes de días, pero no cómo ha ido el resultado con el tiempo, ni si rinde más que dejar el mismo dinero en el S&P 500 o el Nasdaq.

## Solución

Decisiones acordadas con el usuario (2026-12-30), salvo lo que dice «Por defecto», más abajo.

### Vista

1. **Sitio**: tercera vista del diálogo `Trading journal`, `List | Calendar | Performance`. Debajo del gráfico, las cifras, las tablas por hora y por setup y la lista de siempre, limitadas a lo filtrado.
2. **Periodos**: `1W`, `1M`, `3M`, `YTD` y `All` (al principio), hacia atrás desde hoy. Todas las curvas empiezan en 0 al principio del periodo. Sin `Today` ni fechas a medida.
3. **Filtros** combinables: el de instrumentos, que ya existe, y solo en esta vista ticker, dirección (`Long` / `Short`, la de `betOf`: una put comprada es corta) y setup (`E1`–`E4`, `No setup`, `Not checked`).
4. **Unidad**: `% | $` para todas las curvas; `%` al principio. Sin curva en R.
5. **Índices**: `S&P 500 (SPY)` y `Nasdaq-100 (QQQ)`, cada uno con su botón: uno, los dos o ninguno. Solo precio, sin dividendos.
6. **Ratón**: un cuadro con la fecha, el P&L del día, el acumulado y el de cada índice. El clic no hace nada.
7. **Comparación**: una tabla con una fila `You` y otra por índice visible: `Return`, `Max drawdown` y `vs. you` (en puntos). El drawdown, entre cierres diarios y desde el máximo del periodo, con su inicio incluido; el propio lleva la nota `Closed trades only`. No se sombrea en el gráfico.
8. **Se recuerda** la vista, la unidad y los índices visibles (estado guardado, clave `journal`); no el periodo ni los filtros.

### Cálculo

9. **La curva** es el P&L neto realizado de los trades cerrados, un punto por día ET de cierre, como el calendario; los días sin cierres, en plano. Lo que sigue abierto no está. Las `Incomplete` quedan fuera, con el aviso que ya existe; las `Entry unknown` cuentan.
10. **Capital de un día**: Capital inicial + Movimientos hasta ese día, incluido + P&L realizado de **toda** la cuenta en los días anteriores. Un Movimiento cuenta desde el inicio de su fecha, sea depósito o retirada.
11. **En `%`**: cada día rinde `P&L del día ÷ capital del día`, y los días del periodo se encadenan: `∏(1 + r) − 1`. Con 10.000 $, +1.000 $, un depósito de 9.000 $ y −1.000 $: `1,10 × 0,95 − 1 = +4,5 %`.
12. **En `$`**: la suma del P&L.
13. **Con filtros**, el P&L del día es el filtrado y el capital sigue siendo el de toda la cuenta. En `$` los grupos suman el total; en `%`, solo aproximadamente. Con un filtro activo sale `Filtered trades over the whole account's capital`.
14. **Índice en `%`**: su cierre frente al cierre anterior al primer día del periodo.
15. **Índice en `$`**: lo que ganaría el mismo dinero en las mismas fechas. Empieza con el capital del principio del periodo; cada depósito compra al cierre anterior a su fecha y cada retirada vende. Se dibuja el valor menos lo aportado. Puede ganar a la cuenta en `$` y perder en `%`, o al revés.
16. **Días que no coinciden**: un cierre en un día sin sesión (un futuro el domingo) va en su fecha, y el índice repite su último cierre. Hoy el índice usa lo último de su vela diaria, pedido al abrir la vista y con cada trade que se cierra; sin streaming.
17. **Capital de 0 o menos**: la curva `%` se corta ese día, con `Capital is zero or less from Mar 12: check your withdrawals`. La de `$` sigue entera.

### Capital

18. **A mano**: la API de TWS no da el historial de depósitos y retiradas. El botón `Capital` de la vista abre el Capital inicial y la lista de Movimientos (fecha, `Deposit` / `Withdrawal`, importe), editables y borrables. Fechas desde el primer día del diario hasta hoy; sin notas.
19. **Sin Capital inicial** se ve la curva propia en `$`, sin índices ni `%`, y el campo relleno con una propuesta: liquidación neta − P&L del diario − P&L abierto. No se guarda hasta que el usuario la confirma. Si falta alguno de esos datos, el campo va vacío.
20. **Se guarda** en el backend por cuenta, no en el estado guardado de la página (ADR 0041).

### Errores

21. Si un índice no se puede cargar, la curva propia se ve igual, con `SPY could not be loaded` y `Retry`, uno por índice.

### Por defecto

No se preguntaron; el usuario puede cambiarlos al revisar esta spec:

- Los dos índices, visibles la primera vez.
- Un periodo que empieza antes que el diario empieza el primer día del diario: el de su primera ejecución.
- La tabla de comparación va siempre en `%`, aunque el gráfico esté en `$`, y sin Capital inicial no sale. `vs. you` es el índice menos la cuenta: SPY +5 % y la cuenta +8 % da `−3.00 pts`.
- Si las retiradas superan lo que valdría el índice, su línea en `$` se corta ese día.
- Importes mayores que cero; el Capital inicial, también.

## Fuera

Importar operaciones anteriores al diario (Flex Queries), P&L abierto, saldos leídos de IB, intereses, dividendos, cuotas de datos y cambio de divisa, el Nasdaq Composite y otros índices, curva en R, fechas a medida y drawdown sombreado.

El diario empieza al instalarse, así que la curva tardará semanas en decir algo.

## Construcción

- **Modelo**: puro y con tests, en `frontend/src/performanceCurve.ts`: periodos, filtros, capital por día, las curvas en `%` y `$`, las del índice y el drawdown. Reutiliza `tradesOfKind`, `closeDate`, `figuresOf` y `betOf`.
- **Vista**: `components/JournalPerformance.tsx`, con Lightweight Charts, como `chart/misChart.ts`; los colores, de los temas. `JOURNAL_VIEWS` y `loadJournalView` ganan la vista, la unidad y los índices.
- **Capital**: una tabla nueva junto a las `journal_*` de `store.py`, `journal_capital`, con una fila por cuenta, y `GET` y `PUT /api/trading-journal/capital`, que se guarda entero y da también el primer día del diario y la propuesta. El backend valida fechas e importes. Un cambio avisa a las demás páginas, como los del diario.
- **Velas**: `GET /api/candles/{symbol}/daily` da cerca de un año; lo anterior, por `before` en `1d`. El índice necesita el cierre anterior al primer día.

## Pruebas

- El ejemplo del punto 11, también con el depósito en un día sin trades y con dos Movimientos el mismo día.
- La base de `1M` incluye el P&L y los Movimientos anteriores, también los de trades que el filtro deja fuera.
- Sin Movimientos ni filtros, el `%` es el P&L entre el capital del principio del periodo.
- El índice en `$` con un depósito a mitad del periodo; un cierre en domingo; el corte por capital de 0 o menos.
- En `$`, las curvas de Shares, Options y Futures suman la de `All`.
- PAPER y LIVE no comparten capital. Una fecha futura o anterior al diario se rechaza.
