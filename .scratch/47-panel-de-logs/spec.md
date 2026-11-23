# Spec 47: panel de logs del backend

Status: implemented. ADR 0016.

## User stories

1. Como trader quiero abrir con Alt+D un panel lateral con los logs del backend, incluido DEBUG, para entender qué hace la app (IB, órdenes, GEX) sin mirar la terminal.
2. Quiero filtrar por nivel y por texto, pausar, copiar y limpiar.

## Decisions

- Panel a la derecha (como la watchlist), ancho ajustable, estado guardado (`logs`).
- Buffer en memoria de 2000 registros; DEBUG solo mientras el panel está abierto.
- Horas en ET de 24 h.

## Not verified

- Volumen de DEBUG con muchos tickers cargados (el panel conserva los últimos 2000).
- El atajo Alt+D en Windows/Linux.
