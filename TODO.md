# TODO: ideas para trading intradía

Ideas para desarrollar poco a poco. Orden sugerido por impacto sobre esfuerzo: 1, 2, 3 de "Prioridad alta" primero.

## Prioridad alta

- [x] **Opening Range (ORH/ORL de 5, 15 y 30 min) y máximo/mínimo del premarket.**
  Indicadores nuevos junto a PDH/PDL (puros, testeables con vitest). Niveles muy operados en intradía que hoy no están. Las velas del premarket ya se dibujan (spec 30: ajuste `premarket_candles`, Alt+Shift+E, franja de fondo); falta el máximo/mínimo del premarket como niveles.
- [x] **Alertas sobre niveles.**
  Popup y sonido cuando el precio cruza el zero gamma, una pared del GEX, VWAP, ORH/ORL; cuando aparece una pared nueva en el libro; o cuando el RVOL supera 2×. Reutilizar el sistema de toasts. Especificado en `.scratch/56-alertas-sobre-niveles/` (spec 56, ADR 0023).
- [ ] **Evolución del GEX durante el día.**
  Ya se graba un snapshot por ciclo: dibujar cómo se mueven el zero gamma y las paredes (call/put wall) a lo largo de la sesión. Añadir la parte del GEX que viene de 0DTE.

## Opciones

- [x] **Gamma neto y Net GEX.** (hecho: en el menú **gex**, en $ por 1 % como las barras, total y por vencimiento; falta verlo a lo largo del día, en "Evolución del GEX")
  Calcular el GEX total del snapshot (suma con signo de call GEX menos put GEX de todos los strikes, por expiración y acumulado) y el gamma neto del mercado, y mostrarlos como cifras en el menú **gex** o en la leyenda del gráfico (`Net GEX +$2.1B`, positivo o negativo con su color), para saber de un vistazo si el régimen es de gamma positivo (dealers estabilizan) o negativo (amplifican). Puro en`gex.py` sobre `models.Snapshot`, como las barras y el zero gamma, así que las grabaciones también lo tendrían; a decidir: unidades ($ por 1 % de movimiento, como las barras), si incluye las dos expiraciones o solo la 1.ª, y verlo a lo largo del día junto a la "Evolución del GEX".
- [ ] **Skew e IV:** IV rank, skew call/put, put/call ratio y volumen/OI inusual por strike (la cadena ya se descarga).
- [ ] **Greeks de la cartera:** delta, theta y gamma netos de las posiciones abiertas, con simulador de P&L por precio.
- [ ] **Vanna y charm:** exposición por strike, como las barras del GEX; interesa sobre todo en 0DTE. Después de la "Evolución del GEX".
- [x] **Chequeo de IV antes de comprar:** en Buy Call / Buy Put, avisar si la IV está inflada, además de delta y spread. Hecho como el Filtro de IV (IV Rank e IV / HV, spec 36). Comprobado en PAPER.

## Ejecución y riesgo

- [x] **Enviar la orden desde un dibujo Long/Short position:** botón "Place this" que cree el bracket con su entry, stop y target.
- [x] **Tamaño por riesgo:** cantidad calculada desde la distancia al stop (p. ej. arriesgar el 0,5 % de la cuenta), no solo por presupuesto. Hecho para acciones (spec 51: `Risk %` y Stop price en el diálogo); falta comprobarlo en PAPER (ticket 04). Las opciones irán en su propia spec.
- [x] **Stop a break-even y trailing stop** con un clic.
- [x] **Órdenes de protección desde el gráfico:** stop, take profit limit o trail con un atajo y un clic (spec 37). Comprobado en PAPER.
- [x] **Grupo OCA de las órdenes de protección:** IB rechaza (10327) meter en un grupo una orden viva, así que un stop y un take profit sueltos no conviven; las órdenes nacen agrupadas y la compañera sin grupo se sustituye (spec 38, ADR 0017). Comprobado en PAPER.
- [x] **Cancelar una orden de protección** desde su pastilla en el gráfico (una ×); hoy un `STP` suelto se cancela desde TWS.
- [x] **Diario de operaciones:** win rate, R medio y P&L por hora o por setup, a partir de la pestaña Summary. (spec 77, ADR 0038; falta comprobarlo en PAPER)
- [x] **Freno anti-tilt:** una pausa tras N pérdidas seguidas o un máximo de Aperturas al día, que complemente el Límite de pérdida diaria. La regla va en el backend, como las demás (ADR 0006), y nunca frena un Cierre. (spec 80, ADR 0040; falta comprobarlo en PAPER)

