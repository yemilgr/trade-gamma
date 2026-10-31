# 03 — Un gráfico fuera de `App`

Status: resolved
Blocked by: 01, 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**gráfico**, **capas**, **perfil**, **sesión**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend" (socket, datos por ticker, `ChartView`, leyenda).

## Qué construir

La refactorización que hace posible varios gráficos, con la app aún en un solo gráfico (la disposición `1`).

- **Datos por ticker**: el perfil en vivo, el spot, la liquidez (grabada y en vivo, y su estado) y los dibujos, una vez por ticker; las velas por (ticker, intervalo, sesión); `onLive` los reparte por `symbol` (y `interval` las velas). Un ticker que deja de estar en todos los gráficos suelta lo suyo.
- **`ChartView`**: un gráfico con su `GexChart`, su leyenda y su estado de vista (sesión, perfil pasado) y de carga, sobre los datos compartidos y su `ChartConfig`. Lo que hoy hace `App` al cambiar de ticker (vaciar, "loading XYZ…", volver al anterior si falla), de intervalo, de sesión o de perfil, y al volver a `active` (`hear`), pasa a ser de cada gráfico.
- **`App`**: la disposición (`loadLayout` / `saveLayout`), la barra superior y la de dibujo sobre el único gráfico, los diálogos, el socket (`useBackendSocket` con la lista de los gráficos) y los datos por ticker. Las capas, el intervalo y el ticker se guardan ya en `trade-gamma.layout` (`updateChart`), no en las claves viejas; la métrica también.
- **Leyenda** (`Legend.tsx` ampliada, arriba a la izquierda del gráfico): `SPY · 5m`, la hora del perfil (sale de la barra superior) y los avisos del gráfico y de su ticker. En la barra superior se quedan el estado y "drawings not saved".

## Criterios de aceptación

- [x] La primera carga con el `localStorage` de la versión anterior abre el mismo ticker, intervalo y capas.
- [x] La métrica VOL/OI se recuerda al recargar.
- [x] vitest de lo puro que salga de aquí (el reparto de mensajes, si es puro).
- [x] `npm run typecheck`, `npm run lint`, `npm test` y `uv run pytest` pasan.
- [ ] Comprobado en el navegador, todo como antes salvo la leyenda: cambiar de ticker (y uno que falla), de intervalo, de sesión y de perfil; velas, perfil, burbujas y mapa en vivo; dibujos; IB caído y vuelta ("saved candles…" en la leyenda); backend caído y vuelta.
- [x] `CLAUDE.md` (`App.tsx`, `ChartView.tsx`, `Legend.tsx`, `ws.ts`, `layout.ts`) al día.

## Comments

- 2026-10-31: Hecho, salvo la comprobación en el navegador de IB caído y del backend caído (y su vuelta), que queda a mano: no se pudo parar el backend en marcha. Comprobado en el navegador: la migración (QQQ, 15m y sus capas), la métrica OI al recargar, cambiar de ticker (y uno desconocido, que vuelve al anterior con el error en la leyenda), de intervalo, de sesión y de perfil, burbujas grabadas, y un dibujo hecho y borrado; con el mercado cerrado (sábado), sin velas, perfil ni burbujas en vivo.
  - **Datos por ticker** (`tickerData.ts`, puro, con vitest): spot, perfil en vivo y ciclos, operaciones y muestras en vivo y estado de liquidez, en `App`, soltados cuando ningún gráfico tiene el ticker (`keepTickers`); `receive` reparte los mensajes por `symbol` (el `profile` por `profile.symbol`) y `CandleListeners` las velas por (ticker, intervalo). La liquidez grabada, por (ticker, sesión), y los dibujos, por ticker, se piden una vez (`useAskEach`).
  - **Se queda por gráfico, a propósito**: las velas (dos gráficos del mismo ticker, intervalo y sesión las pedirían dos veces), la petición del perfil en vivo a `/api/profile` (su respuesta sí es del ticker, `withLiveProfile`, sin pisar una más nueva), la sesión más reciente y la lista de grabaciones. Si el ticket 04 lo pide, se suben a `App` como la liquidez grabada.
  - **El ticker y el intervalo de `ChartConfig` se guardan al cargar sus velas**, no al pedirlos: un ticker que falla no se vuelve a abrir al recargar (como hoy con los recientes), y un intervalo que falla tampoco (antes, `saveInterval` lo guardaba igual).
  - **Las operaciones y muestras en vivo** se guardan por ticker mientras un gráfico lo tenga, también en una sesión pasada, y elegir el mismo ticker otra vez ya no las vacía.
  - **"loading XYZ…"** sigue en el centro del gráfico vacío; la leyenda lleva el ticker y el intervalo que se muestran.
  - **`TopBar`**: el error, los avisos y la hora del perfil pasan a la leyenda; se quedan el estado y "drawings not saved". `ProfileTime.tsx` desaparece.

