# 02 · Gráfico de contrato en el frontend

Status: ready-for-agent
Blocked by: 01
Spec: [../spec.md](../spec.md) (seam 2: vitest sobre modelos puros)

Una fila de posición que es una opción carga un Gráfico de contrato en el gráfico activo (el modelo de `rowTicker` devuelve ticker o contrato: `conId`, nombre, `avg_price`); el resto de filas, como hoy. Velas + volumen + línea "Avg entry"; sin GEX, liquidez, indicadores ni dibujos y sin tocar los ajustes de capas; nombre del contrato en la barra superior; temporal (fuera de la disposición, de los recientes y de la recarga); posición que desaparece = último estado con aviso "Position closed". Todo en inglés (ADR 0001).

Hecho cuando: pruebas vitest del modelo en verde (`npm test`, `npm run typecheck`, `npm run lint`) y `docs/ARCHITECTURE.md` actualizado.
