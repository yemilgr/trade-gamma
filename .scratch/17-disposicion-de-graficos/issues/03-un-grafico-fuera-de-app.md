# 03 — Un gráfico fuera de `App`

Status: ready-for-agent
Blocked by: 01, 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**gráfico**, **capas**, **perfil**, **sesión**). Spec: [17 — Disposición de gráficos](../spec.md): "Frontend" (socket, datos por ticker, `ChartView`, leyenda).

## Qué construir

La refactorización que hace posible varios gráficos, con la app aún en un solo gráfico (la disposición `1`).

- **Datos por ticker**: el perfil en vivo, el spot, la liquidez (grabada y en vivo, y su estado) y los dibujos, una vez por ticker; las velas por (ticker, intervalo, sesión); `onLive` los reparte por `symbol` (y `interval` las velas). Un ticker que deja de estar en todos los gráficos suelta lo suyo.
- **`ChartView`**: un gráfico con su `GexChart`, su leyenda y su estado de vista (sesión, perfil pasado) y de carga, sobre los datos compartidos y su `ChartConfig`. Lo que hoy hace `App` al cambiar de ticker (vaciar, "loading XYZ…", volver al anterior si falla), de intervalo, de sesión o de perfil, y al volver a `active` (`hear`), pasa a ser de cada gráfico.
- **`App`**: la disposición (`loadLayout` / `saveLayout`), la barra superior y la de dibujo sobre el único gráfico, los diálogos, el socket (`useBackendSocket` con la lista de los gráficos) y los datos por ticker. Las capas, el intervalo y el ticker se guardan ya en `trade-gamma.layout` (`updateChart`), no en las claves viejas; la métrica también.
- **Leyenda** (`Legend.tsx` ampliada, arriba a la izquierda del gráfico): `SPY · 5m`, la hora del perfil (sale de la barra superior) y los avisos del gráfico y de su ticker. En la barra superior se quedan el estado y "drawings not saved".

## Criterios de aceptación

- [ ] La primera carga con el `localStorage` de la versión anterior abre el mismo ticker, intervalo y capas.
- [ ] La métrica VOL/OI se recuerda al recargar.
- [ ] vitest de lo puro que salga de aquí (el reparto de mensajes, si es puro).
- [ ] `npm run typecheck`, `npm run lint`, `npm test` y `uv run pytest` pasan.
- [ ] Comprobado en el navegador, todo como antes salvo la leyenda: cambiar de ticker (y uno que falla), de intervalo, de sesión y de perfil; velas, perfil, burbujas y mapa en vivo; dibujos; IB caído y vuelta ("saved candles…" en la leyenda); backend caído y vuelta.
- [ ] `CLAUDE.md` (`App.tsx`, `ChartView.tsx`, `Legend.tsx`, `ws.ts`, `layout.ts`) al día.