## Contexto de mercado

- [ ] **Calendario económico y de resultados (earnings)** en la barra o el sidebar (hay datos vía FMP / TradingView).
- [ ] **Escáner del watchlist:** columnas con RVOL, gap %, distancia al zero gamma y fuerza relativa frente a SPY.
- [ ] **Franja de internals:** los market internals (spec 43) se quitaron de la app (nov 2026) porque ralentizaban el gráfico; si vuelven, que no recalculen todos los indicadores en cada tick. El MIS (spec 65) ya trae los datos, por minuto y sin ese coste: la franja sería otra forma de enseñarlos.

## Gráfico

- [ ] **Velas del after-hours (16:00–20:00 ET).**
  Como el premarket (spec 30): una franja de fondo propia y un ajuste con su shortcut. Spec 30 descarta en el backend las velas de ≥16:00 ET, tanto en la historia como en el stream. Habría que decidir si va en el mismo ajuste que el premarket o en uno aparte, y si la caché distingue las dos sesiones (`premarket` pasaría a una columna de sesión). Mismas reglas de intervalo, y sigue fuera de los indicadores.

## Indicadores

- [wontfix] **Internos del mercado (market internals) como indicador del gráfico.** (spec 43 y 46, hechos y quitados en nov 2026: con los cuatro lanes la app iba lenta y no compensaba. Vuelven resumidos en un score, el MIS: spec 65.)
  Panel bajo las velas (como el histograma de RVOL) con $TICK, $ADD, $VOLD y $TRIN de NYSE, más VIX. Interpretación: TICK sostenido por encima de +600 o por debajo de −600 marca tendencia del día; ADD y VOLD confirman la amplitud; divergencias frente a SPY avisan de agotamiento. Líneas de referencia en 0 y ±600 y color por tramo.
  Comprobar primero con IB qué suscripciones entregan estos índices (si no, calcular una aproximación desde el watchlist). Relacionado con la "Franja de internals" de Contexto de mercado: la franja sería el resumen y este indicador el detalle sobre el tiempo.
- [x] **ATR visual (niveles de ATR sobre el cierre anterior).** (spec 29)
  Línea del cierre del día anterior como ancla y, a partir de ella, niveles por porcentaje del ATR (p. ej. 25 %, 50 %, 75 %, 100 %) hacia arriba y hacia abajo, hasta +1 ATR y −1 ATR. Sirve para ver cuánto del rango diario típico lleva recorrido el precio y dónde se agota. Puntos a decidir: ATR de 14 sesiones diarias (necesita velas diarias, no solo las 20 sesiones del caché intradía); línea del cierre y niveles con etiqueta en el eje (`PC`, `+50%`, `−1 ATR`); porcentajes configurables; compararlo con el expected move de las opciones, que ya se dibuja.
- [ ] **VWAP anclado y perfil de volumen (POC, VAH, VAL)** como indicadores (ver Otras ideas).

## Otras ideas

- [x] **Replay de sesión:** reproducir una sesión grabada (velas, GEX, burbujas y libro) para practicar. (spec 64; solo reproducción: las órdenes simuladas quedan pendientes)
- [ ] **Órdenes simuladas en el replay:** abrir y cerrar sobre la sesión reproducida, con su P&L, para practicar sin enviar nada a IB. La spec 64 las dejó fuera.
- [ ] **Estadísticas de los niveles:** con las fotos y velas grabadas, medir cuántas veces el precio rebota o rompe en un nivel mayor, y qué rango hace por encima y por debajo del zero gamma. A mediados de diciembre de 2026 había unas 35 sesiones de SPY y de QQQ: orientativo, no concluyente. A decidir: qué cuenta como rebote y como ruptura.
