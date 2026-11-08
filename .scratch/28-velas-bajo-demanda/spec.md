# 28 — Velas bajo demanda hacia la izquierda

Fecha: 2026-11-08 · Status: resolved

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md) (**tramo anterior**, **historia**, **caché de velas**, **cobertura**, **gráfico**, **intervalo**). Sin ADR: se puede revertir sin coste y no cambia el modelo de datos (la cobertura ya no guarda su inicio). Los textos de la UI van en inglés ([ADR 0001](../../docs/adr/0001-ui-in-english.md)). Origen: `TODO.md`, sección Gráfico.

## Problema

El historial de cada carga es fijo (`CANDLE_HISTORY_SESSIONS`, 20 sesiones). Para ver más atrás hay que subir el ajuste, que afecta a todos los gráficos y recarga todo; el trader que estudia un nivel o una media larga (SMA 200) se queda sin velas a la izquierda.

## Solución

Al desplazarse a la izquierda hasta el borde de lo cargado, el gráfico pide al backend el **tramo anterior** (`CANDLE_HISTORY_SESSIONS` sesiones, como la carga inicial) y lo antepone sin mover la vista. El backend lo sirve de la caché si ya lo tiene y, si no, lo pide a IB y lo guarda, de modo que la próxima vez no hace falta IB. La carga inicial sigue siendo la **historia** de siempre.

## Historias de usuario

1. Como trader, quiero seguir desplazándome a la izquierda y que aparezcan más velas, para estudiar días anteriores sin cambiar ningún ajuste.
2. Como trader, quiero que la vista no salte al llegar el tramo, para seguir mirando las mismas velas.
3. Como trader, quiero ver `loading earlier candles…` en la leyenda mientras llega, para saber que no está colgado.
4. Como trader, quiero que lo cargado se guarde, para no esperar a IB la próxima vez que llegue ahí.
5. Como trader, quiero que no se pida nada más cuando IB ya no tiene más historia, para no ver peticiones inútiles.
6. Como trader, quiero que funcione también en una sesión pasada, para estudiar más atrás desde ella.
7. Como trader, quiero que las medias (SMA 200) y el RVOL se recalculen con las velas nuevas, para que mejoren hacia atrás.
8. Como trader, quiero que con IB caído se sirva lo que la caché tenga, para seguir mirando atrás sin conexión.
9. Como trader, quiero un aviso discreto, `couldn't load earlier candles`, si IB falla, sin popup, y que se reintente al volver al borde.
10. Como trader, quiero que cambiar de ticker, intervalo o sesión vuelva a la historia normal, para no arrastrar velas de otra vista.
11. Como trader, quiero que cada gráfico tenga sus propias velas anteriores, para que dos gráficos del mismo ticker no se estorben.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Tramos de `CANDLE_HISTORY_SESSIONS` sesiones (20 por defecto; antes, 10 fijas) | Un tramo grande o por tiempo | Una petición razonable también a 1m; el tope lo pone IB |
| Sin tope propio de tamaño | Máximo de sesiones en la caché | SQLite aguanta años de 5m; el límite real es el de IB |
| `CANDLE_HISTORY_SESSIONS` sigue siendo la carga inicial | Sustituirlo por el scroll | Predecible; el ajuste y el glosario no cambian |
| Lo cargado de más vive solo en el gráfico | Subir la historia de todos | Recargar vuelve a 20 aunque la caché tenga más |
| "No hay más" en memoria del gráfico | Guardarlo en el `Store` | Un fallo transitorio no debe quedar para siempre; recargar lo reintenta una vez |
| Parámetro `before` en `/api/candles` | Endpoint nuevo | Mismo recurso, mismas reglas de intervalo y ticker |

### Backend

