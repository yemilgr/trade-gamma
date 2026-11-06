# 24 · Ajustes

Ventana de ajustes del sistema, abierta con ⌘, , cuyos valores (**anulaciones**) prevalecen sobre los del entorno del backend. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Ajustes**, **Valor del entorno**, **Anulación**, **Tickers grabados**). ADR: [0005](../../docs/adr/0005-settings-in-the-browser.md). Todo el texto de la UI en inglés (ADR 0001).

## Alcance

- Solo los ajustes que hoy salen de `.env` / el entorno (`backend/src/config.py`). Las preferencias de interfaz (tema, layout, capas, intervalo, barra lateral, drawer de cuenta) siguen en sus menús y sus claves de `localStorage`.
- **Fuera de la ventana**: `API_PORT` (la página lo necesita para alcanzar el backend; en TradeKit define el origen del `localStorage`) y `GEX_DB_PATH` (movería las grabaciones bajo los streams en marcha). Siguen siendo solo del entorno.

## Ventana

- Diálogo modal sobre `components/DialogBackdrop.tsx`, como el launcher y la ayuda de atajos. **⌘, / Ctrl+,** (`SETTINGS` en `shortcut.ts`, por `event.key === ','`; `preventDefault` para que el navegador no abra el suyo); abrirla cierra los demás diálogos y cualquiera de ellos la cierra. Botón en la barra superior (`title` `Settings · ⌘,`, `aria-keyshortcuts`). Entra en la ayuda de atajos.
- Navegación por secciones en una columna a la izquierda del diálogo; un campo por fila: etiqueta, control, valor del entorno como placeholder, botón **Reset** (visible solo con anulación) y, bajo el campo, una nota gris de cuándo surte efecto.
- **Save** guarda y cierra; **Cancel**, Escape o un click fuera descartan. Nada se aplica mientras se edita. **Save** deshabilitado con algún campo inválido (el error bajo el campo).
- Aviso fijo al pie: "Saved in this browser. The backend uses it while this page is connected."

## Secciones y campos

| Sección | Campo (variable) | Rango | Efecto |
| --- | --- | --- | --- |
| Connection | IB host (`IB_HOST`) | texto no vacío | reconecta a IB |
| | Client ID (`IB_CLIENT_ID`) | entero 0–999999 | reconecta a IB |
| GEX recording | Recorded tickers (`GEX_WATCHLIST`) | lista, máx. 30 | desde el siguiente ciclo |
| | Cycle seconds (`GEX_CYCLE_SECONDS`) | 10–3600 | desde el siguiente ciclo |
| | Batch size (`GEX_BATCH_SIZE`) | entero 1–100 | desde el siguiente ciclo |
| | Batch timeout (`GEX_BATCH_TIMEOUT`) | 0.5–30 s | desde el siguiente ciclo |
| | Expected-move multiple (`GEX_EM_MULTIPLE`) | 0.5–5 | desde el siguiente ciclo |
| | Strike window % (`GEX_STRIKE_WINDOW_PCT`) | 0.5–20 | desde el siguiente ciclo |
| Liquidity | Recorded tickers (`LIQ_WATCHLIST`) | lista, máx. 30 | desde la siguiente apertura de mercado |
| | Depth rows (`LIQ_DEPTH_ROWS`) | entero 1–50 | desde la siguiente apertura de mercado |
| | Sample seconds (`LIQ_SAMPLE_SECONDS`) | 0.5–60 | desde la siguiente apertura de mercado |
| Candles | History sessions (`CANDLE_HISTORY_SESSIONS`) | entero 1–60 | desde la siguiente carga |
| Logging | Log level (`LOG_LEVEL`) | DEBUG, INFO, WARNING, ERROR | al instante |

- Las watchlists son texto separado por comas, en mayúsculas, sin repetidos y recortado; no se validan contra IB (un ticker desconocido da su WARNING de siempre y se omite). Vacío es una anulación válida ("ninguno"), distinta de no tener anulación.
- Batch size: las 100 líneas de IB se comparten con TWS y trade-kit; 80 por defecto. Depth rows: 50 es lo máximo que IB da sin cortar (SPEC §11.14).
- **Por verificar con TWS**: el tope de 60 sesiones de historia (solo `20 D` está comprobado, SPEC §11.9).
- Un valor del entorno fuera de rango sigue funcionando como hoy; solo se validan las anulaciones.

## Guardado y envío

- `localStorage` `trade-gamma.settings`, `version: 1`, solo las anulaciones, leídas campo a campo (un campo ilegible o fuera de rango se descarta, el resto se conserva); sin él, ninguna.
- La página envía el conjunto entero con `PUT /api/settings` al conectar el `/ws` (aunque esté vacío) y al guardar. Reemplaza el anterior; gana la última página que conectó o guardó.
- Sin backend: **Save** guarda igual; la barra superior muestra "settings not applied" y la página reenvía al reconectar. Un 422 no guarda nada y muestra el error bajo el campo.
- La ventana pide `GET /api/settings` al abrirse; sin respuesta, se abre con las anulaciones guardadas y los valores del entorno en `--`.

## Backend

- `GET /api/settings` → `{env, effective}` (los 11 ajustes de la tabla: `env` de `Config.from_env`, `effective` con las anulaciones). `PUT /api/settings` con el conjunto de anulaciones: valida los rangos (422 `{"error", "field"}`), reemplaza el conjunto, lo aplica y responde 204. Un campo desconocido o `API_PORT` / `GEX_DB_PATH` son un 422. Sin IB ni almacenamiento: nada se escribe en disco.
- La `Config` efectiva se reconstruye en memoria; quien la usa la lee de ahí en el momento indicado por la tabla (`Scheduler` por ciclo, `Chain` por foto, `Subscriptions` al abrir streams y `CandleCache` por carga). IB host o client ID nuevos piden a `IBConnection` reconectar; si no conecta, la anulación se queda y el backend reintenta con su espera habitual (el botón Reconnect sigue valiendo). `LOG_LEVEL` cambia el nivel del logger al instante.
- Sin página conectada rige solo el entorno.

## Frontend

- `settings.ts` (puro, vitest): `SETTINGS` (la tabla: sección, campo, tipo, rango, efecto), `parseSetting` / validación, normalización de las watchlists, lectura y guardado campo a campo, `effectiveOf(env, overrides)`, el resumen de lo no aplicado.
- `components/SettingsDialog.tsx`; `App` guarda las anulaciones (`loadSettings` / `saveSettings`), las envía con una cola al estilo de `DrawingsQueue` ("settings not applied" mientras algo espera) y las reenvía al conectar el `/ws`.

## Fuera de alcance

Una sección de apariencia, persistir en el backend, `API_PORT` y `GEX_DB_PATH`, ajustes por gráfico, importar / exportar, y un historial de cambios.
