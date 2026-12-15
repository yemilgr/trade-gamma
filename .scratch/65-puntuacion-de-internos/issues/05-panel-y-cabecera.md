# 05: Panel y cabecera del MIS

**Qué construir:** el grupo **Internals** del menú Indicators con el interruptor **MIS** (apagado por defecto, por gráfico, tooltip de una frase), el selector de mercado `NYSE` / `NASDAQ` / `Both` y la opción de líneas de componentes (globales). Encendido, un subpanel de `GexChart` bajo RVOL y CVD con el histograma coloreado por tono, la línea de señal, las líneas de 0, ±20 y ±60 y, si se pide, las cuatro componentes; y en la cabecera del gráfico `MIS NYSE  BULL +64  TICK +72 · ADD +55 · VOLD +61 · TRIN +48`, con `n/a` donde falta y la nota `ADD/VOLD since HH:MM` si la grabación empezó tarde. Un hook `useInternals` por página carga la sesión y reparte el mensaje `internals` a todos los gráficos con MIS encendido. No se ofrece en un gráfico de contrato; deshabilitado en `1d` (`not on 1d`).

**Bloqueado por:** 02, 04

**Status:** ready-for-agent

- [ ] Nada del MIS en `indicators.ts` ni en `IndicatorsPrimitive`; las series se crean al encender y se quitan al apagar.
- [ ] Un tick de precio no toca el panel; solo `internals` lo actualiza.
- [ ] Estado guardado por `prefs.ts`: el interruptor por gráfico, el mercado y las líneas de componentes globales.
- [ ] Tokens de color nuevos en todos los temas (`--mis-*`).
- [ ] UI en inglés.
