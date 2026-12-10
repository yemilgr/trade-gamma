# 23 · Watchlist

Barra lateral derecha con la lista de tickers del usuario y su cotización en vivo, que se muestra y oculta con ⌥W. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Watchlist**, **Tickers grabados**). ADR: [0004](../../docs/adr/0004-watchlist-in-the-backend.md). Modelada sobre la de TradingView. Todo el texto de la UI en inglés (ADR 0001).

## Alcance

- **Una sola lista** para toda la app. Sin varias listas, secciones, ni detalle del símbolo, volumen o sparkline.
- **Columnas**: Symbol, Last, Chg, Chg%. Chg es el último menos el cierre del día anterior (`close` de Level 1); Chg% sobre ese cierre. `en-US`, 2 decimales, menos de verdad (`−`), `--positive` / `--negative` (cero sin color). Sin parpadeo.
- **Tope** de 30 símbolos; al llegar, aviso "Watchlist full".

## Barra

- A la derecha del área de gráficos, toda la altura bajo la barra superior; el drawer de cuenta queda bajo los gráficos solamente.
- Borde izquierdo arrastrable (también ← / → con él enfocado): ancho entero, mín. 180 px, máx. 40 % de la ventana; un valor guardado que ya no cabe se recorta al renderizar, no se reescribe.
- Abierta/cerrada y ancho en `localStorage` (`trade-gamma.watchlist`), campo a campo; cerrada por defecto.
- **⌥W / Alt+W** (`WATCHLIST` en `shortcut.ts`, por `event.code`: ⌥W escribe `∑`), sin efecto con un diálogo abierto. Botón en la barra superior, `title` `Watchlist · ⌥W`, `aria-pressed`, `aria-keyshortcuts`. Abrir no mueve el foco; entrar con Tab.
- Entra en la ayuda de atajos.

## Filas

- Click (o Enter) carga el ticker en el gráfico activo (`loadTicker(typedTicker(symbol))`, como el drawer de cuenta). La fila del ticker del gráfico activo queda resaltada. *(Ampliado: ⌘+clic enfoca o abre en su propio gráfico; `docs/SPEC.md` §8.1.)*
- ↑ / ↓ mueven la selección dentro de la lista; Delete / Backspace quita la fila seleccionada; "×" al pasar el ratón.
- Reordenar arrastrando; el orden se guarda.
- **"+"** abre el launcher en modo añadir (`/api/search`, `typedTicker`): elegir un resultado lo añade sin cargarlo. Un símbolo que `Contracts.underlying` no reconoce no se añade (404 `{"error"}`, el mismo mensaje que el launcher). Un símbolo repetido no se añade dos veces.
- Índices (SPX, NDX, RUT) se aceptan. Un 354 (no suscrito) deja Last y Chg en `--` con el tooltip "No market data subscription", sin afectar a las demás filas.

## Backend

- `Store`: tabla `watchlist` (symbol único, posición). `watchlist()`, `add_watchlist(symbol)`, `move_watchlist(symbol, position)`, `remove_watchlist(symbol)`. Símbolos `strip().upper()`.
- REST sin IB: `GET /api/watchlist`, `PUT /api/watchlist/{symbol}` (añade, o mueve con `?position=`), `DELETE /api/watchlist/{symbol}`. Añadir valida el ticker con IB (un 503 si IB no responde, y la lista no cambia).
- `/ws`: `{"type": "watch_watchlist"}` (la página, al abrir la barra) y `{"type": "unwatch_watchlist"}` (al cerrarla). Mientras alguien la mira, el backend mantiene una línea Level 1 por símbolo con `Subscriptions.hold_level_1` / `release_level_1` (comparte la del gráfico si existe; cerrada la barra, las libera). Las filas no cuentan en `active()`: no disparan ciclos de GEX ni de liquidez.
- Mensaje `watchlist` por `/ws` al empezar a mirar y a cada cambio de una cotización, como mucho uno por segundo: `quotes: [{symbol, last, prev_close, subscribed}]` (`null` en lo que IB no mandó). Fuera de horario, el último dato.
- IB caído: `interrupt()` reenvía lo último como `stale`; al volver, `resubscribe()` las líneas otra vez.

## Frontend

- `watchlist.ts` (puro, vitest): formatos de Last / Chg / Chg%, tono, `sortQuotes` por el orden de la lista, ancho acotado (`clampSidebarWidth`), lectura/guardado campo a campo, mover en la lista.
- `components/WatchlistSidebar.tsx`; `App` guarda la lista y las últimas cotizaciones, con una `WatchlistQueue` al estilo de `DrawingsQueue` ("watchlist not saved" mientras algo espera). IB caído: precios en gris y el aviso "stale: showing the last values heard". Backend caído: la última lista conocida se ve y los cambios se encolan.

## Fuera de alcance

Varias listas, secciones, importar/exportar, alertas, columnas configurables, parpadeo de precio y datos fuera de Last/Chg/Chg%.
