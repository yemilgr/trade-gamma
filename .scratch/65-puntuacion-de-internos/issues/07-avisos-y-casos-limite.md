# 07: Avisos y casos límite

**Qué construir:** los avisos del panel y de la cabecera: sin suscripción (`No internals from IB: market data subscription`), IB caído o TWS cerrado, mercado cerrado (`CLOSED`), sin ningún dato (`NO DATA`). Revisar los casos límite: abrir a media sesión, perder la conexión y volver, cambiar de mercado con el panel abierto, un festivo, un cierre anticipado a las 13:00 ET.

**Bloqueado por:** 05

**Status:** done

- [x] Cada aviso en el panel y el estado correspondiente en la cabecera.
- [x] Reconectar retoma el vivo sin duplicar minutos.
- [x] Cambiar de mercado recalcula la sesión una vez.
- [x] La sesión regular sale de las horas de mercado de IB (`market_hours`), no de 9:30–16:00 fijo, para los cierres anticipados.
