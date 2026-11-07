# 26 · Carga bajo demanda del GEX y la liquidez

Para gastar menos límites y datos de IB, la cadena de opciones del GEX y los trades y el libro de la liquidez se piden solo de los **tickers grabados** (`GEX_WATCHLIST`, `LIQ_WATCHLIST`) y de los **tickers cargados**: los que el usuario activa con un botón. Abrir un ticker ya no pide nada a IB. Decidido en una sesión de preguntas (ver `GLOSSARY.md`, "Ticker cargado").

## Comportamiento

- **Dos interruptores por ticker**, independientes: **Load GEX** y **Load liquidity**, en la leyenda de cada gráfico (arriba a la izquierda), siempre visibles. Activos pasan a **GEX on** / **Liquidity on** (`aria-pressed`); otro clic los apaga. Mientras llega la primera foto, "Loading…". En un índice no sale el de liquidez.
- **Activar GEX** mete el ticker en el ciclo (una foto cada `GEX_CYCLE_SECONDS`, grabada y enviada como `profile`) y toma una foto al momento. Fuera de horario: una sola foto congelada, grabada, si el ticker no tiene ninguna; si la tiene, no pide nada. **Desactivar** lo saca del ciclo; una foto en curso se cancela.
- **Activar liquidez** abre trades y libro como los de la `LIQ_WATCHLIST` (sin cliente, grabados, solo con el mercado abierto; con el mercado cerrado esperan a que abra). **Desactivar** los cierra.
- **Estado por ticker**, compartido por todos los gráficos y clientes, solo en la memoria del backend: se mantiene aunque se cierre la pestaña y se pierde al reiniciar. Se acepta con IB caído.
- **Tickers grabados**: aparecen como cargados, con el botón deshabilitado y el tooltip "Recorded ticker: always loaded".
- **Descargado** (ni cargado ni grabado): `GET /api/profile/{symbol}` sirve el último perfil grabado sin pedir nada a IB, o un 404 si no hay; el gráfico muestra lo grabado (sesiones y perfiles pasados, burbujas y mapa grabados) y no recibe `profile`, `trades` ni `book` en vivo. Los interruptores de mostrar niveles y burbujas no cambian.
- El tooltip del botón lista los tickers cargados (`2 tickers loaded: TSLA, NVDA`).

## API

- `PUT /api/loaded/{symbol}/{gex|liquidity}` y `DELETE` (204). 404 `{"error"}` si IB (conectado) no conoce el ticker; 409 para la liquidez de un índice; 422 si el tipo no es `gex` ni `liquidity`.
- `/ws`: mensaje `{type: "loaded", gex, liquidity, recorded_gex, recorded_liquidity}` (listas de símbolos) al conectar, en cada cambio y al cambiar `gex_watchlist` o `liq_watchlist`.

## Tickets

1. Backend: `Loaded`, ciclo y `/api/profile`, liquidez, API y `/ws`.
2. Frontend: mensaje `loaded`, botones en la leyenda, perfil no cargado.
