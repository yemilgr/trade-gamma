# 02 — VWAP de la sesión

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**VWAP**, **sesión**, **indicador**). Spec: [12 — Indicadores](../spec.md): "Cálculo" (VWAP y avisos) y "Frontend". Relacionado: `docs/SPEC.md` §8.1 y §8.2.

## Qué construir

El VWAP como cuarto indicador del desplegable, el primero en el orden: `VWAP · 20 · 200`. Es el precio medio ponderado por volumen desde la primera vela de cada sesión, dibujado en todas las sesiones de la historia y cortado entre ellas. En un índice no hay VWAP.

- **Modelo** (`indicators.ts`):
  - el VWAP agrupa las velas por sesión (fecha ET, como `sessionStarts`) y da un tramo por sesión;
  - en cada vela, Σ(precio típico × volumen) / Σ volumen desde la primera de su sesión, con el precio típico `(high + low + close) / 3`;
  - una vela con `volume` `null` no suma, y no hay punto hasta la primera con volumen;
  - una sesión sin volumen no da tramo;
  - con velas cargadas y ninguna con volumen, el aviso "sin volumen".
- **Estado guardado**: el id `vwap` en `indicatorLayers.ts`, apagado al principio. El aviso no cambia lo guardado.
- **Barra superior**: el interruptor **VWAP**, primero, con su muestra. Con "sin volumen" sale deshabilitado, con el aviso, y no cuenta en el resumen.
- **Gráfico**: el primitive dibuja los tramos del VWAP sin unirlos entre sesiones y pone `VWAP` con su valor en el eje.
- **Color**: el token `--indicator-vwap` (magenta) en `index.css`.

## Criterios de aceptación

- [ ] Test en vitest del VWAP:
  - valores a mano con el precio típico;
  - vuelve a empezar en la primera vela de cada sesión, un tramo por sesión;
  - una vela con `volume` `null` no suma;
  - una sesión sin volumen no da tramo;
  - velas sin ningún volumen no dan ninguno y dan el aviso "sin volumen";
  - una vela viva que sustituye a la última cambia el último punto.
- [ ] Test en vitest: `loadIndicatorLayers` con `vwap`, apagado si falta.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - en SPY a 5m, el VWAP empieza en la primera vela de cada sesión, cortado de la anterior, y su valor de hoy se parece al de TradingView a 5m;
  - a 1h sigue saliendo, una línea corta por sesión;
  - se mueve con la vela en curso;
  - en SPX el interruptor sale deshabilitado con "sin volumen" y el resumen no lo nombra, y al volver a SPY reaparece encendido;
  - en una sesión pasada y con un perfil pasado sigue a las velas.
- [ ] Documentación actualizada: `docs/SPEC.md` §8.1 y §8.2 (el VWAP) y las entradas de `indicators.ts` e `indicatorsPrimitive.ts` en `CLAUDE.md`.