- `GET /api/candles/{symbol}?interval=&before=<Unix s>`: las velas de las `CANDLE_HISTORY_SESSIONS` sesiones anteriores a la sesión (fecha ET) de `before`, sin incluirla, en orden de tiempo. Lista vacía = no hay más. Con `before`, `date` se ignora. `before` no entero o negativo: 422.
- `CandleCache.earlier(symbol, interval, before)`: primero lo que el `Store` tiene antes de `before`; si faltan sesiones, las pide a IB (`endDateTime` = cierre de la sesión anterior a la primera cacheada, `useRTH`, "N D", N sesiones) y las guarda con `Store.save_candles` **sin mover la cobertura** (ya llega hasta ahora; el inicio es `min(session_date)`). Contiguas a la primera cacheada, así que no hay huecos. Menos sesiones de las pedidas, o ninguna, es el límite de IB.
- Comparte la petición única por (ticker, intervalo) de `_fetching`; la respuesta de IB vacía o con error es `ConnectionError`.
- Con IB caído (`ib.isConnected()` falso) sirve solo la caché, sin error si no tiene nada (lista vacía **no** significa "no hay más" para el gráfico: ver abajo). Un fallo de IB es un WARNING.
- Para distinguir "no hay más" de "IB caído o falló": respuesta 200 con las velas, `X-Candles-End: true` cuando IB dijo que no hay más y `false` si no se pudo preguntar. Un error de IB es 503 como el resto.

### Frontend

- Modelo puro en `earlier.ts` (vitest): `needsEarlier(range, firstIndex, threshold = 50)`, `prepend(loaded, earlier)` (por `time`, sin repetir, en orden) y `shiftRange(range, added)` (el rango visible desplazado por las velas añadidas).
- `ChartView` guarda las velas anteriores de su gráfico (`earlier`, `exhausted`, `loadingEarlier`, `earlierFailed`), vacías al cambiar ticker, intervalo o sesión; la serie que ve `GexChart` es `prepend(loaded, earlier)`. Una petición a la vez. Un tramo recibido que llega tarde (otro ticker ya pedido) se descarta.
- `GexChart` avisa del rango visible (`subscribeVisibleLogicalRangeChange`) con `needsEarlier` y, al recibir el tramo, compensa el rango con `shiftRange`: sin `resetView`, sin ajustar a la última sesión (hoy ocurre en cada carga) y sin tocar la escala de precios.
- `placeCandleTimes` (burbujas, mapa, dibujos, líneas de sesión) y `IndicatorsPrimitive.setCandles` reciben la serie completa; los indicadores se recalculan solos (los de la última sesión no cambian).
- La leyenda (`Legend.tsx`) muestra `loading earlier candles…` y `couldn't load earlier candles` (sin toast). `fetchCandles` en `api.ts` admite `before` y devuelve también el fin.

## Decisiones de pruebas

- Una buena prueba comprueba el comportamiento externo (qué velas y qué fin salen de una caché y un IB falso), no el orden de las llamadas.
- **Seam: `CandleCache`** en `tests/` con el `FakeIB` de `conftest.py`: tramo ya cacheado (no pide a IB); tramo que falta (pide, guarda y deja la cobertura igual; queda contiguo); IB con menos sesiones o vacío (fin); IB caído (sirve caché, sin fin); `before` en un fin de semana o festivo; una petición a la vez compartida.
- **API:** `before` inválido (422), `date` ignorado, cabecera `X-Candles-End`.
- **Seam: `earlier.ts`** en `earlier.test.ts` (vitest): `needsEarlier` en el umbral, `prepend` sin duplicados ni desorden, `shiftRange`.
- La compensación de la vista, la leyenda y el comportamiento en una sesión pasada se comprueban a mano con `/run`.

## Fuera de alcance

- Velas del premarket (otro ticket: `useRTH=False`).
- Cargar hacia la derecha (el futuro lo ponen las velas en vivo).
- Subir la historia inicial o quitar el ajuste `CANDLE_HISTORY_SESSIONS`.
- Un tope de tamaño de la caché o limpiarla.

## Notas

- Al terminar, actualizar `CLAUDE.md` (`candles.py`, `store.py`, `api.py`, `ChartView`, `GexChart`, `Legend`), `docs/SPEC.md` si habla de la historia, y quitar la entrada de `TODO.md`.
