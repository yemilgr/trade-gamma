# 02 — Burbujas en vivo del ticker cargado

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md), y los términos nuevos de la spec (**operación**, **grupo**, **lado**, **fuera de bolsa**, **burbuja**). Spec: [09 — Mapa de liquidez y burbujas](../spec.md): "Datos de IB", "Backend: liquidez" (grupos), "API" (mensaje `trades`) y "Frontend" (modelo, burbujas, tooltip).

## Qué construir

Con SPY cargado en vivo y el mercado abierto, aparecen burbujas sobre las velas en las operaciones grandes. Es el primer recorrido completo de la liquidez. Todavía sin grabar (al recargar, empiezan de cero), sin interruptor y sin avisos.

- **Flujo de liquidez del ticker:**
  - Se abre con el primer cliente de una acción o ETF, con el mercado abierto. Lo comparten todos sus clientes, y se cancela al irse el último.
  - Pide las operaciones (`reqTickByTickData` con `Last`) y lee el bid/ask de la línea de Level 1 del ticker (ticket 01), manteniéndola abierta mientras exista.
  - Un índice (`INDICES`) no pide nada. Con el mercado cerrado tampoco.
- **Grupos** (reglas de la spec):
  - Cada operación va al grupo de su segundo, su lado y su tipo de mercado. El grupo lleva su precio medio ponderado por volumen, su volumen en acciones y su número de operaciones.
  - Lado: `buy` si el precio es ≥ el ask, `sell` si es ≤ el bid, `mid` si está entre medias o todavía no hay bid/ask.
  - Fuera de bolsa, según la `exchange` que IB use para las operaciones comunicadas a un TRF: grupo aparte y sin lado (`null`).
  - Se ignoran las operaciones de tamaño 0 y las subastas de apertura y cierre, si IB las marca.
  - Un grupo se cierra cuando llega una operación de un segundo posterior, o como mucho un segundo después de que acabe el suyo.
- **Mensaje** `{"type": "trades", "symbol", "groups": [{"time", "side", "venue", "price", "volume", "prints"}]}` a los clientes del ticker, con los grupos que se acaban de cerrar. `time` en segundos Unix.
- **Modelo de liquidez** en el frontend (módulo puro nuevo, probado con vitest):
  - `bubbleThreshold`: el percentil 99 del volumen de los grupos de la sesión; `null` con menos de 200 grupos.
  - `bubbleRadius`: área ∝ volumen; el grupo más grande, 24 px de radio; nunca menos de 3 px.
  - `timeX`: la x de un instante, interpolada dentro de su vela; un instante sin vela, en la vela en curso.
- **Burbujas** (primitiva nueva):
  - Un círculo por grupo por encima del umbral, en su `timeX` y su precio medio, semitransparente, sobre las velas y recortado a la zona de las velas (fuera de la franja de las barras de GEX).
  - Colores con tokens del tema: verde `buy`, rojo `sell`, gris `mid`, y solo contorno gris fuera de bolsa.
  - Primero se dibujan las grandes. `bubbleAt(x, y)` hace el hit-test sobre lo último dibujado.
- **Tooltip** de una burbuja, desde `GexChart`, como el de las barras:
  - `10:42:17 ET · compra` (o `venta`, `entre bid y ask`, `fuera de bolsa`);
  - `12.400 acciones a 763,53`;
  - `9,47 M$ · 37 operaciones`.
- **Datos en `App`:**
  - Los grupos se guardan mientras el ticker está cargado en vivo.
  - Cambiar de ticker los vacía; cambiar de intervalo no.
  - Una sesión pasada no tiene burbujas todavía (ticket 05).

## Criterios de aceptación

- [x] `FakeIB` gana `reqTickByTickData` / `cancelTickByTickData`, con operaciones que mandan las pruebas (hora, precio, tamaño, bolsa y condiciones).
- [x] Pruebas por la API (`/ws`):
  - las operaciones del mismo segundo, lado y tipo de mercado salen como un grupo, con su precio medio ponderado, su volumen y su número de operaciones; las de otro segundo o lado, en otro grupo;
  - el lado: ≥ ask es `buy`, ≤ bid es `sell`, entre medias `mid`, sin bid/ask todavía `mid`;
  - una operación fuera de bolsa va en su propio grupo, sin lado;
  - una operación de tamaño 0 y una subasta marcada no entran en ningún grupo;
  - un grupo se cierra como mucho un segundo después de su segundo, sin más operaciones;
  - dos clientes del mismo ticker comparten una suscripción, y se cancela al irse el último;
  - un índice no pide operaciones; con el mercado cerrado no se pide nada.
- [x] Pruebas del modelo con vitest:
  - `bubbleThreshold`: el percentil 99, `null` con menos de 200 grupos, y que sube al llegar grupos más grandes;
  - `bubbleRadius`: tope de 24 px, mínimo de 3 px, y radio doble con 4 veces el volumen;
  - `timeX`: a mitad de vela y sin vela.
- [ ] Comprobado en el navegador con el mercado abierto, SPY en 1m y 5m: burbujas de los cuatro tipos, el tooltip, y que no entran en la franja de GEX. Si el mercado está cerrado, se anota en Comments como pendiente.
- [ ] Hechos 3, 4 y 6 de la spec (cómo llegan las operaciones fuera de bolsa, si las subastas vienen marcadas, cuánto se equivoca el lado), comprobados con TWS si se puede, con el resultado en Comments.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: el módulo en §7, el mensaje `trades` en §7.8 y las burbujas en §8.2;
  - `GLOSSARY.md`: operación, grupo, lado, fuera de bolsa y burbuja;
  - `CLAUDE.md`.
- [x] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

Hecho. Backend: `backend/src/liquidity.py` (`TradesStream`, grupos y lado), cableado en `Subscriptions` (`on_market`, un flujo por acción o ETF) y en el lifespan de `api.py`; `FakeIB` gana `reqTickByTickData` / `cancelTickByTickData` / `trade`, y `serve` / `db_path` pasan a `conftest.py`. Frontend: `liquidity.ts` (con vitest), `chart/bubblesPrimitive.ts`, `BubbleTooltip` y los grupos en `App`. Docs: SPEC §7.8, §7.10 (nuevo), §8.2 y §11.12, GLOSSARY y CLAUDE.md. `uv run pytest` (266), `npm run typecheck`, `npm run lint` y `npm test` pasan.

Pendiente (necesita TWS y el mercado abierto, no se ha hecho):
- Comprobación en el navegador, SPY en 1m y 5m: burbujas de los cuatro tipos, tooltip, y que no entran en la franja de GEX.
- Hechos 3, 4 y 6 de la spec: con qué `exchange` llegan las operaciones fuera de bolsa, si las subastas vienen marcadas y cuánto se equivoca el lado. Hasta entonces `OFF_EXCHANGES` (`{"D", "FINRA"}`) y `AUCTION_WORDS` («open», «clos», «auction») son suposiciones, anotadas en SPEC §11.12.
