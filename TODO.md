# TODO: ideas para trading intradía

Ideas para desarrollar poco a poco. Orden sugerido por impacto sobre esfuerzo: 1, 2, 3 de "Prioridad alta" primero.

## Prioridad alta

- [ ] **Opening Range (ORH/ORL de 5, 15 y 30 min) y máximo/mínimo del premarket.**
  Indicadores nuevos junto a PDH/PDL (puros, testeables con vitest). Niveles muy operados en intradía que hoy no están.
- [ ] **Alertas sobre niveles.**
  Popup y sonido cuando el precio cruza el zero gamma, una pared del GEX, VWAP, ORH/ORL; cuando aparece una pared nueva en el libro; o cuando el RVOL supera 3×. Reutilizar el sistema de toasts.
- [ ] **Evolución del GEX durante el día.**
  Ya se graba un snapshot por ciclo: dibujar cómo se mueven el zero gamma y las paredes (call/put wall) a lo largo de la sesión. Añadir la parte del GEX que viene de 0DTE.

## Opciones

- [ ] **Skew e IV:** IV rank, skew call/put, put/call ratio y volumen/OI inusual por strike (la cadena ya se descarga).
- [ ] **Greeks de la cartera:** delta, theta y gamma netos de las posiciones abiertas, con simulador de P&L por precio.
- [ ] **Chequeo de IV antes de comprar:** en Buy Call / Buy Put, avisar si la IV está inflada, además de delta y spread.

## Ejecución y riesgo

- [ ] **Enviar la orden desde un dibujo Long/Short position:** botón "Place this" que cree el bracket con su entry, stop y target.
- [ ] **Tamaño por riesgo:** cantidad calculada desde la distancia al stop (p. ej. arriesgar el 0,5 % de la cuenta), no solo por presupuesto.
- [ ] **Stop a break-even y trailing stop** con un clic.
- [ ] **Diario de operaciones:** win rate, R medio y P&L por hora o por setup, a partir de la pestaña Summary.

## Contexto de mercado

- [ ] **Calendario económico y de resultados (earnings)** en la barra o el sidebar (hay datos vía FMP / TradingView).
- [ ] **Escáner del watchlist:** columnas con RVOL, gap %, distancia al zero gamma y fuerza relativa frente a SPY.
- [ ] **Franja de internals:** VIX y SPY/QQQ, con TICK y ADD si la suscripción los da.

## Otras ideas

- [ ] **Perfil de volumen de la sesión (POC, VAH, VAL) y VWAP anclado.**
- [ ] **Replay de sesión:** reproducir una sesión grabada (velas, GEX, burbujas y libro) para practicar.
