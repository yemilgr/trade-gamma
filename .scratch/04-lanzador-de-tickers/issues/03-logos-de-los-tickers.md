# 03 — Logos de los tickers

Status: ready-for-agent
Blocked by: 01

Spec: [spec.md](../spec.md), historias 14, 17 y 18, "Decisiones de implementación" (Frontend: icono) y "Notas" (el CDN). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

Las filas del **lanzador** muestran el logo de cada acción o ETF, como en la referencia:

- **Logo.** Se carga de `https://financialmodelingprep.com/image-stock/<SYMBOL>.png`, sin clave, en el mismo tamaño y con las mismas esquinas que el monograma.
- **Respaldo.** Si la imagen no carga, o mientras falla, se ve el monograma del ticker 01, sin icono roto ni hueco.
- **Índices.** SPX, NDX y RUT siguen con su monograma fijo y no se piden al CDN.
- **CDN.** Antes de nada, comprueba que el CDN sirve logos sin clave. Si no es así, propón otro en un comentario de este ticket antes de seguir.

## Criterios de aceptación

- [ ] Comprobado en el navegador:
  - AAPL, SPY y QQQ con logo;
  - un ticker sin logo en el CDN con monograma;
  - el CDN bloqueado (sin red, o con la URL mal a propósito) da monogramas en todas las filas;
  - los índices no hacen petición al CDN.
- [ ] Documentación actualizada: el icono en `docs/SPEC.md` (apartado del lanzador) y en `CLAUDE.md`.
- [ ] Pasan `npm run typecheck`, `npm run lint` y `npm test`.
