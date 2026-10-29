# 01 — Intervalos nuevos, elegidos en el desplegable

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**, **caché de velas**, **historia**). Spec: [11 — Intervalo por teclado](../spec.md): "Intervalos", "Backend" y "Frontend" (modelo del intervalo, barra superior). Relacionado: `docs/SPEC.md` §7.6, §7.7, §7.8 y §8.1.

## Qué construir

Que las velas puedan ser de cualquiera de los 12 intervalos: 1, 2, 3, 5, 10, 15, 20 y 30 minutos, y 1, 2, 3 y 4 horas. Se eligen en un desplegable de la barra superior, en vivo y en una sesión pasada, y se sirven desde la caché igual que los de hoy.

- **Backend:** los intervalos nuevos, con su tamaño de barra de IB (`2 mins`… `1 hour`… `4 hours`) y su duración. La API y `/ws` los aceptan; uno desconocido sigue siendo el error de hoy. La caché de la watchlist sigue poniendo al día solo 1m, 5m y 15m, con una lista propia separada de la de todos los intervalos.
- **Modelo del intervalo** (módulo puro nuevo del frontend): primero se pasan a él, como prefactor, el tipo del intervalo, la lista en orden, la duración de cada uno y los dos grupos del desplegable (minutos y horas). Lo que hoy usa la duración de `time.ts` pasa a usar la del módulo.
- **Barra superior:** el selector de intervalo pasa a ser un desplegable sobre el `Menu` compartido, como **gex** y **liquidez**. El botón muestra el intervalo actual; el panel, los intervalos en dos grupos, con el actual marcado. Elegir uno hace lo mismo que el selector de hoy y cierra el panel. Un clic fuera o Esc lo cierran.

## Criterios de aceptación

- [x] Prueba por la API: `/api/candles/SPY?interval=1h` pide a IB barras de `1 hour` y las sirve; `interval=7m` da el error de hoy.
- [x] Prueba por `/ws`: un `subscribe` a `2m` abre su suscripción de velas con `2 mins`, y sus velas llegan como mensajes `candle` con `interval` `2m`.
- [x] Prueba del `Scheduler` sobre el `Clock`: tras el cierre, la caché de la watchlist pide 1m, 5m y 15m de cada ticker, y ningún otro intervalo.
- [x] Test en vitest del modelo: los 12 intervalos en orden, la duración de cada uno y los grupos.
- [ ] Comprobado en el navegador:
  - elegir 1h en el desplegable trae velas de 1 hora, con las burbujas, el mapa, las líneas de sesión y la marca de agua (`SPY 1h`);
  - igual con 2m y con 20m;
  - igual en una sesión pasada;
  - un intervalo ya mirado vuelve a cargar desde la caché con IB caído.
- [x] Documentación actualizada:
  - `docs/SPEC.md`: §7.6 (los valores de `interval`), §7.7 (los intervalos y los de la watchlist), §7.8 (`interval` de `/api/candles` y del `subscribe`) y §8.1 (el desplegable);
  - `CLAUDE.md`: las entradas de `candles.py`, `scheduler.py` y el módulo del intervalo.

## Comments

Implementado en la rama `spec-11-intervalo-por-teclado` (2026-10-29). Queda por comprobar a mano, con un backend con este código y con IB: 1h, 2m y 20m en el gráfico, también en una sesión pasada, y un intervalo ya mirado servido desde la caché con IB caído.
